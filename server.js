#!/usr/bin/env node
'use strict';
if (parseInt(process.versions.node, 10) < 18) { console.error('Butuh Node.js versi 18 atau lebih baru. Unduh di https://nodejs.org'); process.exit(1); }
/*
 * Server kedai: menu, pesanan otomatis, layar kasir.
 * Tanpa dependensi. Butuh Node.js versi 18 atau lebih baru.
 * Jalankan:  node server.js     (lihat README.md)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = parseInt(process.env.PORT, 10) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const DATA = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const UP = path.join(DATA, 'uploads');
const DBF = path.join(DATA, 'db.json');
fs.mkdirSync(UP, { recursive: true });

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
const BADGES = ['', 'Terlaris', 'Pedas', 'Hemat', 'Baru', 'Promo'];
const STATUS = [1, 2, 3, 4, 5, 9]; // 1 baru, 2 dibayar, 3 dimasak, 4 siap, 5 selesai, 9 batal

function hashPin(pin, salt) {
  salt = salt || crypto.randomBytes(16).toString('hex');
  return { salt, hash: crypto.scryptSync(String(pin), salt, 32).toString('hex') };
}
function checkPin(pin, rec) {
  try {
    const h = crypto.scryptSync(String(pin), rec.salt, 32);
    const want = Buffer.from(rec.hash, 'hex');
    return h.length === want.length && crypto.timingSafeEqual(h, want);
  } catch (e) { return false; }
}

/* ---------- penyimpanan ---------- */
let db;
function load() {
  try { db = JSON.parse(fs.readFileSync(DBF, 'utf8')); } catch (e) { db = null; }
  if (!db || typeof db !== 'object') db = {};
  db.ver = Number(db.ver) || 1;
  db.shop = Object.assign({
    name: 'Cabe Rawit Kampus', tagline: 'Pesan dari meja, bayar gampang. Harga anak kos.',
    promo: 'Tunjukkan KTM ke kasir untuk diskon mahasiswa', discount: 10, fee: 0, eta: 12,
    cash: true, qris: true, qrisName: '', qrisImg: ''
  }, db.shop || {});
  if (process.env.RESET_PIN) {
    db.shop.pin = hashPin(process.env.RESET_PIN);
    db.shop.defaultPin = false;
  } else if (!db.shop.pin) {
    const p = process.env.KASIR_PIN || '1234';
    db.shop.pin = hashPin(p);
    db.shop.defaultPin = !process.env.KASIR_PIN;
  }
  db.menu = Array.isArray(db.menu) ? db.menu : DEFAULT_MENU.map(m => Object.assign({ out: false, img: '' }, m));
  db.orders = Array.isArray(db.orders) ? db.orders : [];
}
let saveTimer = null;
function save() { if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; flush(); }, 120); }
function flush() {
  try {
    const tmp = DBF + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DBF);
  } catch (e) { console.error('Gagal menyimpan data:', e.message); }
}
function touch() { db.ver++; save(); }
function pruneOrders() {
  const now = Date.now(), day = 864e5;
  const before = db.orders.length;
  db.orders = db.orders.filter(o => !((o.s === 5 || o.s === 9) && now - o.ts > 7 * day) && now - o.ts < 14 * day);
  if (db.orders.length > 1000) db.orders = db.orders.slice(0, 1000);
  if (db.orders.length !== before) touch();
}

/* ---------- util ---------- */
class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const bad = (msg) => new HttpError(400, msg);
function clean(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
function int(v, min, max, def) {
  const n = parseInt(String(v).replace(/\D/g, ''), 10);
  if (!isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
}
function isLoopback(req) {
  const a = req.socket.remoteAddress || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}
function clientIp(req) {
  if (isLoopback(req)) {
    const h = req.headers['cf-connecting-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (h) return String(h).slice(0, 64);
  }
  return req.socket.remoteAddress || 'x';
}
const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  let a = (hits.get(key) || []).filter(t => now - t < windowMs);
  if (a.length >= max) { hits.set(key, a); return true; }
  a.push(now); hits.set(key, a);
  return false;
}
setInterval(() => { const now = Date.now(); for (const [k, a] of hits) { if (!a.length || now - a[a.length - 1] > 3600e3) hits.delete(k); } }, 600e3).unref();

function send(res, code, obj, extra) {
  const body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, extra || {}));
  res.end(body);
}
function readBody(req, limit) {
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

/* ---------- sesi kasir ---------- */
const sessions = new Map();
const SESSION_MS = 12 * 3600e3;
function newSession() { const t = crypto.randomBytes(24).toString('hex'); sessions.set(t, Date.now() + SESSION_MS); return t; }
function isKasir(req) {
  const t = parseCookies(req).kasir;
  if (!t) return false;
  const exp = sessions.get(t);
  if (!exp) return false;
  if (exp < Date.now()) { sessions.delete(t); return false; }
  sessions.set(t, Date.now() + SESSION_MS);
  return true;
}
function needKasir(req) { if (!isKasir(req)) throw new HttpError(401, 'Masuk dengan PIN kasir dulu.'); }
function sameOrigin(req) {
  const o = req.headers.origin;
  if (!o) return true;
  try { return new URL(o).host === req.headers.host; } catch (e) { return false; }
}

/* ---------- gambar ---------- */
function saveImage(dataUrl) {
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw bad('Gambar harus berformat PNG, JPG, atau WebP.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length < 100 || buf.length > 3 * 1024 * 1024) throw bad('Ukuran gambar maksimal 3 MB.');
  const ok = m[1] === 'png' ? buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    : m[1] === 'jpeg' ? (buf[0] === 0xff && buf[1] === 0xd8)
      : (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP');
  if (!ok) throw bad('Isi berkas bukan gambar yang valid.');
  const name = crypto.randomBytes(10).toString('hex') + '.' + ({ png: 'png', jpeg: 'jpg', webp: 'webp' })[m[1]];
  fs.writeFileSync(path.join(UP, name), buf);
  return name;
}
function removeImage(name) {
  if (name && /^[a-f0-9]{20}\.(png|jpg|webp)$/.test(name)) { try { fs.unlinkSync(path.join(UP, name)); } catch (e) { /* sudah hilang */ } }
}
const imgUrl = (n) => n ? '/uploads/' + n : '';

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
  const a = Buffer.from(String(o.token)), b = Buffer.from(String(t || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ---------- pesanan ---------- */
function createOrder(body, ip) {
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
  touch();
  return o;
}
function setStatus(o, s) {
  if (o.s === s) return;
  const now = Date.now();
  o.s = s; o.upd = now;
  o.log = (o.log || []).concat([{ s, t: now }]).slice(-12);
  touch();
}

/* ---------- API ---------- */
async function api(req, res, url) {
  const p = url.pathname, m = req.method;
  const ip = clientIp(req);
  if (m === 'POST' && !sameOrigin(req)) throw new HttpError(403, 'Permintaan ditolak.');

  if (m === 'GET' && p === '/api/menu') {
    return send(res, 200, { shop: shopPublic(), menu: db.menu.map(menuView) });
  }
  if (m === 'POST' && p === '/api/orders') {
    const body = await readBody(req, 64 * 1024);
    const o = createOrder(body, ip);
    return send(res, 201, { code: o.code, token: o.token, order: orderPublic(o) });
  }
  let mm = /^\/api\/orders\/([A-Za-z]{2,3}-\d{4})(?:\/(paid|cancel))?$/.exec(p);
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
        o.paidClaim = Date.now(); o.upd = o.paidClaim; touch();
      } else {
        if (o.s !== 1) throw bad('Pesanan sudah diproses kasir dan tidak bisa dibatalkan di sini. Hubungi kasir.');
        setStatus(o, 9);
      }
      return send(res, 200, { order: orderPublic(o) });
    }
  }

  /* ----- kasir ----- */
  if (m === 'POST' && p === '/api/kasir/login') {
    if (limited('login:' + ip, 6, 60e3)) throw new HttpError(429, 'Terlalu banyak percobaan. Tunggu satu menit.');
    const body = await readBody(req, 1024);
    if (!checkPin(String(body.pin || '').slice(0, 64), db.shop.pin)) throw new HttpError(401, 'PIN salah.');
    const secure = String(req.headers['x-forwarded-proto'] || '') === 'https' && isLoopback(req);
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'kasir=' + newSession() + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + (SESSION_MS / 1000) + (secure ? '; Secure' : '') });
  }
  if (m === 'POST' && p === '/api/kasir/logout') {
    const t = parseCookies(req).kasir; if (t) sessions.delete(t);
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'kasir=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0' });
  }
  if (p.indexOf('/api/kasir/') === 0) {
    needKasir(req);
    if (m === 'GET' && p === '/api/kasir/state') {
      const v = parseInt(url.searchParams.get('v'), 10);
      if (v === db.ver) return send(res, 200, { v: db.ver, same: true });
      const s = db.shop;
      return send(res, 200, {
        v: db.ver, now: Date.now(), lan: lanUrls(), defaultPin: !!s.defaultPin,
        shop: Object.assign({}, shopPublic(), { qrisOn: !!s.qris }),
        menu: db.menu.map(menuView), orders: db.orders.map(orderKasir)
      });
    }
    if (m === 'POST' && p === '/api/kasir/order-status') {
      const b = await readBody(req, 1024);
      const o = findOrder(b.code), s = parseInt(b.s, 10);
      if (!o) throw new HttpError(404, 'Pesanan tidak ditemukan.');
      if (STATUS.indexOf(s) < 0) throw bad('Status tidak dikenal.');
      setStatus(o, s);
      return send(res, 200, { ok: true, v: db.ver });
    }
    if (m === 'POST' && p === '/api/kasir/menu') {
      const b = await readBody(req, 6 * 1024 * 1024);
      const name = clean(b.name, 60), price = int(b.price, 0, 10000000, 0);
      if (!name) throw bad('Isi nama produk.');
      if (price < 100) throw bad('Isi harga dalam rupiah, misalnya 14000.');
      let it = b.id ? db.menu.find(x => x.id === String(b.id)) : null;
      if (b.id && !it) throw new HttpError(404, 'Menu tidak ditemukan.');
      if (!it) {
        if (db.menu.length >= 200) throw bad('Jumlah menu sudah mencapai batas 200.');
        it = { id: 'm' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'), img: '' };
        db.menu.push(it);
      }
      it.name = name; it.price = price; it.cat = clean(b.cat, 24) || 'Lainnya'; it.desc = clean(b.desc, 200);
      it.badge = BADGES.indexOf(b.badge) >= 0 ? b.badge : ''; it.out = !!b.out;
      if (typeof b.img === 'string') {
        if (b.img === '') { removeImage(it.img); it.img = ''; }
        else { const f = saveImage(b.img); removeImage(it.img); it.img = f; }
      }
      touch();
      return send(res, 200, { ok: true, item: menuView(it) });
    }
    if (m === 'POST' && p === '/api/kasir/menu-out') {
      const b = await readBody(req, 1024);
      const it = db.menu.find(x => x.id === String(b.id));
      if (!it) throw new HttpError(404, 'Menu tidak ditemukan.');
      it.out = !!b.out; touch();
      return send(res, 200, { ok: true });
    }
    if (m === 'POST' && p === '/api/kasir/menu-delete') {
      const b = await readBody(req, 1024);
      const i = db.menu.findIndex(x => x.id === String(b.id));
      if (i < 0) throw new HttpError(404, 'Menu tidak ditemukan.');
      removeImage(db.menu[i].img); db.menu.splice(i, 1); touch();
      return send(res, 200, { ok: true });
    }
    if (m === 'POST' && p === '/api/kasir/shop') {
      const b = await readBody(req, 6 * 1024 * 1024);
      const s = db.shop;
      // Simpan/validasi gambar QRIS lebih dulu agar tidak ada perubahan setengah jadi bila gagal.
      let nextQrisImg = null;
      if (typeof b.qrisImg === 'string') nextQrisImg = b.qrisImg === '' ? '' : saveImage(b.qrisImg);
      if ('name' in b) s.name = clean(b.name, 40) || s.name;
      if ('tagline' in b) s.tagline = clean(b.tagline, 120);
      if ('promo' in b) s.promo = clean(b.promo, 120);
      if ('discount' in b) s.discount = int(b.discount, 0, 90, s.discount);
      if ('fee' in b) s.fee = int(b.fee, 0, 100000, s.fee);
      if ('eta' in b) s.eta = int(b.eta, 1, 240, s.eta);
      if ('cash' in b) s.cash = !!b.cash;
      if ('qris' in b) s.qris = !!b.qris;
      if ('qrisName' in b) s.qrisName = clean(b.qrisName, 40);
      if (nextQrisImg !== null) { removeImage(s.qrisImg); s.qrisImg = nextQrisImg; }
      if (!s.cash && !(s.qris && s.qrisImg)) s.cash = true; // minimal satu cara bayar
      if (b.newPin != null && b.newPin !== '') {
        const pin = String(b.newPin);
        if (!/^\d{4,12}$/.test(pin)) throw bad('PIN baru harus 4 sampai 12 angka.');
        s.pin = hashPin(pin); s.defaultPin = false;
      }
      touch();
      return send(res, 200, { ok: true });
    }
    throw new HttpError(404, 'Tidak ditemukan.');
  }
  throw new HttpError(404, 'Tidak ditemukan.');
}

/* ---------- berkas statis ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8' };
const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
function secHeaders(extra) {
  return Object.assign({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()' }, extra || {});
}
function serveFile(req, res, file, immutable) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, secHeaders({ 'Content-Type': 'text/plain; charset=utf-8' })); return res.end('Tidak ditemukan'); }
    const ext = path.extname(file).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const h = secHeaders({ 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' });
    if (ext === '.html') h['Content-Security-Policy'] = CSP;
    res.writeHead(200, h);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
}
function route(req, res) {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch (e) { res.writeHead(400); return res.end(); }
  const p = url.pathname;
  if (p.indexOf('/api/') === 0) {
    api(req, res, url).catch(err => {
      if (err instanceof HttpError) return send(res, err.code, { error: err.message });
      console.error(err);
      send(res, 500, { error: 'Terjadi masalah di server.' });
    });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, secHeaders()); return res.end(); }
  let rel;
  try { rel = decodeURIComponent(p); } catch (e) { res.writeHead(400); return res.end(); }
  if (rel.indexOf('\0') >= 0) { res.writeHead(400); return res.end(); }
  if (rel === '/' || rel === '/index.html') return serveFile(req, res, path.join(PUB, 'index.html'));
  if (rel === '/kasir' || rel === '/kasir/') return serveFile(req, res, path.join(PUB, 'kasir.html'));
  if (rel.indexOf('/uploads/') === 0) {
    const n = rel.slice(9);
    if (!/^[a-f0-9]{20}\.(png|jpg|webp)$/.test(n)) { res.writeHead(404, secHeaders()); return res.end(); }
    return serveFile(req, res, path.join(UP, n), true);
  }
  if (/^\/[A-Za-z0-9._-]+\.(js|css|svg|ico|png|jpg|webp)$/.test(rel)) return serveFile(req, res, path.join(PUB, rel.slice(1)));
  res.writeHead(404, secHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
  res.end('Tidak ditemukan');
}

/* ---------- mulai ---------- */
load();
pruneOrders();
flush();
setInterval(pruneOrders, 3600e3).unref();
const server = http.createServer(route);
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error('\nPort ' + PORT + ' sudah dipakai. Tutup program lain atau jalankan dengan PORT=3001 node server.js\n');
  else console.error(e);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  console.log('\n  Kedai berjalan.\n');
  console.log('  Layar kasir (laptop ini): http://localhost:' + PORT + '/kasir');
  console.log('  Menu pelanggan (laptop ini): http://localhost:' + PORT + '/');
  const lan = lanUrls();
  if (lan.length) { console.log('\n  Dari HP di Wi-Fi yang sama:'); lan.forEach(u => console.log('    ' + u + '   (kasir: ' + u + '/kasir)')); }
  if (db.shop.defaultPin) console.log('\n  PERHATIAN: PIN kasir masih 1234. Ganti di layar kasir > Pengaturan.');
  console.log('\n  Tekan Ctrl+C untuk berhenti.\n');
});
function bye() { try { if (saveTimer) clearTimeout(saveTimer); flush(); } catch (e) { /* abaikan */ } process.exit(0); }
process.on('SIGINT', bye);
process.on('SIGTERM', bye);
