'use strict';
/*
 * Inti aplikasi kedai. Dipakai oleh server.js (lokal) dan api/index.js (Vercel).
 * Tidak melakukan listen sendiri agar aman di serverless.
 */
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const store = require('./store');

const PORT = parseInt(process.env.PORT, 10) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = store.ROOT;
const PUB = path.join(ROOT, 'public');
const TRUST_PROXY = !!process.env.VERCEL || process.env.TRUST_PROXY === '1';

/* ---------- data awal ---------- */
const DEFAULT_MENU = [
  { id: 'm1', name: 'Mie Cabe Rawit', price: 14000, cat: 'Mie', desc: 'Mie kenyal dengan sambal cabe rawit, ayam cincang, dan bawang goreng.', badge: 'Terlaris' },
  { id: 'm2', name: 'Mie Ayam Bakso', price: 15000, cat: 'Mie', desc: 'Mie ayam gurih dengan dua bakso sapi dan kuah kaldu hangat.', badge: '' },
  { id: 'm3', name: 'Mie Goreng Telur', price: 12000, cat: 'Mie', desc: 'Mie goreng bumbu kecap manis dengan telur mata sapi.', badge: 'Hemat' },
  { id: 'm4', name: 'Ayam Geprek + Nasi', price: 17000, cat: 'Nasi', desc: 'Ayam crispy digeprek sambal bawang, nasi putih, dan lalapan.', badge: 'Pedas' },
  { id: 'm5', name: 'Nasi Goreng Kampung', price: 15000, cat: 'Nasi', desc: 'Nasi goreng terasi dengan telur, kerupuk, dan acar.', badge: '' },
  { id: 'm6', name: 'Nasi Telur Balado', price: 12000, cat: 'Nasi', desc: 'Telur rebus berbumbu balado dengan nasi hangat.', badge: 'Hemat' },
  { id: 'm7', name: 'Dimsum Ayam (4 pcs)', price: 12000, cat: 'Camilan', desc: 'Dimsum ayam kukus dengan saus sambal dan chili oil.', badge: '' },
  { id: 'm8', name: 'Pisang Goreng Keju', price: 10000, cat: 'Camilan', desc: 'Pisang goreng renyah dengan parutan keju dan susu kental manis.', badge: 'Baru' },
  { id: 'm9', name: 'Tahu Crispy', price: 8000, cat: 'Camilan', desc: 'Tahu goreng tepung renyah, bumbu cabai garam.', badge: '' },
  { id: 'm10', name: 'Es Teh Manis', price: 4000, cat: 'Minuman', desc: 'Teh seduh dingin dengan gula pas. Isi ulang es gratis.', badge: 'Hemat' },
  { id: 'm11', name: 'Es Jeruk Peras', price: 6000, cat: 'Minuman', desc: 'Jeruk peras segar dengan es batu.', badge: '' },
  { id: 'm12', name: 'Kopi Susu Gula Aren', price: 12000, cat: 'Minuman', desc: 'Espresso, susu segar, dan gula aren. Teman begadang tugas.', badge: 'Terlaris' },
  { id: 'm13', name: 'Es Coklat', price: 8000, cat: 'Minuman', desc: 'Coklat dingin kental dengan topping susu.', badge: '' }
];
const DEFAULT_SHOP = {
  name: 'Cabe Rawit Kampus', tagline: 'Pesan dari meja, bayar gampang. Harga anak kos.',
  promo: 'Tunjukkan KTM ke kasir untuk diskon mahasiswa', discount: 10, fee: 0, eta: 12,
  cash: true, qris: true, qrisName: '', qrisImg: ''
};
const BADGES = ['', 'Terlaris', 'Pedas', 'Hemat', 'Baru', 'Promo'];
const STATUS = [1, 2, 3, 4, 5, 9]; // 1 baru, 2 dibayar, 3 dimasak, 4 siap, 5 selesai, 9 batal
const NEXT_STATUS = { 1: [2, 9], 2: [3, 9], 3: [4, 9], 4: [5, 9], 5: [4], 9: [1] };

/* ---------- PIN ---------- */
function hashPin(pin, salt) {
  salt = salt || crypto.randomBytes(16).toString('hex');
  return { salt, hash: crypto.scryptSync(String(pin), salt, 32).toString('hex') };
}
function checkPin(pin, rec) {
  return new Promise(resolve => {
    if (!rec || !rec.salt || !rec.hash) return resolve(false);
    const want = Buffer.from(String(rec.hash), 'hex');
    crypto.scrypt(String(pin), String(rec.salt), 32, (err, h) => {
      if (err) return resolve(false);
      resolve(h.length === want.length && crypto.timingSafeEqual(h, want));
    });
  });
}
function isWeakPin(pin) {
  const s = String(pin);
  if (/^(\d)\1+$/.test(s)) return true;                 // 111111, 000000
  let asc = true, desc = true;
  for (let i = 1; i < s.length; i++) {
    const d = s.charCodeAt(i) - s.charCodeAt(i - 1);
    if (d !== 1) asc = false;
    if (d !== -1) desc = false;
  }
  if (asc || desc) return true;                         // 123456, 654321
  if (/^(\d{2,3})\1+$/.test(s)) return true;            // 121212, 123123
  return ['112233', '159753', '147258', '102030'].indexOf(s) >= 0;
}
function pinPolicyError(pin) {
  const s = String(pin == null ? '' : pin);
  if (!/^\d{6,12}$/.test(s)) return 'PIN baru harus 6 sampai 12 angka.';
  if (isWeakPin(s)) return 'PIN terlalu mudah ditebak. Gunakan angka lain.';
  return '';
}
function validateNewPin(v) {
  const pin = String(v == null ? '' : v);
  const err = pinPolicyError(pin);
  if (err) throw bad(err);
  return pin;
}
function assertStrongPin(v, label) {
  const pin = String(v == null ? '' : v);
  const err = pinPolicyError(pin);
  if (err) throw new Error(label + ': ' + err);
  return pin;
}

/* ---------- penyimpanan ---------- */
let db = null;

function normalize(raw) {
  const d = raw && typeof raw === 'object' ? raw : {};
  d.ver = Number(d.ver) || 1;
  d.shop = Object.assign({}, DEFAULT_SHOP, d.shop || {});
  d.shop.pinVersion = Number(d.shop.pinVersion) || 0;
  // Migrasi PIN lama: string plaintext di-hash, kecuali PIN default 1234.
  if (typeof d.shop.pin === 'string' && d.shop.pin) {
    if (d.shop.pin === '1234' || d.shop.defaultPin === true) {
      delete d.shop.pin;
      d.shop.defaultPin = false;
      d.shop.pinVersion++;
    } else {
      d.shop.pin = hashPin(d.shop.pin);
      d.shop.defaultPin = false;
      d.shop.pinVersion++;
    }
  }
  if (d.shop.defaultPin === true) {
    delete d.shop.pin;
    d.shop.defaultPin = false;
    d.shop.pinVersion++;
  }
  d.shop.defaultPin = false;
  d.shop.revoked = Array.isArray(d.shop.revoked) ? d.shop.revoked.filter(x => x && x.h && x.exp > Date.now()) : [];
  d.shop.discount = Math.max(0, Math.min(90, Number(d.shop.discount) || 0));
  d.shop.fee = Math.max(0, Math.min(100000, Number(d.shop.fee) || 0));
  d.shop.eta = Math.max(1, Math.min(240, Number(d.shop.eta) || 12));
  d.menu = Array.isArray(d.menu) ? d.menu : DEFAULT_MENU.map(m => Object.assign({ out: false, img: '' }, m));
  d.orders = Array.isArray(d.orders) ? d.orders : [];
  return d;
}

function applyEnvPin() {
  if (process.env.RESET_PIN && !process.env.VERCEL) {
    const pin = assertStrongPin(process.env.RESET_PIN, 'RESET_PIN');
    db.shop.pin = hashPin(pin); db.shop.defaultPin = false; db.shop.pinVersion++;
    db.shop.revoked = [];
    return true;
  }
  if (!db.shop.pin && process.env.KASIR_PIN) {
    const pin = assertStrongPin(process.env.KASIR_PIN, 'KASIR_PIN');
    db.shop.pin = hashPin(pin); db.shop.defaultPin = false; db.shop.pinVersion++;
    db.shop.revoked = [];
    return true;
  }
  return false;
}

async function init() {
  if (process.env.VERCEL && !process.env.SESSION_SECRET) {
    throw new Error('SESSION_SECRET wajib diatur di Vercel agar session kasir tidak berubah setiap instance.');
  }
  store.assertReady();
  // Cadangkan db.json lokal sebelum migrasi/normalisasi apa pun.
  try { await store.backup(); } catch (e) { console.error('Gagal membuat cadangan lokal:', e.message); }
  const raw = await store.load();
  const hadPlainPin = !!(raw && raw.shop && typeof raw.shop.pin === 'string');
  const hadDefaultPin = !!(raw && raw.shop && raw.shop.defaultPin === true);
  const needsNormalize = !raw || !raw.shop || raw.shop.pinVersion == null || !Array.isArray(raw.shop.revoked);
  db = normalize(raw);
  let changed = !raw || hadPlainPin || hadDefaultPin || needsNormalize;
  if (applyEnvPin()) changed = true;
  if (changed) await store.save(db);
  await pruneOrders();
}

async function reload() {
  const raw = await store.load();
  db = normalize(raw);
  if (!raw) await store.save(db);
}

async function touch() { db.ver++; await store.save(db); }

async function pruneOrders() {
  const now = Date.now(), day = 864e5;
  const before = db.orders.length;
  db.orders = db.orders.filter(o => !((o.s === 5 || o.s === 9) && now - o.ts > 7 * day) && now - o.ts < 14 * day);
  if (db.orders.length > 1000) db.orders = db.orders.slice(0, 1000);
  if (db.orders.length !== before) await touch();
}

/* ---------- util ---------- */
class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
function bad(msg) { return new HttpError(400, msg); }
function clean(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
function int(v, min, max, def) {
  const s = String(v == null ? '' : v).trim();
  if (!/^-?\d+$/.test(s)) return def;
  const n = parseInt(s, 10);
  if (!isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
}
function isLoopback(req) {
  const a = req.socket.remoteAddress || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}
function clientIp(req) {
  if (isLoopback(req) || TRUST_PROXY) {
    const h = req.headers['cf-connecting-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (h) return String(h).slice(0, 64);
  }
  return req.socket.remoteAddress || 'x';
}
const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const a = (hits.get(key) || []).filter(t => now - t < windowMs);
  if (a.length >= max) { hits.set(key, a); return true; }
  a.push(now); hits.set(key, a);
  return false;
}
if (!process.env.VERCEL) {
  setInterval(() => { const now = Date.now(); for (const [k, a] of hits) { if (!a.length || now - a[a.length - 1] > 3600e3) hits.delete(k); } }, 600e3).unref();
}

function send(res, code, obj, extra) {
  const body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, extra || {}));
  res.end(body);
}

/* Logging aman: jangan pernah mencetak nilai environment, cookie, atau data pelanggan. */
function redactSecrets(text) {
  let s = String(text == null ? '' : text);
  [process.env.SUPABASE_SERVICE_ROLE_KEY, process.env.SESSION_SECRET].forEach(secret => {
    if (secret && secret.length >= 8) s = s.split(secret).join('[disembunyikan]');
  });
  s = s.replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[disembunyikan]');
  s = s.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [disembunyikan]');
  return s.slice(0, 1200);
}
function logError(err, req, label) {
  const name = (err && err.name) || 'Error';
  const message = redactSecrets(err && err.message ? err.message : err);
  const code = err && (err.code || err.statusCode || err.status);
  const method = req && req.method ? String(req.method) : '';
  const path = req && req.url ? String(req.url).split('?')[0].slice(0, 200) : '';
  const where = [method, path].filter(Boolean).join(' ');
  console.error('[kedai]' + (label ? ' ' + label : '') + (where ? ' ' + where : '') + ' ' + name + ': ' + message + (code ? ' [code=' + code + ']' : ''));
  if (process.env.LOG_STACK === '1' && err && err.stack) console.error(redactSecrets(err.stack));
}
function logConfig() {
  const state = v => (v ? 'ada' : 'kosong');
  console.error('[kedai] konfigurasi: VERCEL=' + state(process.env.VERCEL) +
    ', SUPABASE_URL=' + state(process.env.SUPABASE_URL) +
    ', SUPABASE_SERVICE_ROLE_KEY=' + state(process.env.SUPABASE_SERVICE_ROLE_KEY) +
    ', SESSION_SECRET=' + state(process.env.SESSION_SECRET) +
    ', SUPABASE_TABLE=' + (process.env.SUPABASE_TABLE || 'kedai_state'));
}
function readBody(req, limit) {
  // Vercel dapat memberi body yang sudah diparse.
  let parsedBody;
  try { parsedBody = req.body; } catch (e) { return Promise.reject(bad('Format data tidak valid.')); }
  if (parsedBody !== undefined && parsedBody !== null) {
    if (typeof parsedBody === 'object' && !Buffer.isBuffer(parsedBody)) return Promise.resolve(parsedBody);
    const raw = Buffer.isBuffer(parsedBody) ? parsedBody.toString('utf8') : String(parsedBody);
    if (!raw) return Promise.resolve({});
    try { const o = JSON.parse(raw); return Promise.resolve(o && typeof o === 'object' ? o : {}); }
    catch (e) { return Promise.reject(bad('Format data tidak valid.')); }
  }
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'Data terlalu besar.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!size) return resolve({});
      try { const o = JSON.parse(Buffer.concat(chunks).toString('utf8')); resolve(o && typeof o === 'object' ? o : {}); }
      catch (e) { reject(bad('Format data tidak valid.')); }
    });
    req.on('error', () => reject(bad('Permintaan terputus.')));
  });
}
function parseCookies(req) {
  const o = {};
  String(req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = p.slice(i + 1).trim(); });
  return o;
}
/* Vercel dapat mengirim path asli, atau path tujuan rewrite (/api) dengan ?__path=... */
function apiPath(url) {
  const p = url.pathname;
  if (p === '/api' || p === '/api/') {
    const x = url.searchParams.get('__path');
    if (x) return '/api/' + String(x).replace(/^\/+/, '');
  }
  return p;
}

/* ---------- sesi kasir (cookie bertanda tangan + daftar cabut) ---------- */
const SESSION_IDLE_MS = 2 * 3600e3;   // 2 jam tanpa aktivitas
const SESSION_MAX_MS = 12 * 3600e3;   // 12 jam sejak login
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_SECRET_EPHEMERAL = !process.env.SESSION_SECRET;
function tokenKey(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}
function signToken(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return body + '.' + mac;
}
function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const i = token.indexOf('.');
  if (i < 1) return null;
  const body = token.slice(0, i), mac = token.slice(i + 1);
  const want = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const a = Buffer.from(mac), b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); return p && typeof p === 'object' ? p : null; }
  catch (e) { return null; }
}
function sessionAlive(p) {
  const now = Date.now();
  return !!p && Number(p.exp) > now && Number(p.created) + SESSION_MAX_MS > now &&
    p.pv === (Number(db.shop.pinVersion) || 0);
}
function isRevoked(token) {
  const h = tokenKey(token);
  return (db.shop.revoked || []).some(x => x && x.h === h);
}
function newSession(base) {
  const now = Date.now();
  const created = base && Number(base.created) ? Number(base.created) : now;
  const maxExp = created + SESSION_MAX_MS;
  if (maxExp <= now) return null;
  return signToken({
    created,
    exp: Math.min(now + SESSION_IDLE_MS, maxExp),
    pv: Number(db.shop.pinVersion) || 0,
    jti: crypto.randomBytes(9).toString('hex')
  });
}
function revokeToken(token, payload) {
  if (!token || !payload) return false;
  const exp = Math.min(Number(payload.exp) || 0, (Number(payload.created) || 0) + SESSION_MAX_MS);
  if (!(exp > Date.now())) return false;
  const h = tokenKey(token);
  const list = Array.isArray(db.shop.revoked) ? db.shop.revoked : (db.shop.revoked = []);
  if (!list.some(x => x && x.h === h)) list.push({ h, exp });
  db.shop.revoked = list.filter(x => x && x.exp > Date.now()).slice(-100);
  return true;
}
function isKasir(req) {
  const token = parseCookies(req).kasir;
  const p = verifyToken(token);
  return sessionAlive(p) && !isRevoked(token);
}
function isHttps(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https' && (isLoopback(req) || TRUST_PROXY);
}
function sessionCookie(req, token) {
  return 'kasir=' + token + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + Math.floor(SESSION_MAX_MS / 1000) + (isHttps(req) ? '; Secure' : '');
}
function clearSessionCookie(req) {
  return 'kasir=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0' + (isHttps(req) ? '; Secure' : '');
}
function needKasir(req, res) {
  const token = parseCookies(req).kasir;
  const p = verifyToken(token);
  if (!sessionAlive(p) || isRevoked(token)) {
    throw new HttpError(401, 'Masuk dengan PIN kasir dulu.');
  }
  req.kasirSession = p;
  // Perpanjang masa idle tanpa memperpanjang batas absolut 12 jam.
  if (res && p.exp - Date.now() < SESSION_IDLE_MS / 2) {
    const next = newSession(p);
    if (next) res.setHeader('Set-Cookie', sessionCookie(req, next));
  }
}
function sameOrigin(req) {
  const o = req.headers.origin;
  if (!o) return true;
  try { return new URL(o).host === req.headers.host; } catch (e) { return false; }
}

/* ---------- gambar ---------- */
function parseImage(dataUrl) {
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw bad('Gambar harus berformat PNG, JPG, atau WebP.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length < 100 || buf.length > 3 * 1024 * 1024) throw bad('Ukuran gambar maksimal 3 MB.');
  const ok = m[1] === 'png' ? buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    : m[1] === 'jpeg' ? (buf[0] === 0xff && buf[1] === 0xd8)
      : (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP');
  if (!ok) throw bad('Isi berkas bukan gambar yang valid.');
  return { buf, ext: ({ png: 'png', jpeg: 'jpg', webp: 'webp' })[m[1]], mime: 'image/' + m[1] };
}
async function saveImage(dataUrl) {
  const img = parseImage(dataUrl);
  return store.saveImageBuffer(img.buf, img.ext, img.mime);
}
async function removeImage(name) { await store.removeImage(name); }
const imgUrl = (n) => store.imageUrl(n);

/* ---------- tampilan data ---------- */
function menuView(m) { return { id: m.id, name: m.name, price: m.price, cat: m.cat, desc: m.desc, badge: m.badge || '', out: !!m.out, img: imgUrl(m.img) }; }
function shopPublic() {
  const s = db.shop;
  return { name: s.name, tagline: s.tagline, promo: s.promo, discount: s.discount, fee: s.fee, eta: s.eta, cash: !!s.cash, qris: !!(s.qris && s.qrisImg), qrisImg: imgUrl(s.qrisImg), qrisName: s.qrisName || '' };
}
function orderPublic(o) {
  return { code: o.code, ts: o.ts, s: o.s, method: o.method, mode: o.mode, table: o.table, name: o.name, student: o.student, items: o.items, sub: o.sub, disc: o.disc, fee: o.fee, total: o.total, paidClaim: o.paidClaim || 0, upd: o.upd, eta: db.shop.eta };
}
function orderKasir(o) { return Object.assign(orderPublic(o), { phone: o.phone, note: o.note, log: o.log }); }
function lanUrls() {
  if (process.env.VERCEL) return [];
  const out = [];
  const ifs = os.networkInterfaces();
  Object.keys(ifs).forEach(k => (ifs[k] || []).forEach(i => { if (i.family === 'IPv4' && !i.internal) out.push('http://' + i.address + ':' + PORT); }));
  return out;
}
function newCode() {
  const w = String(db.shop.name || '').toUpperCase().replace(/[^A-Z ]/g, '').split(/\s+/).filter(Boolean);
  let p = ((w[0] || 'M').charAt(0) + (w[1] ? w[1].charAt(0) : (w[0] || 'MK').charAt(1))).replace(/[^A-Z]/g, '');
  if (p.length < 2) p = 'MK';
  let c, n = 0;
  do { c = p + '-' + (1000 + crypto.randomInt(9000)); n++; } while (n < 50 && db.orders.some(o => o.code === c));
  return c;
}
function findOrder(code) { code = String(code || '').toUpperCase(); return db.orders.find(o => o.code === code); }
function tokenOk(o, t) {
  const a = String(o && o.token || ''), b = String(t || '');
  if (!/^[a-f0-9]{18}$/.test(a) || !/^[a-f0-9]{18}$/.test(b)) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/* ---------- pesanan ---------- */
async function createOrder(body, ip) {
  if (limited('ord:' + ip, 10, 10 * 60e3)) throw new HttpError(429, 'Terlalu banyak pesanan dari perangkat ini. Tunggu sebentar.');
  if (db.orders.filter(o => o.s >= 1 && o.s <= 4).length > 300) throw new HttpError(503, 'Antrean sedang penuh. Hubungi kasir.');
  const name = clean(body.name, 40);
  const phone = String(body.phone || '').replace(/\D/g, '');
  if (!name) throw bad('Isi nama pemesan.');
  if (phone.length < 9 || phone.length > 15) throw bad('Isi nomor WhatsApp yang valid.');
  const table = clean(body.table, 8).replace(/[^A-Za-z0-9-]/g, '');
  const mode = body.mode === 'take' ? 'take' : 'dine';
  const method = body.method === 'qris' ? 'qris' : 'cash';
  if (method === 'qris' && !(db.shop.qris && db.shop.qrisImg)) throw bad('QRIS belum tersedia. Pilih bayar tunai.');
  if (method === 'cash' && !db.shop.cash) throw bad('Kedai tidak menerima tunai saat ini.');
  if (!Array.isArray(body.items) || !body.items.length) throw bad('Keranjang kosong.');
  if (body.items.length > 30) throw bad('Terlalu banyak jenis menu dalam satu pesanan.');
  const merged = new Map();
  body.items.forEach(it => {
    const id = String(it && it.id || ''), q = int(it && it.q, 0, 50, 0);
    if (!id || !q) return;
    merged.set(id, Math.min(50, (merged.get(id) || 0) + q));
  });
  if (!merged.size) throw bad('Keranjang kosong.');
  const items = []; let sub = 0;
  for (const [id, q] of merged) {
    const m = db.menu.find(x => x.id === id);
    if (!m) throw bad('Ada menu yang sudah tidak tersedia. Muat ulang halaman.');
    if (m.out) throw bad('"' + m.name + '" sedang habis.');
    items.push({ id: m.id, n: m.name, p: m.price, q });
    sub += m.price * q;
  }
  const student = !!body.student && db.shop.discount > 0;
  const disc = student ? Math.round(sub * db.shop.discount / 100) : 0;
  const fee = db.shop.fee || 0;
  const now = Date.now();
  const o = {
    code: newCode(), token: crypto.randomBytes(9).toString('hex'), ts: now, upd: now,
    name, phone, table, mode, method, student, note: clean(body.note, 140),
    items, sub, disc, fee, total: sub - disc + fee, s: 1, paidClaim: 0, log: [{ s: 1, t: now }]
  };
  db.orders.unshift(o);
  await touch();
  return o;
}
async function setStatus(o, s) {
  if (o.s === s) return;
  const allowed = NEXT_STATUS[o.s] || [];
  if (allowed.indexOf(s) < 0) throw bad('Perubahan status tidak valid.');
  const now = Date.now();
  o.s = s; o.upd = now;
  o.log = (o.log || []).concat([{ s, t: now }]).slice(-12);
  await touch();
}

/* ---------- API ---------- */
async function api(req, res, url) {
  const p = apiPath(url), m = req.method;
  const ip = clientIp(req);
  if (m === 'POST' && !sameOrigin(req)) throw new HttpError(403, 'Permintaan ditolak.');

  if (m === 'GET' && p === '/api/menu') {
    return send(res, 200, { shop: shopPublic(), menu: db.menu.map(menuView) });
  }
  if (m === 'POST' && p === '/api/orders') {
    const body = await readBody(req, 64 * 1024);
    const o = await createOrder(body, ip);
    return send(res, 201, { code: o.code, token: o.token, order: orderPublic(o) });
  }
  const mm = /^\/api\/orders\/([A-Za-z]{2,3}-\d{4})(?:\/(paid|cancel))?$/.exec(p);
  if (mm) {
    const o = findOrder(mm[1]);
    const tk = url.searchParams.get('t');
    if (m === 'GET' && !mm[2]) {
      if (limited('get:' + ip, 1500, 60e3)) throw new HttpError(429, 'Terlalu sering. Coba lagi sebentar.');
      if (!o || !tokenOk(o, tk)) throw new HttpError(404, 'Pesanan tidak ditemukan.');
      return send(res, 200, { order: orderPublic(o) });
    }
    if (m === 'POST' && mm[2]) {
      const body = await readBody(req, 4 * 1024);
      if (!o || !tokenOk(o, body.t || tk)) throw new HttpError(404, 'Pesanan tidak ditemukan.');
      if (limited('upd:' + ip, 30, 60e3)) throw new HttpError(429, 'Terlalu sering. Coba lagi sebentar.');
      if (mm[2] === 'paid') {
        if (o.s !== 1) throw bad('Pesanan ini sudah diproses.');
        o.paidClaim = Date.now(); o.upd = o.paidClaim; await touch();
      } else {
        if (o.s !== 1) throw bad('Pesanan sudah diproses kasir dan tidak bisa dibatalkan di sini. Hubungi kasir.');
        await setStatus(o, 9);
      }
      return send(res, 200, { order: orderPublic(o) });
    }
  }

  /* ----- kasir: pembuatan PIN pertama (tanpa login) ----- */
  if (m === 'GET' && p === '/api/kasir/setup') {
    return send(res, 200, { required: !db.shop.pin });
  }
  if (m === 'POST' && p === '/api/kasir/setup') {
    if (db.shop.pin) throw new HttpError(409, 'PIN kasir sudah dibuat.');
    if (limited('setup:' + ip, 5, 10 * 60e3)) throw new HttpError(429, 'Terlalu banyak percobaan. Coba lagi nanti.');
    const body = await readBody(req, 1024);
    const pin = validateNewPin(body.pin);
    db.shop.pin = hashPin(pin);
    db.shop.defaultPin = false;
    db.shop.pinVersion = (Number(db.shop.pinVersion) || 0) + 1;
    db.shop.revoked = [];
    await touch();
    return send(res, 201, { ok: true }, { 'Set-Cookie': sessionCookie(req, newSession()) });
  }

  /* ----- kasir: login/logout ----- */
  if (m === 'POST' && p === '/api/kasir/login') {
    if (!db.shop.pin) throw new HttpError(409, 'PIN kasir belum dibuat. Buka layar kasir untuk membuat PIN.');
    if (limited('login:' + ip, 6, 60e3)) throw new HttpError(429, 'Terlalu banyak percobaan. Tunggu satu menit.');
    const body = await readBody(req, 1024);
    if (!(await checkPin(String(body.pin || '').slice(0, 64), db.shop.pin))) {
      if (limited('loginfail:' + ip, 10, 15 * 60e3)) throw new HttpError(429, 'Terlalu banyak percobaan. Coba lagi nanti.');
      throw new HttpError(401, 'PIN salah.');
    }
    hits.delete('loginfail:' + ip);
    return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, newSession()) });
  }
  if (m === 'POST' && p === '/api/kasir/logout') {
    const token = parseCookies(req).kasir;
    const payload = verifyToken(token);
    if (payload && revokeToken(token, payload)) await touch();
    return send(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie(req) });
  }

  if (p.indexOf('/api/kasir/') === 0) {
    needKasir(req, res);
    if (m === 'GET' && p === '/api/kasir/state') {
      const v = parseInt(url.searchParams.get('v'), 10);
      if (v === db.ver) return send(res, 200, { v: db.ver, same: true });
      const s = db.shop;
      return send(res, 200, {
        v: db.ver, now: Date.now(), lan: lanUrls(), defaultPin: false,
        shop: Object.assign({}, shopPublic(), { qrisOn: !!s.qris }),
        menu: db.menu.map(menuView), orders: db.orders.map(orderKasir)
      });
    }
    if (m === 'POST' && p === '/api/kasir/logout-all') {
      db.shop.pinVersion = (Number(db.shop.pinVersion) || 0) + 1;
      db.shop.revoked = [];
      await touch();
      return send(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie(req) });
    }
    if (m === 'POST' && p === '/api/kasir/order-status') {
      const b = await readBody(req, 1024);
      const o = findOrder(b.code), s = parseInt(b.s, 10);
      if (!o) throw new HttpError(404, 'Pesanan tidak ditemukan.');
      if (STATUS.indexOf(s) < 0) throw bad('Status tidak dikenal.');
      await setStatus(o, s);
      return send(res, 200, { ok: true, v: db.ver });
    }
    if (m === 'POST' && p === '/api/kasir/menu') {
      const b = await readBody(req, 6 * 1024 * 1024);
      const name = clean(b.name, 60), price = int(b.price, 0, 10000000, 0);
      if (!name) throw bad('Isi nama produk.');
      if (price < 100) throw bad('Isi harga dalam rupiah, misalnya 14000.');
      let it = b.id ? db.menu.find(x => x.id === String(b.id)) : null;
      if (b.id && !it) throw new HttpError(404, 'Menu tidak ditemukan.');
      if (!it && db.menu.length >= 200) throw bad('Jumlah menu sudah mencapai batas 200.');
      // Validasi/simpan gambar sebelum mengubah state agar tidak setengah jadi.
      let nextImg = null;
      if (typeof b.img === 'string') nextImg = b.img === '' ? '' : await saveImage(b.img);
      if (!it) {
        it = { id: 'm' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'), img: '' };
        db.menu.push(it);
      }
      it.name = name; it.price = price; it.cat = clean(b.cat, 24) || 'Lainnya'; it.desc = clean(b.desc, 200);
      it.badge = BADGES.indexOf(b.badge) >= 0 ? b.badge : ''; it.out = !!b.out;
      let oldImg = null;
      if (nextImg !== null) { oldImg = it.img; it.img = nextImg; }
      await touch();
      if (oldImg) await removeImage(oldImg);
      return send(res, 200, { ok: true, item: menuView(it) });
    }
    if (m === 'POST' && p === '/api/kasir/menu-out') {
      const b = await readBody(req, 1024);
      const it = db.menu.find(x => x.id === String(b.id));
      if (!it) throw new HttpError(404, 'Menu tidak ditemukan.');
      it.out = !!b.out; await touch();
      return send(res, 200, { ok: true });
    }
    if (m === 'POST' && p === '/api/kasir/menu-delete') {
      const b = await readBody(req, 1024);
      const i = db.menu.findIndex(x => x.id === String(b.id));
      if (i < 0) throw new HttpError(404, 'Menu tidak ditemukan.');
      const old = db.menu[i].img;
      db.menu.splice(i, 1); await touch(); await removeImage(old);
      return send(res, 200, { ok: true });
    }
    if (m === 'POST' && p === '/api/kasir/shop') {
      const b = await readBody(req, 6 * 1024 * 1024);
      const s = db.shop;
      // Validasi dan hash PIN lebih dulu; jangan simpan apa pun bila gagal.
      let nextPinHash = null;
      if (b.newPin != null && b.newPin !== '') nextPinHash = hashPin(validateNewPin(b.newPin));
      // Simpan/validasi gambar QRIS sebelum mengubah state.
      let nextQrisImg = null;
      if (typeof b.qrisImg === 'string') nextQrisImg = b.qrisImg === '' ? '' : await saveImage(b.qrisImg);
      if ('name' in b) s.name = clean(b.name, 40) || s.name;
      if ('tagline' in b) s.tagline = clean(b.tagline, 120);
      if ('promo' in b) s.promo = clean(b.promo, 120);
      if ('discount' in b) s.discount = int(b.discount, 0, 90, s.discount);
      if ('fee' in b) s.fee = int(b.fee, 0, 100000, s.fee);
      if ('eta' in b) s.eta = int(b.eta, 1, 240, s.eta);
      if ('cash' in b) s.cash = !!b.cash;
      if ('qris' in b) s.qris = !!b.qris;
      if ('qrisName' in b) s.qrisName = clean(b.qrisName, 40);
      let oldQris = null;
      if (nextQrisImg !== null) { oldQris = s.qrisImg; s.qrisImg = nextQrisImg; }
      if (!s.cash && !(s.qris && s.qrisImg)) s.cash = true; // minimal satu cara bayar
      let extra;
      if (nextPinHash) {
        s.pin = nextPinHash; s.defaultPin = false;
        s.pinVersion = (Number(s.pinVersion) || 0) + 1; // cabut semua session lama
        s.revoked = [];
        extra = { 'Set-Cookie': sessionCookie(req, newSession(req.kasirSession)) };
      }
      await touch();
      if (oldQris) await removeImage(oldQris);
      return send(res, 200, { ok: true }, extra);
    }
    throw new HttpError(404, 'Tidak ditemukan.');
  }
  throw new HttpError(404, 'Tidak ditemukan.');
}

/* ---------- berkas statis ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8' };
const CSP = "default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
function secHeaders(extra) {
  return Object.assign({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()' }, extra || {});
}
function serveFile(req, res, file, immutable) {
  require('fs').stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, secHeaders({ 'Content-Type': 'text/plain; charset=utf-8' })); return res.end('Tidak ditemukan'); }
    const ext = path.extname(file).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const h = secHeaders({ 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' });
    if (ext === '.html') h['Content-Security-Policy'] = CSP;
    res.writeHead(200, h);
    if (req.method === 'HEAD') return res.end();
    require('fs').createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
}
async function route(req, res) {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch (e) { res.writeHead(400); return res.end(); }
  const p = url.pathname;
  const ap = apiPath(url);
  if (ap === '/api' || ap.indexOf('/api/') === 0) return api(req, res, url);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, secHeaders()); return res.end(); }
  let rel;
  try { rel = decodeURIComponent(p); } catch (e) { res.writeHead(400); return res.end(); }
  if (rel.indexOf('\0') >= 0) { res.writeHead(400); return res.end(); }
  if (rel === '/' || rel === '/index.html') return serveFile(req, res, path.join(PUB, 'index.html'));
  if (rel === '/kasir' || rel === '/kasir/') return serveFile(req, res, path.join(PUB, 'kasir.html'));
  if (rel.indexOf('/uploads/') === 0) {
    const n = rel.slice(9);
    if (!/^[a-f0-9]{20}\.(png|jpg|webp)$/.test(n)) { res.writeHead(404, secHeaders()); return res.end(); }
    return serveFile(req, res, path.join(store.UP, n), true);
  }
  if (/^\/[A-Za-z0-9._-]+\.(js|css|svg|ico|png|jpg|webp)$/.test(rel)) return serveFile(req, res, path.join(PUB, rel.slice(1)));
  res.writeHead(404, secHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
  res.end('Tidak ditemukan');
}

/* ---------- penanganan permintaan ---------- */
async function handleOnce(req, res) {
  try {
    if (!db) await init();
    else if (store.USE_SUPABASE) await reload();
    await route(req, res);
  } catch (err) {
    if (res.headersSent) { try { res.end(); } catch (e) { /* abaikan */ } return; }
    if (err instanceof HttpError) return send(res, err.code, { error: err.message });
    logError(err, req, 'request');
    logConfig();
    send(res, 500, { error: 'Terjadi masalah di server.' });
  }
}
let queue = Promise.resolve();
function handle(req, res) {
  if (!store.USE_SUPABASE) return handleOnce(req, res);
  // Serialisasi per instance agar dua request tidak saling menimpa state Supabase.
  const run = queue.then(() => handleOnce(req, res), () => handleOnce(req, res));
  queue = run.catch(() => {});
  return run;
}

/* ---------- mulai (lokal) ---------- */
async function start() {
  await init();
  if (SESSION_SECRET_EPHEMERAL) {
    console.warn('  PERHATIAN: SESSION_SECRET belum diatur. Session hanya berlaku selama proses ini hidup.');
  }
  console.log('\n  Penyimpanan: ' + (store.USE_SUPABASE ? 'Supabase (' + store.TABLE + ')' : 'berkas lokal (' + store.DBF + ')'));
  const server = http.createServer((req, res) => { handle(req, res); });
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') console.error('\nPort ' + PORT + ' sudah dipakai. Tutup program lain atau jalankan dengan PORT=3001 node server.js\n');
    else console.error(e);
    process.exit(1);
  });
  await new Promise(resolve => server.listen(PORT, HOST, resolve));
  console.log('\n  Kedai berjalan.\n');
  console.log('  Layar kasir (laptop ini): http://localhost:' + PORT + '/kasir');
  console.log('  Menu pelanggan (laptop ini): http://localhost:' + PORT + '/');
  const lan = lanUrls();
  if (lan.length) { console.log('\n  Dari HP di Wi-Fi yang sama:'); lan.forEach(u => console.log('    ' + u + '   (kasir: ' + u + '/kasir)')); }
  if (!db.shop.pin) console.log('\n  PIN kasir belum dibuat. Buka /kasir untuk membuat PIN 6-12 angka.');
  console.log('\n  Tekan Ctrl+C untuk berhenti.\n');
  setInterval(() => { pruneOrders().catch(e => console.error('Gagal membersihkan pesanan:', e.message)); }, 3600e3).unref();
  const bye = async () => {
    try { if (db) await store.flush(db); } catch (e) { /* abaikan */ }
    process.exit(0);
  };
  process.on('SIGINT', bye);
  process.on('SIGTERM', bye);
  return server;
}

module.exports = { handle, start, init, logError, logConfig, _internal: { normalize, pinPolicyError } };
