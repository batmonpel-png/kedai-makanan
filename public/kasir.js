/* Layar kasir: pesanan masuk, status, menu, QR meja, pengaturan, scan kode pesanan. */
(function () {
'use strict';
var K = window.K, $ = K.$, $$ = K.$$, esc = K.esc, rp = K.rp, ic = K.ic, ls = K.ls, hhmm = K.hhmm, toast = K.toast, api = K.api, imgOf = K.imgOf;

var st = { v: 0, shop: null, menu: [], orders: [], lan: [], defaultPin: false };
var tab = 'orders', ofilter = 'active', focus = null, pendingFocus = null;
var editing = null, armDel = null, armCancel = null, setForm = null, setPend = {}, setDirty = false, setBusy = false;
var known = null, online = true, sound = ls.get('ks.sound', true) !== false, pollT = null, running = false;
var base = ls.get('ks.base', '') || '', tables = ls.get('ks.tables', 10) || 10;

/* parameter ?order=KODE (dari QR pelanggan yang discan kamera HP) */
(function () {
  var m = /[?&]order=([A-Za-z]{2,3}-\d{4})/.exec(location.search);
  if (m) pendingFocus = m[1].toUpperCase();
})();

/* ---------- bunyi, getar, layar tetap menyala ---------- */
var actx = null, wl = null;
function unlockAudio() {
  try {
    if (!actx) { var A = window.AudioContext || window.webkitAudioContext; if (A) actx = new A(); }
    if (actx && actx.state === 'suspended') actx.resume();
  } catch (e) { /* abaikan */ }
  audioHint();
}
function audioOk() { return !!(actx && actx.state === 'running'); }
function beep() {
  if (!sound || !audioOk()) return false;
  var t = actx.currentTime;
  [[880, 0], [1175, 0.2], [880, 0.4], [1175, 0.6]].forEach(function (p) {
    var o = actx.createOscillator(), g = actx.createGain();
    o.type = 'sine'; o.frequency.value = p[0];
    g.gain.setValueAtTime(0.0001, t + p[1]); g.gain.linearRampToValueAtTime(0.3, t + p[1] + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + p[1] + 0.17);
    o.connect(g); g.connect(actx.destination); o.start(t + p[1]); o.stop(t + p[1] + 0.2);
  });
  return true;
}
function audioHint() { var h = $('#audiohint'); if (h) h.hidden = !(sound && !audioOk()); }
function wake() { try { if (navigator.wakeLock && !document.hidden) navigator.wakeLock.request('screen').then(function (l) { wl = l; }, function () { }); } catch (e) { /* abaikan */ } }
document.addEventListener('pointerdown', unlockAudio, { passive: true });
document.addEventListener('keydown', unlockAudio);
document.addEventListener('visibilitychange', function () { if (!document.hidden) { wake(); if (running) { clearTimeout(pollT); poll(); } } });

/* ---------- login / PIN pertama ---------- */
function authShell(inner) {
  $('#app').className = '';
  $('#app').innerHTML = '<div class="bg" aria-hidden="true"></div>' + K.SPRITE +
    '<div class="login"><form class="panel glass" id="lf">' + inner + '</form></div>' +
    '<div class="toast" id="toast" role="status" aria-live="polite"></div>';
}
function loginView(msg) {
  stopCam(); running = false; clearTimeout(pollT);
  api('/api/kasir/setup').then(function (r) {
    if (r && r.required) setupView(msg); else renderLogin(msg);
  }, function () { renderLogin(msg); });
}
function renderLogin(msg) {
  authShell('<span class="mark">' + ic('store') + '</span><h1>Layar kasir</h1><p class="muted">Masukkan PIN kasir untuk melihat pesanan masuk.</p>' +
    '<label class="fld" style="margin:0"><span>PIN</span><input id="pin" type="password" inputmode="numeric" autocomplete="current-password" maxlength="12" placeholder="PIN kasir"></label>' +
    '<div class="err" id="e-pin" style="margin:0"' + (msg ? '' : ' hidden') + '>' + esc(msg || '') + '</div>' +
    '<button class="btn btn-red block" type="submit" id="btn-login">Masuk</button>' +
    '<small>Bukan kasir? Menu pelanggan ada di <a href="/">halaman utama</a>.</small>');
  var f = $('#lf'); var p = $('#pin'); if (p) p.focus();
  f.addEventListener('submit', function (e) {
    e.preventDefault(); unlockAudio();
    var b = $('#btn-login'); b.disabled = true; b.textContent = 'Memeriksa...';
    api('/api/kasir/login', { pin: $('#pin').value }).then(function () { start(); }, function (err) {
      if (err.status === 409) return loginView(err.message);
      b.disabled = false; b.textContent = 'Masuk'; var el = $('#e-pin'); el.hidden = false; el.textContent = err.message; $('#pin').select();
    });
  });
}
function setupView(msg) {
  authShell('<span class="mark">' + ic('store') + '</span><h1>Buat PIN kasir</h1><p class="muted">Ini instalasi baru. Buat PIN sendiri 6-12 angka. PIN ini melindungi pesanan dan pengaturan kedai.</p>' +
    '<label class="fld" style="margin:0"><span>PIN baru</span><input id="pin" type="password" inputmode="numeric" autocomplete="new-password" maxlength="12" minlength="6" placeholder="6-12 angka"></label>' +
    '<label class="fld" style="margin:0"><span>Ulangi PIN</span><input id="pin2" type="password" inputmode="numeric" autocomplete="new-password" maxlength="12" minlength="6" placeholder="Ulangi PIN"></label>' +
    '<div class="err" id="e-pin" style="margin:0"' + (msg ? '' : ' hidden') + '>' + esc(msg || '') + '</div>' +
    '<button class="btn btn-red block" type="submit" id="btn-login">Buat PIN &amp; masuk</button>' +
    '<small>Jangan pakai 123456, 111111, atau angka berurutan.</small>');
  var f = $('#lf'); var p = $('#pin'); if (p) p.focus();
  f.addEventListener('submit', function (e) {
    e.preventDefault(); unlockAudio();
    var pin = $('#pin').value, pin2 = $('#pin2').value, el = $('#e-pin');
    function fail(m) { el.hidden = false; el.textContent = m; }
    if (!/^\d{6,12}$/.test(pin)) return fail('PIN harus 6 sampai 12 angka.');
    if (pin !== pin2) return fail('Ulangi PIN dengan angka yang sama.');
    var b = $('#btn-login'); b.disabled = true; b.textContent = 'Menyimpan...';
    api('/api/kasir/setup', { pin: pin }).then(function () { start(); }, function (err) {
      b.disabled = false; b.textContent = 'Buat PIN & masuk'; fail(err.message);
    });
  });
}

/* ---------- kerangka ---------- */
function mountShell() {
  $('#app').className = 'kasir-app';
  $('#app').innerHTML = '<div class="bg" aria-hidden="true"></div>' + K.SPRITE +
    '<header class="top glass"><div class="brand"><span class="mark">' + ic('store') + '</span><span><b id="k-name"></b><small id="k-conn"></small></span></div>' +
    '<div class="top-r"><button class="icon-btn" data-act="scan" aria-label="Scan kode pesanan">' + ic('scan') + '</button><button class="icon-btn" data-act="sound" id="btn-sound" aria-label="Bunyi notifikasi"></button><button class="icon-btn" data-act="logout" aria-label="Keluar">' + ic('logout') + '</button></div></header>' +
    '<main class="kwrap" id="kmain"></main>' +
    '<nav class="knav glass-2" id="knav" aria-label="Menu kasir"></nav>' +
    '<div class="toast" id="toast" role="status" aria-live="polite"></div>' +
    '<div class="scan" id="scan" hidden role="dialog" aria-label="Scan kode pesanan"><div class="scan-t"><b>Scan kode pesanan</b><button class="icon-btn" data-act="scanclose" aria-label="Tutup">' + ic('close') + '</button></div>' +
    '<div class="frame" id="frame"><video id="cam" playsinline muted></video><div class="aim" id="aim" hidden></div><p id="scanmsg" style="position:relative;max-width:34ch"></p></div>' +
    '<form id="scanform" style="display:grid;gap:8px"><label class="fld" style="margin:0"><span>Atau ketik kode pesanan</span><input id="scancode" placeholder="Contoh: CR-4821" autocapitalize="characters" autocomplete="off" maxlength="9"></label><button class="btn btn-red block" type="submit">Buka pesanan</button></form></div>';
  renderHead(); renderNav();
}
function renderHead() {
  if (st.shop) $('#k-name').textContent = st.shop.name + ' · Kasir';
  $('#k-conn').innerHTML = '<span class="dot-s' + (online ? '' : ' off') + '"></span>' + (online ? 'Terhubung' : 'Terputus, mencoba lagi...');
  var b = $('#btn-sound'); if (b) { b.innerHTML = ic(sound ? 'vol' : 'volx'); b.setAttribute('aria-pressed', sound ? 'true' : 'false'); b.setAttribute('aria-label', sound ? 'Matikan bunyi notifikasi' : 'Nyalakan bunyi notifikasi'); }
}
function activeCount() { return st.orders.filter(function (o) { return o.s >= 1 && o.s <= 4; }).length; }
function renderNav() {
  var n = activeCount();
  var items = [['orders', 'list', 'Pesanan'], ['menu', 'bowl', 'Menu'], ['qr', 'qr', 'QR meja'], ['set', 'gear', 'Pengaturan']];
  $('#knav').innerHTML = items.map(function (t) { return '<button data-act="tab" data-v="' + t[0] + '" class="' + (tab === t[0] ? 'on' : '') + '">' + ic(t[1]) + '<span>' + t[2] + '</span>' + (t[0] === 'orders' && n ? '<i class="cnt">' + n + '</i>' : '') + '</button>'; }).join('');
  document.title = (n ? '(' + n + ') ' : '') + (st.shop ? st.shop.name + ' · ' : '') + 'Kasir';
}

/* ---------- polling ---------- */
function start() {
  running = true; mountShell(); wake();
  api('/api/kasir/state?v=0').then(function (r) { applyState(r, true); schedule(); }, function (e) {
    if (e.status === 401) return loginView(); online = false; renderHead(); schedule();
  });
}
function schedule() { clearTimeout(pollT); if (!running) return; pollT = setTimeout(poll, document.hidden ? 8000 : 2500); }
function poll() {
  if (!running) return;
  api('/api/kasir/state?v=' + st.v).then(function (r) {
    var was = online; online = true;
    if (!r.same) applyState(r, false); else if (!was) renderHead();
    schedule();
  }, function (e) {
    if (e.status === 401) { loginView('Sesi berakhir. Masuk lagi dengan PIN.'); return; }
    if (online) { online = false; renderHead(); }
    schedule();
  });
}
function applyState(r, first) {
  var codes = {}, fresh = [];
  r.orders.forEach(function (o) { codes[o.code] = 1; if (known && !known[o.code] && o.s === 1) fresh.push(o); });
  known = codes;
  st = { v: r.v, shop: r.shop, menu: r.menu, orders: r.orders, lan: r.lan || [], defaultPin: !!r.defaultPin };
  online = true; renderHead(); renderNav();
  if (fresh.length) {
    var o = fresh[0];
    toast('Pesanan baru ' + o.code + (o.table ? ' · Meja ' + o.table : '') + ' · ' + rp(o.total));
    try { navigator.vibrate && navigator.vibrate([250, 120, 250]); } catch (e) { /* abaikan */ }
    if (!beep()) audioHint();
  }
  if (first) { audioHint(); }
  renderTab(first);
  if (pendingFocus) { var c = pendingFocus; pendingFocus = null; try { history.replaceState(null, '', '/kasir'); } catch (e) { /* abaikan */ } openByCode(c); }
}
function renderTab(force) {
  if (tab === 'orders') renderOrders();
  else if (tab === 'menu') { if (force || !editing) renderMenu(); }
  else if (tab === 'qr') { if (force) renderQR(); }
  else if (tab === 'set') { if (force || !setDirty) renderSet(); }
}

/* ---------- pesanan ---------- */
var NAME = { 1: 'Menunggu pembayaran', 2: 'Dibayar', 3: 'Dimasak', 4: 'Siap disajikan', 5: 'Selesai', 9: 'Dibatalkan' };
var SHORT = { 1: 'Baru', 2: 'Dibayar', 3: 'Dimasak', 4: 'Siap', 5: 'Selesai', 9: 'Batal' };
function waLink(p) { var n = String(p || '').replace(/\D/g, ''); if (n.charAt(0) === '0') n = '62' + n.slice(1); return 'https://wa.me/' + n; }
function isToday(ts) { return new Date(ts).toDateString() === new Date().toDateString(); }
function primary(o) {
  if (o.s === 1) return { to: 2, label: o.method === 'qris' ? 'Pembayaran diterima' : 'Terima tunai' };
  if (o.s === 2) return { to: 3, label: 'Mulai masak' };
  if (o.s === 3) return { to: 4, label: 'Siap disajikan' };
  if (o.s === 4) return { to: 5, label: 'Selesai' };
  if (o.s === 5) return { to: 4, label: 'Kembalikan ke Siap', glass: true };
  return { to: 1, label: 'Aktifkan lagi', glass: true };
}
function orderCard(o) {
  var p = primary(o), pay = o.method === 'qris' ? 'QRIS GoPay' : 'Tunai';
  var payTxt = '<b>' + pay + ' · ' + rp(o.total) + '</b>';
  if (o.s === 1) payTxt += ' · belum dibayar';
  else if (o.s >= 2 && o.s !== 9) payTxt += ' · sudah dibayar';
  if (o.s === 1 && o.paidClaim) payTxt += '<span class="claim">Pelanggan menandai sudah bayar pukul ' + hhmm(o.paidClaim) + '. Cek notifikasi GoPay sebelum menekan tombol.</span>';
  var items = o.items.map(function (i) { return '<li><b>' + i.q + '×</b><span>' + esc(i.n) + '</span></li>'; }).join('');
  var cancelBtn = (o.s >= 1 && o.s <= 4) ? '<button class="btn btn-glass" data-act="cancel" data-id="' + esc(o.code) + '">' + (armCancel === o.code ? 'Yakin batal?' : 'Batalkan') + '</button>' : '';
  return '<article class="kc glass" id="o-' + esc(o.code) + '"><div class="kc-h"><b class="code">' + esc(o.code) + '</b><span class="stc st' + o.s + '">' + SHORT[o.s] + '</span><small>' + hhmm(o.ts) + '</small></div>' +
    '<div class="kc-m">' + (o.table ? 'Meja ' + esc(o.table) : 'Tanpa meja') + ' · ' + (o.mode === 'take' ? 'Bawa pulang' : 'Makan di sini') + ' · ' + esc(o.name) + '</div>' +
    '<div class="kc-pay">' + payTxt + '</div><ul class="kc-i">' + items + '</ul>' +
    (o.note ? '<div class="kc-n">Catatan: ' + esc(o.note) + '</div>' : '') +
    (o.student ? '<div class="kc-n">Mahasiswa: cek KTM (diskon ' + rp(o.disc) + ')</div>' : '') +
    '<div class="kc-t"><span>Total' + (o.fee ? ' (termasuk biaya layanan)' : '') + '</span><b>' + rp(o.total) + '</b></div>' +
    '<div class="kc-c"><a class="btn btn-glass sm" href="' + esc(waLink(o.phone)) + '" target="_blank" rel="noopener">' + ic('chat') + 'WhatsApp</a><a class="btn btn-glass sm" href="tel:' + esc(String(o.phone).replace(/\D/g, '')) + '">' + ic('phone') + esc(o.phone) + '</a></div>' +
    '<div class="kc-a"><button class="btn ' + (p.glass ? 'btn-glass' : (o.s === 3 || o.s === 4 ? 'ok' : 'btn-red')) + '" data-act="status" data-id="' + esc(o.code) + '" data-v="' + p.to + '">' + p.label + '</button>' + cancelBtn + '</div></article>';
}
function renderOrders() {
  var m = $('#kmain'); if (!m) return;
  var all = st.orders, h = '';
  h += '<div class="hint" id="audiohint" ' + (sound && !audioOk() ? '' : 'hidden') + '><span>Ketuk layar sekali agar bunyi notifikasi pesanan baru aktif.</span><button class="btn btn-red sm" data-act="unlock">Aktifkan bunyi</button></div>';
  if (focus) {
    var o = all.filter(function (x) { return x.code === focus; })[0];
    h += '<div class="banner"><span>Menampilkan pesanan ' + esc(focus) + '</span><button class="btn btn-glass sm" data-act="unfocus">Tampilkan semua</button></div>';
    h += o ? '<div class="ocgrid">' + orderCard(o) + '</div>' : '<div class="panel glass empty-st"><b>Pesanan tidak ditemukan</b><span class="muted">Mungkin sudah dihapus otomatis (lebih dari 7 hari).</span></div>';
    m.innerHTML = h; flashCard(focus); return;
  }
  var today = all.filter(function (o) { return o.s >= 2 && o.s <= 5 && isToday(o.ts); });
  var money = today.reduce(function (a, o) { return a + o.total; }, 0);
  h += '<div class="sumrow"><div class="glass"><small>Pesanan aktif</small><b>' + activeCount() + '</b></div><div class="glass"><small>Dibayar hari ini</small><b>' + today.length + ' pesanan</b></div><div class="glass"><small>Pemasukan</small><b>' + rp(money) + '</b></div></div>';
  var nDone = all.filter(function (o) { return o.s === 5; }).length, nCancel = all.filter(function (o) { return o.s === 9; }).length;
  h += '<div class="chips" role="group" aria-label="Filter pesanan"><button class="chip' + (ofilter === 'active' ? ' on' : '') + '" data-act="ofilter" data-v="active">Aktif (' + activeCount() + ')</button><button class="chip' + (ofilter === 'done' ? ' on' : '') + '" data-act="ofilter" data-v="done">Selesai (' + nDone + ')</button><button class="chip' + (ofilter === 'cancel' ? ' on' : '') + '" data-act="ofilter" data-v="cancel">Batal (' + nCancel + ')</button></div>';
  if (ofilter === 'active') {
    var any = false;
    [1, 2, 3, 4].forEach(function (s) {
      var list = all.filter(function (o) { return o.s === s; }).sort(function (a, b) { return a.ts - b.ts; });
      if (!list.length) return; any = true;
      h += '<div class="secth">' + NAME[s] + ' <i>' + list.length + '</i></div><div class="ocgrid">' + list.map(orderCard).join('') + '</div>';
    });
    if (!any) h += '<div class="panel glass empty-st"><b>Belum ada pesanan aktif</b><span class="muted">Pesanan baru muncul di sini otomatis dan berbunyi. Layar tidak perlu dimuat ulang.</span></div>';
  } else {
    var want = ofilter === 'done' ? 5 : 9;
    var l2 = all.filter(function (o) { return o.s === want; }).slice(0, 40);
    h += l2.length ? '<div class="ocgrid">' + l2.map(orderCard).join('') + '</div>' : '<div class="panel glass empty-st"><b>Belum ada</b></div>';
  }
  m.innerHTML = h;
}
function flashCard(code) {
  var el = document.getElementById('o-' + code); if (!el) return;
  el.classList.add('flash');
  try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* abaikan */ }
}
function openByCode(code) {
  code = String(code || '').toUpperCase();
  var o = st.orders.filter(function (x) { return x.code === code; })[0];
  if (!o) { toast('Kode ' + code + ' tidak ditemukan.'); return false; }
  focus = code; tab = 'orders'; closeScan(); renderNav(); renderOrders(); return true;
}
function setStatus(code, s, el) {
  if (el) el.disabled = true;
  api('/api/kasir/order-status', { code: code, s: s }).then(function (r) {
    var o = st.orders.filter(function (x) { return x.code === code; })[0];
    if (o) { o.s = s; o.upd = Date.now(); }
    armCancel = null;
    renderNav(); renderOrders();
    toast(s === 4 ? 'Pelanggan akan melihat: pesanan siap disajikan.' : 'Status diperbarui: ' + NAME[s]);
  }, function (e) { if (el) el.disabled = false; toast(e.message); });
}

/* ---------- scan ---------- */
var camStream = null, scanT = null;
function parseCode(text) {
  var m = /[?&]order=([A-Za-z]{2,3}-\d{4})/.exec(text) || /\b([A-Za-z]{2,3}-\d{4})\b/.exec(text);
  return m ? m[1].toUpperCase() : null;
}
function openScan() {
  $('#scan').hidden = false; $('#scancode').value = '';
  var msg = $('#scanmsg'), aim = $('#aim'); aim.hidden = true;
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    msg.textContent = 'Scan di dalam halaman belum didukung browser ini. Cara lain: scan QR pelanggan dengan kamera HP biasa (langsung membuka pesanannya di sini), atau ketik kodenya di bawah.'; return;
  }
  if (!window.isSecureContext) { msg.textContent = 'Kamera hanya bisa dipakai lewat alamat https atau localhost. Scan QR pelanggan dengan kamera HP biasa, atau ketik kodenya di bawah.'; return; }
  var det; try { det = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { msg.textContent = 'Pembaca QR tidak tersedia. Ketik kode pesanan di bawah.'; return; }
  msg.textContent = 'Membuka kamera...';
  navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }).then(function (stream) {
    if ($('#scan').hidden) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
    camStream = stream; var v = $('#cam'); v.srcObject = stream; v.play().catch(function () { });
    msg.textContent = ''; aim.hidden = false; loop(det);
  }, function () { msg.textContent = 'Kamera tidak bisa dibuka. Izinkan akses kamera di browser, atau ketik kode pesanan di bawah.'; });
}
function loop(det) {
  scanT = setTimeout(function () {
    var v = $('#cam'); if (!camStream || !v) return;
    if (v.readyState >= 2) {
      det.detect(v).then(function (r) {
        var c = r && r.length ? parseCode(r[0].rawValue || '') : null;
        if (c) { if (!openByCode(c)) loop(det); } else loop(det);
      }, function () { loop(det); });
    } else loop(det);
  }, 300);
}
function stopCam() { clearTimeout(scanT); if (camStream) { camStream.getTracks().forEach(function (t) { t.stop(); }); camStream = null; } var v = $('#cam'); if (v) v.srcObject = null; }
function closeScan() { stopCam(); var s = $('#scan'); if (s) s.hidden = true; }

/* ---------- menu ---------- */
function fld(id, label, val, extra) { return '<label class="fld"><span>' + label + '</span><input id="' + id + '" value="' + esc(val) + '" ' + (extra || '') + '></label>'; }
function panel(title, inner) { return '<div class="panel glass">' + (title ? '<div class="h3">' + esc(title) + '</div>' : '') + inner + '</div>'; }
function editorHTML() {
  var m = editing.data, cs = [];
  st.menu.forEach(function (x) { if (x.cat && cs.indexOf(x.cat) < 0) cs.push(x.cat); });
  var shown = editing.img === undefined ? m.img : editing.img;
  return '<div class="editor"><div class="h3">' + (editing.id ? 'Ubah menu' : 'Menu baru') + '</div>' +
    fld('e-name', 'Nama produk', m.name, 'maxlength="60" placeholder="Contoh: Mie Cabe Rawit"') +
    '<div class="two">' + fld('e-price', 'Harga (Rp)', m.price || '', 'inputmode="numeric" placeholder="14000"') +
    '<label class="fld"><span>Kategori</span><input id="e-cat" list="cats" maxlength="24" value="' + esc(m.cat) + '" placeholder="Mie, Nasi, Minuman"><datalist id="cats">' + cs.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist></label></div>' +
    '<label class="fld"><span>Deskripsi</span><textarea id="e-desc" maxlength="200" placeholder="Ceritakan rasa dan porsinya">' + esc(m.desc) + '</textarea></label>' +
    '<label class="fld"><span>Label</span><select id="e-badge">' + ['', 'Terlaris', 'Pedas', 'Hemat', 'Baru', 'Promo'].map(function (b) { return '<option value="' + b + '"' + (m.badge === b ? ' selected' : '') + '>' + (b || 'Tanpa label') + '</option>'; }).join('') + '</select></label>' +
    '<div class="fld"><span>Foto makanan</span><div class="pv" id="e-pv">' + (shown ? '<img src="' + esc(shown) + '" alt="Pratinjau foto">' : 'Belum ada foto. Ilustrasi bawaan dipakai.') + '</div><input type="file" id="e-file" accept="image/*"><div style="display:flex;gap:8px"><button class="ib" data-act="m-rmimg" type="button">Hapus foto</button></div></div>' +
    '<label class="check" style="margin-bottom:12px"><input type="checkbox" id="e-out"' + (m.out ? ' checked' : '') + '><span>Stok habis, tampilkan sebagai "Habis"</span></label>' +
    '<div id="e-err" class="err" hidden></div><div style="display:flex;gap:8px"><button class="btn btn-red sm" data-act="m-save" id="btn-msave">Simpan menu</button><button class="btn btn-glass sm" data-act="m-cancel">Batal</button></div></div>';
}
function rowHTML(m) {
  return '<div class="ar"><div class="th">' + imgOf(m) + '</div><div style="min-width:0"><div class="nm">' + esc(m.name) + '</div><div class="pr">' + rp(m.price) + ' · ' + esc(m.cat || 'Tanpa kategori') + (m.badge ? ' · ' + esc(m.badge) : '') + '</div></div><div class="acts"><button class="ib' + (m.out ? ' on' : '') + '" data-act="m-out" data-id="' + esc(m.id) + '" aria-pressed="' + (m.out ? 'true' : 'false') + '">' + (m.out ? 'Habis' : 'Tersedia') + '</button><button class="ib" data-act="m-edit" data-id="' + esc(m.id) + '" aria-label="Ubah ' + esc(m.name) + '">' + ic('edit') + '</button><button class="ib danger" data-act="m-del" data-id="' + esc(m.id) + '" aria-label="Hapus ' + esc(m.name) + '">' + (armDel === m.id ? 'Yakin hapus?' : ic('trash')) + '</button></div></div>';
}
function renderMenu() {
  var m = $('#kmain'); if (!m) return;
  m.innerHTML = '<div class="admin" style="max-width:760px;width:100%;margin:0 auto"><div class="panel glass"><div class="rowb"><div class="h3">Daftar menu (' + st.menu.length + ')</div><button class="btn btn-red sm" data-act="m-new">' + ic('plus') + 'Tambah menu</button></div>' + (editing ? editorHTML() : '') + '<div class="alist">' + (st.menu.length ? st.menu.map(rowHTML).join('') : '<p class="note">Belum ada menu. Tekan Tambah menu.</p>') + '</div></div><p class="note">Perubahan langsung tampil ke pelanggan, tidak perlu menerbitkan apa pun.</p></div>';
}
function mErr(msg) { var e = $('#e-err'); if (e) { e.textContent = msg; e.hidden = !msg; } }
function saveMenu() {
  var name = $('#e-name').value.trim(), price = parseInt(($('#e-price').value || '').replace(/\D/g, ''), 10) || 0;
  if (!name) { mErr('Isi nama produk.'); return; }
  if (price < 100) { mErr('Isi harga dalam rupiah, misalnya 14000.'); return; }
  var body = { id: editing.id || undefined, name: name, price: price, cat: $('#e-cat').value, desc: $('#e-desc').value, badge: $('#e-badge').value, out: $('#e-out').checked };
  if (editing.img !== undefined) body.img = editing.img;
  var b = $('#btn-msave'); b.disabled = true; b.textContent = 'Menyimpan...';
  api('/api/kasir/menu', body).then(function () { editing = null; armDel = null; toast('Menu disimpan.'); poll(); setTimeout(function () { renderMenu(); }, 0); }, function (e) { b.disabled = false; b.textContent = 'Simpan menu'; mErr(e.message); });
}

/* ---------- QR meja ---------- */
function baseUrl() { return (base || location.origin).replace(/\/+$/, ''); }
function qrUrl(meja) { return baseUrl() + '/' + (meja ? '?meja=' + encodeURIComponent(meja) : ''); }
function cardCanvas(meja) {
  var qr = K.qrCanvas(qrUrl(meja), 400), W = 480, H = 600, c = document.createElement('canvas');
  c.width = W; c.height = H; var x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  x.drawImage(qr, 40, 40, 400, 400);
  x.textAlign = 'center'; x.fillStyle = '#D3261E'; x.font = '800 32px sans-serif'; x.fillText(st.shop ? st.shop.name : 'Kedai', W / 2, 492, W - 40);
  x.fillStyle = '#2B1612'; x.font = '700 26px sans-serif'; x.fillText(meja ? 'Meja ' + meja : 'Scan untuk pesan', W / 2, 534, W - 40);
  x.fillStyle = '#6A4D44'; x.font = '500 19px sans-serif'; x.fillText(meja ? 'Scan untuk lihat menu dan pesan' : 'Lihat menu dan pesan dari HP', W / 2, 568, W - 40);
  return c;
}
function renderQR() {
  var m = $('#kmain'); if (!m) return;
  var warn = /^https?:\/\/(localhost|127\.|\[::1\])/.test(baseUrl()) ? '<p class="note warn">Alamat ini hanya bisa dibuka dari laptop ini. Pakai alamat Wi-Fi atau tautan publik agar HP pelanggan bisa membukanya.</p>' : '';
  var lan = st.lan.map(function (u) { return '<button class="chip" data-act="setbase" data-v="' + esc(u) + '">' + esc(u) + '</button>'; }).join('');
  m.innerHTML = '<div class="admin" style="max-width:900px;width:100%;margin:0 auto">' + panel('Alamat untuk pelanggan',
    '<p class="note" style="margin-bottom:10px">QR di meja akan membuka alamat ini. Tempel tautan publik (misalnya dari Cloudflare Tunnel) atau pilih alamat Wi-Fi yang terdeteksi.</p>' +
    '<label class="fld"><span>Alamat kedai</span><input id="qr-base" value="' + esc(baseUrl()) + '" inputmode="url" placeholder="https://nama-kamu.trycloudflare.com"></label>' + warn +
    (lan ? '<div class="chips wrap-c" style="padding:0 0 8px">' + lan + '<button class="chip" data-act="setbase" data-v="' + esc(location.origin) + '">' + esc(location.origin) + ' (alamat sekarang)</button></div>' : '') +
    '<div class="two"><label class="fld"><span>Jumlah meja</span><input id="qr-n" value="' + tables + '" inputmode="numeric" maxlength="2"></label><div class="fld"><span>&nbsp;</span><button class="btn btn-red" data-act="qr-print">' + ic('print') + 'Cetak semua QR</button></div></div>') +
    '<div class="qgrid" id="qgrid"></div></div>';
  drawQRGrid();
}
function drawQRGrid() {
  var g = $('#qgrid'); if (!g) return; g.innerHTML = '';
  var n = Math.max(1, Math.min(60, tables || 1));
  var list = [''].concat(Array.apply(null, Array(n)).map(function (_, i) { return String(i + 1); }));
  list.forEach(function (meja) {
    var d = document.createElement('div'); d.className = 'qcard glass';
    var c = cardCanvas(meja); d.appendChild(c);
    var b = document.createElement('button'); b.className = 'btn btn-glass sm'; b.setAttribute('data-act', 'qr-dl'); b.setAttribute('data-v', meja); b.textContent = 'Unduh gambar';
    d.appendChild(b); g.appendChild(d);
  });
}
function printQR() {
  var n = Math.max(1, Math.min(60, tables || 1)), sheet = $('#print-sheet'); sheet.innerHTML = '';
  var list = [''].concat(Array.apply(null, Array(n)).map(function (_, i) { return String(i + 1); }));
  list.forEach(function (meja) { var f = document.createElement('figure'), im = document.createElement('img'); im.src = cardCanvas(meja).toDataURL('image/png'); im.alt = meja ? 'QR Meja ' + meja : 'QR umum'; f.appendChild(im); sheet.appendChild(f); });
  document.body.classList.add('printing');
  setTimeout(function () { try { window.print(); } catch (e) { toast('Cetak tidak tersedia di browser ini. Pakai Unduh gambar.'); } }, 150);
}
window.addEventListener('afterprint', function () { document.body.classList.remove('printing'); var s = $('#print-sheet'); if (s) s.innerHTML = ''; });

/* ---------- pengaturan ---------- */
function toggle(id, title, sub, on) { return '<label class="toggle"><span><b>' + title + '</b><small>' + sub + '</small></span><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '></label>'; }
function renderSet() {
  var m = $('#kmain'); if (!m || !st.shop) return;
  if (!setForm) setForm = { name: st.shop.name, tagline: st.shop.tagline, promo: st.shop.promo, discount: st.shop.discount, fee: st.shop.fee, eta: st.shop.eta, cash: st.shop.cash, qris: st.shop.qrisOn, qrisName: st.shop.qrisName };
  var f = setForm, qimg = setPend.qrisImg !== undefined ? setPend.qrisImg : st.shop.qrisImg;
  m.innerHTML = '<div class="admin" style="max-width:760px;width:100%;margin:0 auto">' +
    panel('Profil kedai', fld('s-name', 'Nama kedai', f.name, 'maxlength="40"') + fld('s-tag', 'Kalimat sambutan', f.tagline, 'maxlength="120"') + fld('s-promo', 'Promo mahasiswa (teks di halaman depan)', f.promo, 'maxlength="120"') +
      '<div class="two">' + fld('s-disc', 'Diskon KTM (%)', f.discount, 'inputmode="numeric"') + fld('s-fee', 'Biaya layanan (Rp)', f.fee, 'inputmode="numeric"') + '</div>' + fld('s-eta', 'Perkiraan masak (menit)', f.eta, 'inputmode="numeric"')) +
    panel('Pembayaran', toggle('s-cash', 'Terima tunai', 'Pelanggan membayar di kasir', f.cash) + toggle('s-qris', 'Terima QRIS GoPay', 'Tampil saat checkout jika gambar QRIS sudah diunggah', f.qris) +
      '<div class="fld" style="margin-top:12px"><span>QRIS GoPay milikmu</span><div class="pv" id="q-pv" style="max-width:220px">' + (qimg ? '<img src="' + esc(qimg) + '" alt="QRIS" style="object-fit:contain;background:#fff">' : 'Belum ada QRIS') + '</div><input type="file" id="q-file" accept="image/*"><div style="display:flex;gap:8px"><button class="ib" data-act="q-rm" type="button">Hapus QRIS</button></div></div>' +
      fld('s-qname', 'Nama akun di QRIS (opsional)', f.qrisName, 'maxlength="40" placeholder="Contoh: Cabe Rawit Kampus"') + '<p class="note">Pakai gambar QRIS asli dari aplikasi GoPay Merchant atau GoBiz. Kasir tetap harus memeriksa notifikasi pembayaran sebelum menekan "Pembayaran diterima".</p>') +
    panel('Keamanan', '<label class="fld"><span>PIN kasir baru (6-12 angka)</span><input id="s-pin" type="password" inputmode="numeric" maxlength="12" minlength="6" autocomplete="new-password" placeholder="Kosongkan jika tidak diganti"></label>' +
      '<label class="fld"><span>Ulangi PIN baru</span><input id="s-pin2" type="password" inputmode="numeric" maxlength="12" minlength="6" autocomplete="new-password" placeholder="Ulangi PIN baru"></label>' +
      '<p class="note">Setelah PIN diganti, semua perangkat lain yang masih login akan dikeluarkan.</p>' +
      '<button class="btn btn-glass block" data-act="s-logout-all" type="button">Keluar dari semua perangkat</button>') +
    '<div id="s-err" class="err" hidden></div><button class="btn btn-red block" data-act="s-save" id="btn-ssave">Simpan pengaturan</button></div>';
}
function sErr(msg) { var e = $('#s-err'); if (e) { e.textContent = msg; e.hidden = !msg; } }
function digits(v) { return String(v == null ? '' : v).replace(/\D/g, ''); }
function saveSet() {
  if (setBusy) return;
  var pin = ($('#s-pin') || {}).value || '';
  var pin2 = ($('#s-pin2') || {}).value || '';
  if (pin && !/^\d{6,12}$/.test(pin)) { sErr('PIN baru harus 6 sampai 12 angka.'); return; }
  if (pin && pin !== pin2) { sErr('Ulangi PIN dengan angka yang sama.'); return; }
  setBusy = true;
  var b = $('#btn-ssave'); b.disabled = true; b.textContent = 'Menyimpan...';
  var body = { name: setForm.name, tagline: setForm.tagline, promo: setForm.promo, discount: digits(setForm.discount), fee: digits(setForm.fee), eta: digits(setForm.eta), cash: setForm.cash, qris: setForm.qris, qrisName: setForm.qrisName };
  if (setPend.qrisImg !== undefined) body.qrisImg = setPend.qrisImg;
  if (pin) body.newPin = pin;
  api('/api/kasir/shop', body).then(function () {
    setBusy = false; setDirty = false; setPend = {}; setForm = null;
    toast(pin ? 'Pengaturan dan PIN disimpan. Perangkat lain dikeluarkan.' : 'Pengaturan disimpan.');
    poll();
  }, function (e) { setBusy = false; b.disabled = false; b.textContent = 'Simpan pengaturan'; sErr(e.message); });
}

/* ---------- aksi ---------- */
var ACT = {
  tab: function (el, id, v) { tab = v; focus = null; editing = null; armDel = null; renderNav(); if (v === 'orders') renderOrders(); else if (v === 'menu') renderMenu(); else if (v === 'qr') renderQR(); else { setForm = null; setPend = {}; setDirty = false; renderSet(); } window.scrollTo(0, 0); },
  ofilter: function (el, id, v) { ofilter = v; renderOrders(); },
  status: function (el, id, v) { setStatus(id, parseInt(v, 10), el); },
  cancel: function (el, id) { if (armCancel !== id) { armCancel = id; renderOrders(); return; } setStatus(id, 9, el); },
  unfocus: function () { focus = null; renderOrders(); },
  unlock: function () { unlockAudio(); if (audioOk()) { beep(); toast('Bunyi aktif.'); } },
  sound: function () { sound = !sound; ls.set('ks.sound', sound); unlockAudio(); if (sound && audioOk()) beep(); renderHead(); audioHint(); toast(sound ? 'Bunyi notifikasi menyala.' : 'Bunyi notifikasi dimatikan.'); },
  logout: function () { api('/api/kasir/logout', {}).then(function () { loginView(); }, function () { loginView(); }); },
  reload: function () { location.reload(); },
  scan: openScan, scanclose: closeScan,
  'm-new': function () { editing = { id: null, data: { name: '', price: 0, cat: '', desc: '', badge: '', out: false, img: '' } }; renderMenu(); var n = $('#e-name'); if (n) n.focus(); },
  'm-edit': function (el, id) { var m = st.menu.filter(function (x) { return x.id === id; })[0]; if (!m) return; editing = { id: id, data: K.clone(m) }; renderMenu(); var n = $('#e-name'); if (n) n.scrollIntoView({ block: 'center' }); },
  'm-cancel': function () { editing = null; renderMenu(); },
  'm-save': saveMenu,
  'm-rmimg': function () { if (!editing) return; editing.img = ''; $('#e-pv').textContent = 'Belum ada foto. Ilustrasi bawaan dipakai.'; },
  'm-out': function (el, id) { var m = st.menu.filter(function (x) { return x.id === id; })[0]; if (!m) return; api('/api/kasir/menu-out', { id: id, out: !m.out }).then(function () { m.out = !m.out; renderMenu(); poll(); }, function (e) { toast(e.message); }); },
  'm-del': function (el, id) { if (armDel !== id) { armDel = id; renderMenu(); return; } api('/api/kasir/menu-delete', { id: id }).then(function () { armDel = null; st.menu = st.menu.filter(function (x) { return x.id !== id; }); renderMenu(); poll(); toast('Menu dihapus.'); }, function (e) { armDel = null; toast(e.message); renderMenu(); }); },
  setbase: function (el, id, v) { base = v; ls.set('ks.base', base); renderQR(); },
  'qr-dl': function (el, id, v) { var c = cardCanvas(v); c.toBlob(function (b) { if (!b) return; var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'qr-' + (v ? 'meja-' + v : 'kedai') + '.png'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000); }, 'image/png'); },
  'qr-print': printQR,
  'q-rm': function () { setPend.qrisImg = ''; setDirty = true; var p = $('#q-pv'); if (p) p.textContent = 'Belum ada QRIS'; },
  's-logout-all': function () {
    if (!window.confirm('Keluar dari semua perangkat? Semua session kasir akan dicabut.')) return;
    api('/api/kasir/logout-all', {}).then(function () { loginView('Semua perangkat telah dikeluarkan. Masuk lagi dengan PIN.'); }, function (e) { toast(e.message); });
  },
  's-save': saveSet
};
document.addEventListener('click', function (e) {
  var el = e.target.closest && e.target.closest('[data-act]'); if (!el) return;
  var f = ACT[el.getAttribute('data-act')]; if (f) f(el, el.getAttribute('data-id'), el.getAttribute('data-v'), e);
});
document.addEventListener('submit', function (e) {
  if (e.target && e.target.id === 'scanform') { e.preventDefault(); var c = parseCode($('#scancode').value.toUpperCase()); if (!c) { toast('Format kode: dua atau tiga huruf, strip, empat angka. Contoh CR-4821.'); return; } openByCode(c); }
});
document.addEventListener('input', function (e) {
  var t = e.target, id = t.id; if (!id) return;
  if (id === 'qr-base') { base = t.value.trim(); ls.set('ks.base', base); drawQRGrid(); return; }
  if (id === 'qr-n') { tables = parseInt(t.value.replace(/\D/g, ''), 10) || 1; ls.set('ks.tables', tables); drawQRGrid(); return; }
  if (!setForm || id.indexOf('s-') !== 0 || id === 's-pin' || id === 's-pin2') { if (id === 's-pin' || id === 's-pin2') setDirty = true; return; }
  var map = { 's-name': 'name', 's-tag': 'tagline', 's-promo': 'promo', 's-disc': 'discount', 's-fee': 'fee', 's-eta': 'eta', 's-qname': 'qrisName' };
  if (map[id]) { setForm[map[id]] = t.value; setDirty = true; }
});
document.addEventListener('change', function (e) {
  var t = e.target, id = t.id; if (!id) return;
  if (id === 's-cash' || id === 's-qris') { setForm[id === 's-cash' ? 'cash' : 'qris'] = t.checked; setDirty = true; return; }
  if (id === 'e-file' && t.files && t.files[0] && editing) {
    K.fileToData(t.files[0], 720, 0.82, 'image/jpeg').then(function (u) { editing.img = u; $('#e-pv').innerHTML = '<img src="' + esc(u) + '" alt="Pratinjau foto">'; }, function () { mErr('Foto tidak bisa dibaca. Coba file JPG atau PNG lain.'); });
    return;
  }
  if (id === 'q-file' && t.files && t.files[0]) {
    K.fileToData(t.files[0], 900, 0.92, 'image/png').then(function (u) { return u.length > 2.6e6 ? K.fileToData(t.files[0], 900, 0.9, 'image/jpeg') : u; }).then(function (u) { setPend.qrisImg = u; setDirty = true; $('#q-pv').innerHTML = '<img src="' + esc(u) + '" alt="QRIS" style="object-fit:contain;background:#fff">'; }, function () { toast('Gambar QRIS tidak bisa dibaca.'); });
  }
});

/* ---------- mulai ---------- */
api('/api/kasir/state?v=0').then(function (r) { running = true; mountShell(); applyState(r, true); wake(); schedule(); }, function (e) {
  if (e.status === 401) loginView(); else { $('#app').innerHTML = '<div class="login"><div class="panel glass"><b>' + esc(e.message) + '</b><button class="btn btn-red" data-act="reload">Coba lagi</button></div></div>'; }
});
})();
