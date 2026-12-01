'use strict';
/*
 * Pemeriksaan build ringan: sintaks, JSON, dan berkas wajib.
 * Aplikasi ini tidak memerlukan bundler; "build" berarti memastikan
 * semua berkas yang akan dikirim ke Vercel valid.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SKIP = new Set(['node_modules', '.git', 'data', '.vercel']);
let errors = 0;

function ok(msg) { console.log('OK    ' + msg); }
function fail(msg) { errors++; console.log('FAIL  ' + msg); }

function walk(dir, out) {
  for (const name of fs.readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) walk(full, out);
    else out.push(full);
  }
}

function checkJs(file) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    ok('sintaks ' + path.relative(ROOT, file));
  } catch (e) {
    fail('sintaks ' + path.relative(ROOT, file) + ': ' + String(e.stderr || e.message).trim().split('\n')[0]);
  }
}

function checkJson(file, required) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    JSON.parse(raw);
    ok('JSON ' + path.relative(ROOT, file));
  } catch (e) {
    fail('JSON ' + path.relative(ROOT, file) + ': ' + e.message);
  }
}

const required = [
  'server.js', 'lib/app.js', 'lib/store.js', 'api/index.js', 'vercel.json',
  'public/index.html', 'public/kasir.html', 'public/app.css',
  'public/common.js', 'public/customer.js', 'public/kasir.js', 'public/qr.js',
  'supabase/schema.sql', 'scripts/migrate-to-supabase.js', '.env.example'
];
for (const rel of required) {
  if (fs.existsSync(path.join(ROOT, rel))) ok('berkas ' + rel);
  else fail('berkas wajib hilang: ' + rel);
}

const files = [];
walk(ROOT, files);
for (const file of files.filter(f => f.endsWith('.js'))) checkJs(file);
for (const file of files.filter(f => f.endsWith('.json'))) checkJson(file);

// Data lokal: PIN harus hash, bukan teks biasa.
const dbf = path.join(ROOT, 'data', 'db.json');
if (fs.existsSync(dbf)) {
  try {
    const db = JSON.parse(fs.readFileSync(dbf, 'utf8'));
    const pin = db && db.shop && db.shop.pin;
    if (!pin) ok('data/db.json: PIN belum dibuat (alur setup pertama)');
    else if (typeof pin === 'object' && pin.salt && pin.hash) ok('data/db.json: PIN tersimpan sebagai hash');
    else fail('data/db.json: PIN tidak dalam bentuk hash');
  } catch (e) {
    fail('data/db.json tidak valid: ' + e.message);
  }
}

// HTML harus memuat script utama.
for (const [rel, needle] of [['public/index.html', '/common.js'], ['public/kasir.html', '/common.js']]) {
  const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  if (html.indexOf(needle) >= 0) ok(rel + ' memuat ' + needle);
  else fail(rel + ' tidak memuat ' + needle);
}

console.log('\n' + (errors ? errors + ' pemeriksaan gagal.' : 'Semua pemeriksaan build lolos.'));
process.exit(errors ? 1 : 0);
