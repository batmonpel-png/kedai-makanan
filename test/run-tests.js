'use strict';
/*
 * Uji end-to-end tanpa framework tambahan.
 * Menjalankan server sungguhan dengan DATA_DIR sementara; data asli tidak disentuh.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kedai-test-'));
const DATA = path.join(TMP, 'data');
const PORT = 39000 + Math.floor(Math.random() * 800);
const BASE = 'http://127.0.0.1:' + PORT;
const REAL_DB = path.join(ROOT, 'data', 'db.json');
const realHashBefore = fs.existsSync(REAL_DB) ? crypto.createHash('sha256').update(fs.readFileSync(REAL_DB)).digest('hex') : '';

let pass = 0, fail = 0, server = null, logs = '';
function check(name, cond, detail) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (detail ? '  (' + detail + ')' : '')); }
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function startServer() {
  const env = Object.assign({}, process.env, {
    DATA_DIR: DATA,
    PORT: String(PORT),
    HOST: '127.0.0.1',
    SESSION_SECRET: 'test-secret-jangan-dipakai-di-produksi',
    NODE_ENV: 'test'
  });
  delete env.KASIR_PIN;
  delete env.RESET_PIN;
  delete env.SUPABASE_URL;
  delete env.SUPABASE_SERVICE_ROLE_KEY;
  delete env.TRUST_PROXY;
  delete env.VERCEL;
  logs = '';
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', d => { logs += d.toString(); });
  p.stderr.on('data', d => { logs += d.toString(); });
  return p;
}
async function waitReady() {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(BASE + '/api/menu');
      if (r.ok) return;
    } catch (e) { /* belum siap */ }
    await sleep(100);
  }
  throw new Error('Server tidak siap. Log:\n' + logs);
}
async function stopServer() {
  if (!server) return;
  const p = server; server = null;
  await new Promise(resolve => {
    const t = setTimeout(() => { try { p.kill('SIGKILL'); } catch (e) { } resolve(); }, 3000);
    p.once('exit', () => { clearTimeout(t); resolve(); });
    try { p.kill('SIGTERM'); } catch (e) { clearTimeout(t); resolve(); }
  });
}
async function req(method, p, body, cookie, headers) {
  const h = Object.assign({}, headers || {});
  if (cookie) h.Cookie = cookie;
  if (body !== undefined && body !== null) h['Content-Type'] = 'application/json';
  const r = await fetch(BASE + p, { method, headers: h, body: (body === undefined || body === null) ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (e) { /* bukan JSON */ }
  const sc = r.headers.get('set-cookie') || '';
  return { status: r.status, json, text, setCookie: sc, cookie: sc ? sc.split(';')[0].trim() : null, headers: r.headers };
}
const ip = (n) => ({ 'x-forwarded-for': '10.0.0.' + n });
const SECRET = 'test-secret-jangan-dipakai-di-produksi';
function signToken(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return body + '.' + mac;
}
function decodeToken(token) {
  return JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'));
}
function cookieToken(setCookie) {
  const m = /(?:^|;\s*)kasir=([^;]+)/.exec(setCookie || '');
  return m ? m[1] : null;
}

let imgData = null;
function makePng() {
  const magic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return 'data:image/png;base64,' + Buffer.concat([magic, Buffer.alloc(240, 7)]).toString('base64');
}

(async () => {
  try {
    server = startServer();
    await waitReady();
    imgData = makePng();

    console.log('== Alur PIN pertama ==');
    let r = await req('GET', '/api/kasir/setup');
    check('instalasi baru meminta pembuatan PIN', r.status === 200 && r.json.required === true, JSON.stringify(r.json));
    r = await req('POST', '/api/kasir/login', { pin: '246810' }, null, ip(1));
    check('login sebelum PIN dibuat ditolak 409', r.status === 409, String(r.status));
    r = await req('POST', '/api/kasir/setup', { pin: '1234' }, null, ip(1));
    check('setup PIN 4 digit ditolak', r.status === 400, String(r.status));
    r = await req('POST', '/api/kasir/setup', { pin: '123456' }, null, ip(1));
    check('setup PIN berurutan ditolak', r.status === 400, String(r.status));
    r = await req('POST', '/api/kasir/setup', { pin: '111111' }, null, ip(1));
    check('setup PIN berulang ditolak', r.status === 400, String(r.status));
    r = await req('POST', '/api/kasir/setup', { pin: '246810' }, null, ip(1));
    check('setup PIN kuat berhasil 201', r.status === 201, JSON.stringify(r.json));
    check('setup memberi cookie session', !!r.cookie && /^kasir=/.test(r.cookie), r.setCookie);
    check('cookie HttpOnly', /HttpOnly/i.test(r.setCookie), r.setCookie);
    check('cookie SameSite=Strict', /SameSite=Strict/i.test(r.setCookie), r.setCookie);
    check('cookie Max-Age=43200', /Max-Age=43200/i.test(r.setCookie), r.setCookie);
    let cookie = r.cookie;
    r = await req('GET', '/api/kasir/setup');
    check('setelah setup tidak meminta PIN lagi', r.json.required === false, JSON.stringify(r.json));
    r = await req('POST', '/api/kasir/setup', { pin: '864209' }, null, ip(1));
    check('setup ulang ditolak 409', r.status === 409, String(r.status));

    const dbf = path.join(DATA, 'db.json');
    const rawDb = fs.readFileSync(dbf, 'utf8');
    const dbj = JSON.parse(rawDb);
    check('PIN tersimpan sebagai objek hash', dbj.shop.pin && typeof dbj.shop.pin === 'object' && /^[a-f0-9]{32}$/.test(dbj.shop.pin.salt) && /^[a-f0-9]{64}$/.test(dbj.shop.pin.hash));
    check('PIN plaintext tidak ada di db.json', rawDb.indexOf('246810') < 0);
    check('defaultPin selalu false', dbj.shop.defaultPin === false);

    console.log('== Login dan session ==');
    r = await req('POST', '/api/kasir/login', { pin: '000000' }, null, ip(2));
    check('PIN salah ditolak 401', r.status === 401, String(r.status));
    r = await req('POST', '/api/kasir/login', { pin: '246810' }, null, ip(2));
    check('login PIN benar 200', r.status === 200, JSON.stringify(r.json));
    cookie = r.cookie;
    r = await req('GET', '/api/kasir/state', null, cookie);
    check('state dengan cookie 200', r.status === 200, String(r.status));
    check('state tidak membocorkan PIN', JSON.stringify(r.json).indexOf('"pin"') < 0);
    r = await req('GET', '/api/kasir/state');
    check('state tanpa cookie 401', r.status === 401, String(r.status));
    const tampered = cookie.slice(0, -1) + (cookie.slice(-1) === 'a' ? 'b' : 'a');
    r = await req('GET', '/api/kasir/state', null, tampered);
    check('cookie dipalsukan ditolak 401', r.status === 401, String(r.status));
    const now = Date.now();
    const oldCreated = now - (12 * 3600e3 - 5 * 60e3);
    const nearExpiry = signToken({ created: oldCreated, exp: now + 20 * 60e3, pv: 1, jti: 'test-renew' });
    r = await req('GET', '/api/kasir/state', null, 'kasir=' + nearExpiry);
    check('session dekat batas absolut tetap diterima', r.status === 200, String(r.status));
    check('session dekat batas diperpanjang', !!r.setCookie && !!cookieToken(r.setCookie), r.setCookie);
    const renewed = r.setCookie ? decodeToken(cookieToken(r.setCookie)) : {};
    check('perpanjangan tidak melewati batas absolut 12 jam', renewed.created === oldCreated && renewed.exp <= oldCreated + 12 * 3600e3 && renewed.exp <= now + 6 * 60e3, JSON.stringify(renewed));
    r = await req('POST', '/api/kasir/login', { pin: '246810' }, null, Object.assign(ip(3), { 'x-forwarded-proto': 'https' }));
    check('cookie Secure saat HTTPS', /; Secure/i.test(r.setCookie), r.setCookie);

    console.log('== Menu ==');
    r = await req('POST', '/api/kasir/menu', { name: 'Test Mie', price: 10000, cat: 'Test', desc: 'Menu uji', badge: 'Hemat', out: false }, cookie);
    check('tambah menu 200', r.status === 200, JSON.stringify(r.json));
    const menuId = r.json && r.json.item && r.json.item.id;
    check('menu punya id', !!menuId);
    r = await req('POST', '/api/kasir/menu', { name: 'Menu Foto', price: 12000, cat: 'Test', desc: 'Dengan foto', badge: '', out: false, img: imgData }, cookie);
    check('tambah menu dengan gambar 200', r.status === 200, JSON.stringify(r.json));
    const imgMenuId = r.json.item.id;
    const imgUrl = r.json.item.img;
    check('gambar menu memakai URL /uploads/', /^\/uploads\/[a-f0-9]{20}\.png$/.test(imgUrl), imgUrl);
    let ir = await fetch(BASE + imgUrl);
    check('gambar menu bisa diakses', ir.ok && ir.headers.get('content-type') === 'image/png', ir.status + ' ' + ir.headers.get('content-type'));
    const badImg = 'data:image/png;base64,' + Buffer.alloc(240, 65).toString('base64');
    r = await req('POST', '/api/kasir/menu', { name: 'Menu Gagal', price: 9000, cat: 'Test', desc: '', badge: '', out: false, img: badImg }, cookie);
    check('gambar tidak valid ditolak 400', r.status === 400, String(r.status));
    r = await req('GET', '/api/menu');
    check('menu gagal tidak setengah tersimpan', !r.json.menu.some(m => m.name === 'Menu Gagal'));
    r = await req('POST', '/api/kasir/menu', { id: menuId, name: 'Test Mie Update', price: 11000, cat: 'Test', desc: 'Diubah', badge: 'Baru', out: false }, cookie);
    check('edit menu 200', r.status === 200 && r.json.item.name === 'Test Mie Update', JSON.stringify(r.json));
    r = await req('POST', '/api/kasir/menu-out', { id: menuId, out: true }, cookie);
    check('tandai menu habis 200', r.status === 200, String(r.status));
    r = await req('GET', '/api/menu');
    check('menu habis terlihat publik', r.json.menu.find(m => m.id === menuId).out === true);
    r = await req('POST', '/api/kasir/menu-out', { id: menuId, out: false }, cookie);
    check('menu tersedia lagi 200', r.status === 200, String(r.status));

    console.log('== Pengaturan dan QRIS ==');
    r = await req('POST', '/api/kasir/shop', { qris: true, qrisImg: imgData, qrisName: 'Test QRIS' }, cookie);
    check('unggah QRIS 200', r.status === 200, JSON.stringify(r.json));
    r = await req('GET', '/api/menu');
    const qrisUrl = r.json.shop.qrisImg;
    check('QRIS tampil di menu publik', r.json.shop.qris === true && /^\/uploads\//.test(qrisUrl), qrisUrl);
    ir = await fetch(BASE + qrisUrl);
    check('gambar QRIS bisa diakses', ir.ok, String(ir.status));
    r = await req('POST', '/api/kasir/shop', { newPin: '123', qrisImg: makePng() }, cookie);
    check('PIN tidak valid menolak seluruh perubahan', r.status === 400, String(r.status));
    r = await req('GET', '/api/menu');
    check('QRIS lama tidak berubah setelah gagal', r.json.shop.qrisImg === qrisUrl, r.json.shop.qrisImg);
    r = await req('POST', '/api/kasir/shop', { name: 'Kedai Uji', discount: 10, fee: 500, eta: 9, cash: true, qris: true }, cookie);
    check('simpan pengaturan 200', r.status === 200, JSON.stringify(r.json));
    r = await req('GET', '/api/menu');
    check('pengaturan tampil publik', r.json.shop.name === 'Kedai Uji' && r.json.shop.fee === 500);

    console.log('== Pesanan dan pembayaran ==');
    r = await req('POST', '/api/orders', { name: 'Pelanggan Uji', phone: '081234567890', table: '7', mode: 'dine', method: 'cash', student: true, note: 'tanpa sambal', items: [{ id: menuId, q: 2 }] }, null, ip(10));
    check('buat pesanan 201', r.status === 201, JSON.stringify(r.json));
    const order = r.json;
    check('total dihitung server', order.order.total === 11000 * 2 - Math.round(11000 * 2 * 10 / 100) + 500, String(order.order.total));
    check('respons publik tanpa nomor telepon', !('phone' in order.order) && !('token' in order.order));
    r = await req('GET', '/api/orders/' + order.code + '?t=' + order.token);
    check('lacak pesanan dengan token 200', r.status === 200 && r.json.order.code === order.code, String(r.status));
    r = await req('GET', '/api/orders/' + order.code + '?t=undefined');
    check('token "undefined" ditolak 404', r.status === 404, String(r.status));
    r = await req('GET', '/api/orders/' + order.code + '?t=000000000000000000');
    check('token salah ditolak 404', r.status === 404, String(r.status));
    r = await req('POST', '/api/orders/' + order.code + '/paid', { t: order.token }, null, ip(10));
    check('pelanggan menandai bayar 200', r.status === 200 && r.json.order.paidClaim > 0, String(r.status));
    r = await req('POST', '/api/kasir/order-status', { code: order.code, s: 4 }, cookie);
    check('lompat status 1 -> 4 ditolak', r.status === 400, String(r.status));
    for (const s of [2, 3, 4, 5]) {
      r = await req('POST', '/api/kasir/order-status', { code: order.code, s }, cookie);
      check('status pesanan -> ' + s, r.status === 200, String(r.status));
    }
    r = await req('POST', '/api/orders', { name: 'Pelanggan Batal', phone: '081234567891', table: '', mode: 'take', method: 'cash', items: [{ id: menuId, q: 1 }] }, null, ip(11));
    check('buat pesanan kedua 201', r.status === 201, String(r.status));
    const order2 = r.json;
    r = await req('POST', '/api/orders/' + order2.code + '/cancel', { t: order2.token }, null, ip(11));
    check('pelanggan membatalkan pesanan 200', r.status === 200 && r.json.order.s === 9, String(r.status));
    r = await req('POST', '/api/orders', { name: 'Qty Salah', phone: '081234567892', table: '', mode: 'dine', method: 'cash', items: [{ id: menuId, q: 1.5 }] }, null, ip(12));
    check('qty desimal tidak menjadi 15', r.status === 400, String(r.status));
    r = await req('POST', '/api/orders', { name: 'Qty Negatif', phone: '081234567893', table: '', mode: 'dine', method: 'cash', items: [{ id: menuId, q: -2 }] }, null, ip(13));
    check('qty negatif ditolak', r.status === 400, String(r.status));

    console.log('== Ganti PIN dan pencabutan session ==');
    r = await req('POST', '/api/kasir/shop', { newPin: '864209' }, cookie);
    check('ganti PIN kuat 200', r.status === 200, JSON.stringify(r.json));
    const newCookie = r.cookie;
    check('ganti PIN memberi cookie baru', !!newCookie && newCookie !== cookie);
    r = await req('GET', '/api/kasir/state', null, cookie);
    check('cookie lama setelah ganti PIN 401', r.status === 401, String(r.status));
    r = await req('GET', '/api/kasir/state', null, newCookie);
    check('cookie baru setelah ganti PIN 200', r.status === 200, String(r.status));
    r = await req('POST', '/api/kasir/login', { pin: '246810' }, null, ip(20));
    check('PIN lama tidak bisa login', r.status === 401, String(r.status));
    r = await req('POST', '/api/kasir/login', { pin: '864209' }, null, ip(21));
    check('PIN baru bisa login', r.status === 200, String(r.status));
    const loginCookie = r.cookie;
    r = await req('POST', '/api/kasir/logout', {}, loginCookie);
    check('logout 200 dan Max-Age=0', r.status === 200 && /Max-Age=0/i.test(r.setCookie), r.setCookie);
    r = await req('GET', '/api/kasir/state', null, loginCookie);
    check('session setelah logout 401', r.status === 401, String(r.status));
    r = await req('POST', '/api/kasir/login', { pin: '864209' }, null, ip(22));
    const allCookie = r.cookie;
    r = await req('POST', '/api/kasir/logout-all', {}, allCookie);
    check('logout semua perangkat 200', r.status === 200, String(r.status));
    r = await req('GET', '/api/kasir/state', null, allCookie);
    check('session lama setelah logout-all 401', r.status === 401, String(r.status));
    r = await req('GET', '/api/kasir/state', null, newCookie);
    check('session PIN-baru ikut dicabut logout-all 401', r.status === 401, String(r.status));
    r = await req('POST', '/api/kasir/login', { pin: '864209' }, null, ip(23));
    check('login lagi setelah logout-all 200', r.status === 200, String(r.status));
    const afterAllCookie = r.cookie;

    console.log('== Berkas statis ==');
    let sr = await fetch(BASE + '/');
    check('halaman pelanggan 200', sr.ok && /text\/html/.test(sr.headers.get('content-type')), String(sr.status));
    sr = await fetch(BASE + '/kasir');
    check('halaman kasir 200', sr.ok && /text\/html/.test(sr.headers.get('content-type')), String(sr.status));
    sr = await fetch(BASE + '/app.css');
    check('CSS 200', sr.ok, String(sr.status));
    sr = await fetch(BASE + '/uploads/..%2F..%2Fdata%2Fdb.json');
    check('path traversal upload ditolak', sr.status === 404, String(sr.status));
    r = await req('GET', '/api/menu');
    check('menu publik tanpa data sensitif', !JSON.stringify(r.json).includes('081234567890'));
    r = await req('GET', '/api?__path=menu');
    check('rewrite Vercel __path berfungsi', r.status === 200 && Array.isArray(r.json.menu), String(r.status));

    console.log('== Hapus menu dan gambar ==');
    r = await req('POST', '/api/kasir/menu-delete', { id: imgMenuId }, afterAllCookie);
    check('hapus menu 200', r.status === 200, String(r.status));
    sr = await fetch(BASE + imgUrl);
    check('gambar menu ikut terhapus', sr.status === 404, String(sr.status));

    console.log('== Persistensi setelah restart ==');
    await stopServer();
    server = startServer();
    await waitReady();
    const backupDir = path.join(DATA, 'backups');
    const backups = fs.existsSync(backupDir)
      ? fs.readdirSync(backupDir).filter(n => /^db-\d{8}-\d{6}\.json$/.test(n))
      : [];
    check('cadangan lokal otomatis dibuat saat server mulai', backups.length >= 1, backups.join(', '));
    r = await req('GET', '/api/kasir/setup');
    check('restart tetap punya PIN', r.json.required === false, JSON.stringify(r.json));
    r = await req('POST', '/api/kasir/login', { pin: '864209' }, null, ip(30));
    check('login setelah restart 200', r.status === 200, String(r.status));
    r = await req('GET', '/api/kasir/state', null, r.cookie);
    check('pesanan tersimpan setelah restart', r.status === 200 && r.json.orders.some(o => o.code === order.code && o.s === 5));
    check('menu tersimpan setelah restart', r.status === 200 && r.json.menu.some(m => m.name === 'Test Mie Update'));

    console.log('== Data asli ==');
    const realHashAfter = fs.existsSync(REAL_DB) ? crypto.createHash('sha256').update(fs.readFileSync(REAL_DB)).digest('hex') : '';
    check('data/db.json asli tidak berubah', realHashBefore === realHashAfter, realHashBefore + ' vs ' + realHashAfter);
  } catch (e) {
    fail++;
    console.error('\nERROR:', e && e.stack || e);
    if (logs) console.error('\nLog server:\n' + logs);
  } finally {
    await stopServer();
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* abaikan */ }
  }

  console.log('\nHasil: ' + pass + ' PASS, ' + fail + ' FAIL');
  if (fail) process.exit(1);
})();
