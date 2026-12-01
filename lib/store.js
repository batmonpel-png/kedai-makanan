'use strict';
/*
 * Lapisan penyimpanan kedai.
 * - Lokal: data/db.json + data/uploads (atau DATA_DIR).
 * - Produksi/Vercel: Supabase Postgres (tabel kedai_state) + Supabase Storage.
 *
 * Hanya modul server yang boleh memakai SERVICE_ROLE_KEY. Jangan pernah
 * mengirimkannya ke browser.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const SUPABASE_URL = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const USE_SUPABASE = !!(SUPABASE_URL && SUPABASE_KEY);
const TABLE = process.env.SUPABASE_TABLE || 'kedai_state';
const BUCKET = process.env.SUPABASE_BUCKET || 'kedai-uploads';
const DATA = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const DBF = path.join(DATA, 'db.json');
const UP = path.join(DATA, 'uploads');

let client = null;
function supabase() {
  if (!client) {
    const { createClient } = require('@supabase/supabase-js');
    client = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    });
  }
  return client;
}

function assertReady() {
  if (process.env.VERCEL && !USE_SUPABASE) {
    throw new Error('Vercel membutuhkan SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY. Penyimpanan berkas lokal tidak permanen di serverless.');
  }
}

async function load() {
  if (USE_SUPABASE) {
    const { data, error } = await supabase().from(TABLE).select('data').eq('id', 1).maybeSingle();
    if (error) throw new Error('Gagal membaca Supabase: ' + error.message);
    return data && data.data ? data.data : null;
  }
  try {
    const raw = fs.readFileSync(DBF, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('isi bukan objek');
    return parsed;
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw new Error('data/db.json tidak bisa dibaca: ' + e.message + '. Pulihkan dari data/backups sebelum menjalankan server.');
  }
}

async function save(db) {
  if (USE_SUPABASE) {
    const { error } = await supabase().from(TABLE).upsert(
      { id: 1, data: db, updated_at: new Date().toISOString() },
      { onConflict: 'id' }
    );
    if (error) throw new Error('Gagal menyimpan ke Supabase: ' + error.message);
    return;
  }
  fs.mkdirSync(DATA, { recursive: true });
  const tmp = DBF + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DBF);
}

/* Kompatibilitas: penyimpanan selalu langsung agar aman di serverless. */
async function flush(db) { if (db) await save(db); }

/*
 * Cadangan lokal sebelum server mulai mengubah state.
 * Hanya untuk mode berkas; Supabase sudah punya mekanisme sendiri.
 * Simpan maksimal 60 cadangan agar folder tidak membengkak.
 */
function backupStamp(d) {
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' +
    p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}
async function backup() {
  if (USE_SUPABASE) return null;
  let exists = false;
  try { exists = fs.statSync(DBF).isFile(); } catch (e) { exists = false; }
  if (!exists) return null;
  const dir = path.join(DATA, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, 'db-' + backupStamp(new Date()) + '.json');
  try {
    fs.copyFileSync(DBF, dest, fs.constants.COPYFILE_EXCL);
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    return dest;
  }
  try {
    const old = fs.readdirSync(dir)
      .filter(n => /^db-\d{8}-\d{6}\.json$/.test(n))
      .sort();
    const keep = 60;
    for (const n of old.slice(0, Math.max(0, old.length - keep))) {
      try { fs.unlinkSync(path.join(dir, n)); } catch (e) { /* abaikan */ }
    }
  } catch (e) { /* daftar cadangan gagal dibaca */ }
  return dest;
}

async function saveImageBuffer(buf, ext, mime) {
  const name = crypto.randomBytes(10).toString('hex') + '.' + ext;
  if (USE_SUPABASE) {
    const { error } = await supabase().storage.from(BUCKET).upload(name, buf, {
      contentType: mime,
      cacheControl: '31536000',
      upsert: false
    });
    if (error) throw new Error('Gagal mengunggah gambar ke Supabase: ' + error.message);
  } else {
    fs.mkdirSync(UP, { recursive: true });
    fs.writeFileSync(path.join(UP, name), buf);
  }
  return name;
}

async function removeImage(name) {
  if (!name || !/^[a-f0-9]{20}\.(png|jpg|webp)$/.test(name)) return;
  if (USE_SUPABASE) {
    const { error } = await supabase().storage.from(BUCKET).remove([name]);
    if (error) console.error('Gagal menghapus gambar Supabase:', error.message);
    return;
  }
  try { fs.unlinkSync(path.join(UP, name)); } catch (e) { /* sudah hilang */ }
}

function imageUrl(name) {
  if (!name) return '';
  if (/^https?:\/\//i.test(name)) return name;
  if (USE_SUPABASE) return SUPABASE_URL + '/storage/v1/object/public/' + encodeURIComponent(BUCKET) + '/' + encodeURIComponent(name);
  return '/uploads/' + name;
}

module.exports = {
  ROOT, DATA, DBF, UP, BUCKET, TABLE,
  USE_SUPABASE, SUPABASE_URL,
  assertReady, load, save, flush, backup,
  saveImageBuffer, removeImage, imageUrl
};
