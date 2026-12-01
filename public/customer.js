/* Halaman pelanggan: menu, keranjang, checkout, pelacak pesanan. */
(function () {
'use strict';
var K = window.K, $ = K.$, $$ = K.$$, esc = K.esc, rp = K.rp, ic = K.ic, ls = K.ls, hhmm = K.hhmm, toast = K.toast, api = K.api, imgOf = K.imgOf;

var S = { shop: null, menu: [] };
var menuSig = '';
var cart = ls.get('mk.cart', {}) || {};
var mine = ls.get('mk.orders', []) || []; // [{code, token, ts}]
var cache = {};                            // code -> data pesanan terbaru dari server
var form = Object.assign({ name: '', phone: '', table: '', mode: 'dine', method: 'cash', student: false, note: '' }, ls.get('mk.form', {}) || {});
var filt = { cat: '', q: '' };
var view = 'menu', curCode = null, menuY = 0, pollT = null, sending = false, armCancel = false, loadErr = '';

(function readTable() {
  var q = /[?&]meja=([A-Za-z0-9-]{1,8})/.exec(location.search) || /meja-([A-Za-z0-9]{1,8})/i.exec(location.hash || '');
  if (q) { form.table = q[1]; ls.set('mk.form', form); }
})();

/* ---------- kerangka ---------- */
function mount() {
  $('#app').innerHTML = '<div class="bg" aria-hidden="true"></div>' + K.SPRITE +
    '<header class="top glass"><button class="brand" data-act="home" aria-label="Ke menu utama"><span class="mark">' + ic('store') + '</span><span><b id="shop-name">Memuat...</b><small id="shop-sub"></small></span></button>' +
    '<div class="top-r"><button class="pill" data-act="orders">' + ic('receipt') + '<span>Pesanan</span><i class="cnt" id="orders-cnt" hidden></i></button></div></header>' +
    '<main class="wrap">' +
    '<section id="v-menu"><div class="hero glass"><h1>Mau makan apa hari ini?</h1><p id="hero-p"></p><span class="promo" id="hero-promo" hidden>' + ic('cap') + '<span></span></span>' +
    '<label class="search">' + ic('search') + '<input id="q" type="search" placeholder="Cari menu, misalnya geprek" autocomplete="off" aria-label="Cari menu"></label></div>' +
    '<div class="chips" id="chips" role="group" aria-label="Kategori menu"></div><div class="grid" id="grid"><p class="empty">Memuat menu...</p></div></section>' +
    '<section id="v-checkout" hidden></section><section id="v-order" hidden></section></main>' +
    '<div class="cartbar" id="cartbar" hidden></div><div class="toast" id="toast" role="status" aria-live="polite"></div>';
}
function renderShop() {
  if (!S.shop) return;
  document.title = S.shop.name;
  $('#shop-name').textContent = S.shop.name;
  $('#shop-sub').innerHTML = form.table ? ic('pin') + '<span>Meja ' + esc(form.table) + '</span>' : '<span>Pesan &amp; bayar dari ponsel</span>';
  $('#hero-p').textContent = S.shop.tagline || '';
  var pr = $('#hero-promo'); pr.hidden = !S.shop.promo; $('span', pr).textContent = S.shop.promo || '';
}
function cats() { var seen = []; S.menu.forEach(function (m) { if (m.cat && seen.indexOf(m.cat) < 0) seen.push(m.cat); }); return seen; }
function renderChips() {
  $('#chips').innerHTML = '<button class="chip' + (!filt.cat ? ' on' : '') + '" data-act="cat" data-v="">Semua</button>' +
    cats().map(function (c) { return '<button class="chip' + (filt.cat === c ? ' on' : '') + '" data-act="cat" data-v="' + esc(c) + '">' + esc(c) + '</button>'; }).join('');
}
function slot(m) {
  if (m.out) return '<small>Habis</small>';
  var q = cart[m.id] || 0;
  if (!q) return '<button class="add" data-act="inc" data-id="' + esc(m.id) + '" aria-label="Tambah ' + esc(m.name) + '">' + ic('plus') + '</button>';
  return '<span class="step-q"><button class="mn" data-act="dec" data-id="' + esc(m.id) + '" aria-label="Kurangi ' + esc(m.name) + '">' + ic('minus') + '</button><b>' + q + '</b><button data-act="inc" data-id="' + esc(m.id) + '" aria-label="Tambah ' + esc(m.name) + '">' + ic('plus') + '</button></span>';
}
function cardHTML(m) {
  return '<article class="card glass' + (m.out ? ' out' : '') + '"><div class="ph">' + imgOf(m) + (m.badge ? '<span class="badge">' + esc(m.badge) + '</span>' : '') + (m.out ? '<span class="soldout">Habis</span>' : '') + '</div><div class="cb"><h3>' + esc(m.name) + '</h3><p class="desc">' + esc(m.desc) + '</p><div class="buy"><strong class="price">' + rp(m.price) + '</strong><span data-slot="' + esc(m.id) + '">' + slot(m) + '</span></div></div></article>';
}
function renderGrid() {
  if (loadErr) { $('#grid').innerHTML = '<div class="empty">' + esc(loadErr) + '<br><br><button class="btn btn-red" data-act="reload">Coba lagi</button></div>'; return; }
  var q = filt.q.toLowerCase();
  var list = S.menu.filter(function (m) { return (!filt.cat || m.cat === filt.cat) && (!q || ((m.name || '') + ' ' + (m.desc || '')).toLowerCase().indexOf(q) > -1); });
  $('#grid').innerHTML = list.length ? list.map(cardHTML).join('') : '<p class="empty">' + (S.menu.length ? 'Menu tidak ditemukan. Coba kata lain.' : 'Menu belum diisi. Kedai sedang menyiapkannya.') + '</p>';
}

/* ---------- keranjang ---------- */
function byId(id) { for (var i = 0; i < S.menu.length; i++) if (S.menu[i].id === id) return S.menu[i]; return null; }
function pruneCart() {
  Object.keys(cart).forEach(function (k) { var m = byId(k); if (!m || m.out || !(cart[k] > 0)) delete cart[k]; });
  ls.set('mk.cart', cart);
}
function totals() {
  var sub = 0, cnt = 0, lines = [];
  S.menu.forEach(function (m) { var q = cart[m.id] || 0; if (q > 0 && !m.out) { lines.push({ m: m, q: q }); sub += m.price * q; cnt += q; } });
  var pct = S.shop ? S.shop.discount || 0 : 0, disc = (form.student && pct > 0) ? Math.round(sub * pct / 100) : 0, fee = sub > 0 && S.shop ? (S.shop.fee || 0) : 0;
  return { lines: lines, sub: sub, cnt: cnt, disc: disc, fee: fee, total: sub - disc + fee };
}
function setQty(id, d) {
  var m = byId(id); if (!m || m.out) return;
  var q = Math.max(0, Math.min(50, (cart[id] || 0) + d));
  if (q) cart[id] = q; else delete cart[id];
  ls.set('mk.cart', cart);
  $$('[data-slot="' + id + '"]').forEach(function (s) { s.innerHTML = slot(m); });
  if (view === 'menu') renderCartBar();
  if (view === 'checkout') { if (!totals().cnt) renderCheckout(); else { renderCoItems(); renderCoSum(); } }
}
function renderCartBar() {
  var t = totals(), b = $('#cartbar');
  if (!t.cnt || view !== 'menu') { b.hidden = true; return; }
  b.hidden = false;
  b.innerHTML = '<div class="glass-2"><div class="cbi"><span class="bagic">' + ic('bag') + '<i>' + t.cnt + '</i></span><span><small>Total sementara</small><b>' + rp(t.sub) + '</b></span></div><button class="btn btn-red" data-act="checkout">Checkout</button></div>';
}

/* ---------- checkout ---------- */
function backbar(title, act) { return '<div class="backbar"><button class="icon-btn" data-act="' + (act || 'home') + '" aria-label="Kembali">' + ic('back') + '</button><h2>' + esc(title) + '</h2></div>'; }
function panel(title, inner) { return '<div class="panel glass">' + (title ? '<div class="h3">' + esc(title) + '</div>' : '') + inner + '</div>'; }
function payOpts() {
  if (!S.shop) return ['cash'];
  var o = [];
  if (S.shop.cash) o.push('cash');
  if (S.shop.qris) o.push('qris');
  return o.length ? o : ['cash'];
}
function renderCheckout() {
  var v = $('#v-checkout'), t = totals();
  if (!S.shop) {
    v.innerHTML = backbar('Checkout') + '<div class="page"><div class="panel glass empty-st"><b>Menu belum termuat</b><span class="muted">Periksa koneksi lalu coba lagi.</span><button class="btn btn-red" data-act="reload">Coba lagi</button></div></div>';
    return;
  }
  if (!t.cnt) { v.innerHTML = backbar('Checkout') + '<div class="page"><div class="panel glass empty-st"><b>Keranjangmu masih kosong</b><span class="muted">Pilih menu dulu, lalu kembali ke sini untuk membayar.</span><button class="btn btn-red" data-act="home">Lihat menu</button></div></div>'; return; }
  var disc = S.shop.discount > 0 ? '<label class="check"><input type="checkbox" id="f-student"><span>Saya mahasiswa dan akan menunjukkan KTM ke kasir. Diskon ' + S.shop.discount + '%.</span></label>' : '';
  v.innerHTML = backbar('Checkout') + '<div class="page">' +
    panel('Pesananmu', '<div id="co-items"></div>') +
    panel('Data pemesan',
      '<label class="fld"><span>Nama</span><input id="f-name" autocomplete="name" maxlength="40" placeholder="Nama pemesan"></label><div class="err" id="e-name" hidden></div>' +
      '<label class="fld"><span>No. WhatsApp</span><input id="f-phone" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="081234567890"></label><div class="err" id="e-phone" hidden></div>' +
      '<div class="two"><label class="fld"><span>Nomor meja</span><input id="f-table" maxlength="8" placeholder="Contoh: 12"></label><div class="fld"><span>Tipe pesanan</span><div class="seg" id="seg"><button data-act="mode" data-v="dine">Makan di sini</button><button data-act="mode" data-v="take">Bawa pulang</button></div></div></div>' +
      '<label class="fld"><span>Catatan untuk dapur</span><input id="f-note" maxlength="140" placeholder="Contoh: sambalnya dipisah"></label>' + disc) +
    panel('Metode pembayaran', '<div id="co-pay"></div>') +
    panel('Ringkasan', '<div class="sum" id="co-sum"></div>') +
    '<div id="e-send" class="err" hidden></div></div><div class="cartbar"><div class="glass-2"><div class="cbi"><span><small>Total bayar</small><b id="co-total"></b></span></div><button class="btn btn-red" id="btn-send" data-act="placeorder">Buat pesanan</button></div></div>';
  $('#f-name').value = form.name; $('#f-phone').value = form.phone; $('#f-table').value = form.table; $('#f-note').value = form.note;
  var st = $('#f-student'); if (st) st.checked = !!form.student;
  setSeg(); renderCoItems(); renderPay(); renderCoSum();
}
function setSeg() { $$('#seg button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-v') === form.mode); }); }
function renderCoItems() {
  $('#co-items').innerHTML = totals().lines.map(function (l) { var m = l.m; return '<div class="li"><div class="th">' + imgOf(m) + '</div><div class="lm"><div class="nm">' + esc(m.name) + '</div><div class="pr">' + rp(m.price) + '</div></div><span data-slot="' + esc(m.id) + '">' + slot(m) + '</span></div>'; }).join('');
}
function renderPay() {
  var o = payOpts(); if (o.indexOf(form.method) < 0) form.method = o[0];
  $('#co-pay').innerHTML = o.map(function (k) {
    var on = form.method === k;
    return '<label class="pay' + (on ? ' on' : '') + '"><input type="radio" name="pay" value="' + k + '"' + (on ? ' checked' : '') + '><span class="pi">' + ic(k === 'cash' ? 'cash' : 'qr') + '</span><span class="pt"><b>' + (k === 'cash' ? 'Tunai' : 'QRIS GoPay') + '</b><small>' + (k === 'cash' ? 'Bayar di kasir, sebutkan kode pesanan' : 'Scan QRIS dan bayar sesuai total') + '</small></span><span class="rad">' + ic('check') + '</span></label>';
  }).join('');
}
function renderCoSum() {
  if (!S.shop) return;
  var t = totals(), r = '<div><span>Subtotal (' + t.cnt + ' item)</span><b>' + rp(t.sub) + '</b></div>';
  if (t.disc) r += '<div class="ok"><span>Diskon mahasiswa ' + S.shop.discount + '%</span><b>-' + rp(t.disc) + '</b></div>';
  if (t.fee) r += '<div><span>Biaya layanan</span><b>' + rp(t.fee) + '</b></div>';
  r += '<div class="tot"><span>Total bayar</span><b>' + rp(t.total) + '</b></div>';
  $('#co-sum').innerHTML = r; var tb = $('#co-total'); if (tb) tb.textContent = rp(t.total);
}
function showErr(id, msg) { var e = $('#' + id); if (!e) return; e.textContent = msg || ''; e.hidden = !msg; }
function placeOrder() {
  if (sending) return;
  var t = totals(); if (!t.cnt) return;
  var ph = form.phone.replace(/\D/g, ''), bad = false;
  showErr('e-name', form.name.trim() ? '' : 'Isi nama pemesan.');
  showErr('e-phone', (ph.length >= 9 && ph.length <= 15) ? '' : 'Isi nomor WhatsApp yang valid, contoh 081234567890.');
  showErr('e-send', '');
  if (!form.name.trim()) { $('#f-name').focus(); bad = true; } else if (!(ph.length >= 9 && ph.length <= 15)) { $('#f-phone').focus(); bad = true; }
  if (bad) return;
  sending = true; var b = $('#btn-send'); if (b) { b.disabled = true; b.textContent = 'Mengirim...'; }
  api('/api/orders', {
    name: form.name, phone: ph, table: form.table, mode: form.mode, method: form.method, student: !!form.student, note: form.note,
    items: t.lines.map(function (l) { return { id: l.m.id, q: l.q }; })
  }).then(function (r) {
    sending = false;
    mine.unshift({ code: r.code, token: r.token, ts: Date.now() }); mine = mine.slice(0, 20); ls.set('mk.orders', mine);
    cache[r.code] = r.order;
    cart = {}; ls.set('mk.cart', cart);
    curCode = r.code; armCancel = false; show('order');
  }, function (e) {
    sending = false; if (b) { b.disabled = false; b.textContent = 'Buat pesanan'; }
    showErr('e-send', e.message); toast(e.message);
    if (e.status === 400) loadMenu(true);
  });
}

/* ---------- pesanan & pelacak ---------- */
var ST = [null, { t: 'Pesanan dibuat', i: 'receipt' }, { t: 'Pembayaran diterima', i: 'cash' }, { t: 'Sedang dimasak', i: 'bowl' }, { t: 'Siap disajikan', i: 'bell' }];
function entry(code) { for (var i = 0; i < mine.length; i++) if (mine[i].code === code) return mine[i]; return null; }
function stageOf(o) { return o.s === 5 ? 4 : o.s; }
function readyText(o) { return o.mode === 'take' ? 'Ambil pesananmu di counter dengan menyebut kode ' + o.code + '.' : 'Pesananmu diantar ke ' + (o.table ? 'Meja ' + o.table : 'mejamu') + '.'; }
function trackHTML(o) {
  if (o.s === 9) return '<div class="stat glass cancel"><div><small>Status pesanan</small><h2>Pesanan dibatalkan</h2><p>Pesanan ini dibatalkan. Tanyakan ke kasir jika kamu merasa ini keliru.</p></div></div>';
  var s = stageOf(o), done = o.s === 5;
  var head = done ? 'Pesanan selesai' : ['', 'Menunggu pembayaran', 'Pembayaran diterima', 'Sedang dimasak', 'Pesanan siap disajikan'][s];
  var sub = done ? 'Terima kasih sudah pesan di ' + (S.shop ? S.shop.name : 'kedai') + '. Selamat makan!' : ['',
    o.method === 'qris' ? (o.paidClaim ? 'Kasir sedang memeriksa pembayaranmu.' : 'Selesaikan pembayaran QRIS di bawah.') : 'Bayar tunai di kasir dan tunjukkan kode pesananmu.',
    'Pembayaran sudah dikonfirmasi. Pesananmu masuk antrean dapur.',
    'Dapur sedang menyiapkan pesananmu. Perkiraan sekitar ' + (o.eta || 12) + ' menit.',
    readyText(o)][s];
  var pct = Math.round((s - 1) / 3 * 100);
  var steps = [1, 2, 3, 4].map(function (i) {
    var st = (i < s || s === 4) ? 'done' : (i === s ? 'act' : '');
    var d = i === 1 ? 'Kode ' + o.code + ' · ' + hhmm(o.ts) : i === 2 ? (o.method === 'qris' ? 'QRIS GoPay' : 'Tunai') : i === 3 ? (st === 'act' ? 'Dapur menyiapkan pesananmu' : '') : (st === 'done' ? readyText(o) : '');
    return '<li class="step ' + st + '"><span class="dot">' + ic(st === 'done' ? 'check' : ST[i].i) + '</span><div><b>' + ST[i].t + '</b>' + (d ? '<small>' + esc(d) + '</small>' : '') + '</div></li>';
  }).join('');
  return '<div class="stat glass' + (s === 4 ? ' ready' : '') + '"><span class="sic">' + ic(s === 4 ? 'bell' : ST[s].i) + '</span><div><small>Status pesanan</small><h2>' + head + '</h2><p>' + esc(sub) + '</p></div></div>' +
    '<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><i style="width:' + pct + '%"></i></div>' +
    '<div class="panel glass"><ol class="steps">' + steps + '</ol></div><small>Status diperbarui otomatis. Tidak perlu memuat ulang halaman.</small>';
}
function payHTML(o) {
  if (o.s === 9) return '';
  var how = o.method === 'qris' ? 'QRIS GoPay' : 'Tunai';
  if (o.s >= 2) return '<div class="panel glass"><div class="h3">Pembayaran</div><b>' + how + ' · ' + rp(o.total) + '</b><div class="note">Pembayaran sudah dikonfirmasi.</div></div>';
  if (o.method === 'qris') {
    if (o.paidClaim) return '<div class="panel glass"><div class="h3">Pembayaran</div><b>' + how + ' · ' + rp(o.total) + '</b><div class="note">Kamu menandai pembayaran pukul ' + hhmm(o.paidClaim) + '. Kasir akan memeriksanya.</div></div>';
    var q = S.shop.qrisImg ? '<img class="qr" src="' + esc(S.shop.qrisImg) + '" alt="QRIS pembayaran">' : '<p class="note warn">QRIS belum tersedia. Bayar tunai di kasir.</p>';
    return '<div class="panel glass"><div class="h3">Bayar dengan QRIS GoPay</div><div class="qrbox"><div class="amount">' + rp(o.total) + '</div>' + q + (S.shop.qrisName ? '<small>a.n. ' + esc(S.shop.qrisName) + '</small>' : '') + '</div>' +
      '<ol class="how"><li>Buka GoPay atau e-wallet lain yang mendukung QRIS.</li><li>Scan kode di atas, masukkan nominal sesuai total.</li><li>Sudah berhasil? Tekan tombol di bawah, lalu simpan bukti bayar.</li></ol>' +
      '<div style="display:grid;gap:8px;margin-top:14px"><button class="btn btn-red block" data-act="paid" data-id="' + esc(o.code) + '">' + ic('check') + 'Saya sudah bayar</button><button class="btn btn-glass block" data-act="copyamt" data-id="' + esc(o.code) + '">' + ic('copy') + 'Salin nominal</button></div></div>';
  }
  return '<div class="panel glass"><div class="h3">Bayar tunai di kasir</div><div class="qrbox"><div class="amount">' + rp(o.total) + '</div><small>Tunjukkan kode atau QR di bawah ke kasir</small></div></div>';
}
function codeHTML(o) {
  if (o.s === 9 || o.s === 5) return '';
  return '<div class="panel glass"><div class="h3">Kode pesanan</div><div class="qrbox"><div class="code">' + esc(o.code) + '</div><div id="oqr" style="width:min(220px,100%)"></div><small>Tunjukkan ke kasir saat membayar atau mengambil pesanan.</small></div></div>';
}
function itemsHTML(o) {
  var r = o.items.map(function (i) { return '<div><span>' + i.q + '× ' + esc(i.n) + '</span><b>' + rp(i.p * i.q) + '</b></div>'; }).join('');
  if (o.disc) r += '<div class="ok"><span>Diskon mahasiswa</span><b>-' + rp(o.disc) + '</b></div>';
  if (o.fee) r += '<div><span>Biaya layanan</span><b>' + rp(o.fee) + '</b></div>';
  r += '<div class="tot"><span>Total</span><b>' + rp(o.total) + '</b></div>';
  return '<div class="panel glass"><div class="h3">Rincian pesanan</div><div class="sum">' + r + '</div><div class="note" style="margin-top:10px">' + esc(o.name) + ' · ' + (o.mode === 'take' ? 'Bawa pulang' : 'Makan di sini') + (o.table ? ' · Meja ' + esc(o.table) : '') + '</div></div>';
}
function actionsHTML(o) {
  var c = '';
  if (o.s === 1) c += '<button class="btn btn-glass block" data-act="cancelorder" data-id="' + esc(o.code) + '">' + (armCancel ? 'Yakin batalkan pesanan?' : 'Batalkan pesanan') + '</button>';
  c += '<button class="btn btn-glass block" data-act="copycode" data-id="' + esc(o.code) + '">' + ic('copy') + 'Salin kode ' + esc(o.code) + '</button><button class="btn btn-glass block" data-act="home">Pesan lagi</button>';
  return '<div class="panel glass"><div style="display:grid;gap:8px">' + c + '</div></div>';
}
function drawQR(o) {
  var box = $('#oqr'); if (!box || !o || typeof window.QRMini !== 'function') return;
  box.innerHTML = '';
  try { var cv = K.qrCanvas(location.origin + '/kasir?order=' + encodeURIComponent(o.code), 440); cv.style.width = '100%'; cv.style.height = 'auto'; cv.setAttribute('aria-label', 'QR kode pesanan ' + o.code); box.appendChild(cv); } catch (e) { box.textContent = ''; }
}
function renderOrder() {
  var v = $('#v-order'), o = curCode ? cache[curCode] : null;
  if (!curCode) {
    v.innerHTML = backbar('Pesananku') + '<div class="page" id="olist"></div>';
    renderOrderList(); refreshMine(true); return;
  }
  if (!o) {
    var want = curCode;
    if (!entry(want)) {
      curCode = null; toast('Pesanan tidak ditemukan di perangkat ini.'); show('order'); return;
    }
    v.innerHTML = backbar('Pesanan ' + want, 'orders') + '<div class="page"><div class="panel glass empty-st" id="oload"><b>Memuat pesanan...</b></div></div>';
    fetchOne(want).then(function () { if (view === 'order' && curCode === want) renderOrder(); }, function (err) {
      if (view !== 'order' || curCode !== want) return;
      if (err.status === 404) { curCode = null; toast('Pesanan tidak ditemukan lagi.'); show('order'); return; }
      var b = $('#oload'); if (b) b.innerHTML = '<b>' + esc(err.message) + '</b><button class="btn btn-red" data-act="openorder" data-id="' + esc(want) + '">Coba lagi</button>';
    });
    return;
  }
  v.innerHTML = backbar('Pesanan ' + o.code, 'orders') + '<div class="page"><div id="trk" style="display:grid;gap:12px">' + trackHTML(o) + '</div><div id="payc">' + payHTML(o) + '</div><div id="codec">' + codeHTML(o) + '</div>' + itemsHTML(o) + '<div id="actc">' + actionsHTML(o) + '</div></div>';
  drawQR(o); lastSig = sig(o); startPoll();
}
function renderOrderList() {
  var box = $('#olist'); if (!box) return;
  if (!mine.length) { box.innerHTML = '<div class="panel glass empty-st"><b>Belum ada pesanan</b><span class="muted">Pesanan yang kamu buat di perangkat ini muncul di sini.</span><button class="btn btn-red" data-act="home">Lihat menu</button></div>'; return; }
  box.innerHTML = mine.map(function (e) {
    var o = cache[e.code];
    var label = !o ? 'Memuat' : o.s === 9 ? 'Dibatalkan' : o.s === 5 ? 'Selesai' : ST[stageOf(o)].t;
    var info = o ? (hhmm(o.ts) + ' · ' + o.items.reduce(function (a, i) { return a + i.q; }, 0) + ' item · ' + rp(o.total)) : hhmm(e.ts);
    return '<button class="oc glass" data-act="openorder" data-id="' + esc(e.code) + '"><span><b>' + esc(e.code) + '</b><br><small>' + info + '</small></span><span class="stc' + (o && (o.s === 4 || o.s === 5) ? ' ok' : '') + '">' + label + '</span></button>';
  }).join('');
}
function fetchOne(code) {
  var e = entry(code);
  if (!e) { var err = new Error('Pesanan tidak ditemukan.'); err.status = 404; return Promise.reject(err); }
  return api('/api/orders/' + encodeURIComponent(code) + '?t=' + encodeURIComponent(e.token)).then(function (r) { cache[code] = r.order; return r.order; }, function (err) {
    if (err.status === 404) { cache[code] = null; mine = mine.filter(function (x) { return x.code !== code; }); ls.set('mk.orders', mine); }
    throw err;
  });
}
function refreshMine(rerender) {
  var list = mine.slice(0, 6);
  return Promise.all(list.map(function (e) { return fetchOne(e.code).catch(function () { }); })).then(function () {
    badge(); if (rerender && view === 'order' && !curCode) renderOrderList();
  });
}
function sig(o) { return o.s + ':' + (o.paidClaim || 0); }
var lastSig = '';
function startPoll() {
  clearTimeout(pollT);
  if (view !== 'order' || !curCode) return;
  var cs = cache[curCode] ? cache[curCode].s : 1;
  var delay = document.hidden ? 10000 : (cs < 4 ? 3000 : (cs === 4 ? 5000 : 30000));
  pollT = setTimeout(function () {
    if (view !== 'order' || !curCode) return;
    var code = curCode, prev = cache[code];
    fetchOne(code).then(function (o) {
      if (view !== 'order' || curCode !== code) return;
      if (sig(o) !== lastSig) {
        lastSig = sig(o);
        $('#trk').innerHTML = trackHTML(o); $('#payc').innerHTML = payHTML(o); $('#codec').innerHTML = codeHTML(o); $('#actc').innerHTML = actionsHTML(o); drawQR(o);
        if (prev && o.s === 4 && prev.s !== 4) { toast('Pesananmu siap!'); try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) { /* abaikan */ } }
        badge();
      }
    }, function (err) { if (err.status === 404) { curCode = null; toast('Pesanan tidak ditemukan lagi.'); show('order'); } }).then(startPoll);
  }, delay);
}
function badge() {
  var n = mine.filter(function (e) { var o = cache[e.code]; return o && o.s >= 1 && o.s <= 4; }).length, c = $('#orders-cnt');
  if (c) { c.hidden = !n; c.textContent = n; }
}

/* ---------- navigasi ---------- */
function show(v) {
  if (view === 'menu') menuY = window.scrollY || 0;
  view = v; if (v !== 'order') { clearTimeout(pollT); }
  ['menu', 'checkout', 'order'].forEach(function (n) { $('#v-' + n).hidden = (n !== v); });
  try { sessionStorage.setItem('mk.cur', v === 'order' && curCode ? curCode : ''); } catch (e) { /* abaikan */ }
  if (v === 'checkout') renderCheckout();
  if (v === 'order') renderOrder();
  renderCartBar(); badge();
  try { window.scrollTo(0, v === 'menu' ? menuY : 0); } catch (e) { /* abaikan */ }
}
var ACT = {
  home: function () { curCode = null; show('menu'); },
  orders: function () { curCode = null; show('order'); },
  reload: function () { loadMenu(true); },
  cat: function (el, id, v) { filt.cat = v || ''; renderChips(); renderGrid(); },
  inc: function (el, id) { setQty(id, 1); }, dec: function (el, id) { setQty(id, -1); },
  checkout: function () { show('checkout'); },
  mode: function (el, id, v) { form.mode = v; ls.set('mk.form', form); setSeg(); },
  placeorder: placeOrder,
  openorder: function (el, id) { curCode = id; armCancel = false; show('order'); },
  paid: function (el, id) {
    var e = entry(id); if (!e) return;
    el.disabled = true;
    api('/api/orders/' + encodeURIComponent(id) + '/paid', { t: e.token }).then(function (r) {
      cache[id] = r.order; lastSig = sig(r.order); $('#trk').innerHTML = trackHTML(r.order); $('#payc').innerHTML = payHTML(r.order); toast('Pembayaran ditandai. Kasir akan memeriksanya.');
    }, function (err) { el.disabled = false; toast(err.message); });
  },
  cancelorder: function (el, id) {
    var e = entry(id); if (!e) return;
    if (!armCancel) { armCancel = true; el.textContent = 'Yakin batalkan pesanan?'; return; }
    api('/api/orders/' + encodeURIComponent(id) + '/cancel', { t: e.token }).then(function (r) { armCancel = false; cache[id] = r.order; renderOrder(); toast('Pesanan dibatalkan.'); }, function (err) { armCancel = false; toast(err.message); renderOrder(); });
  },
  copyamt: function (el, id) { var o = cache[id]; if (o) K.copy(String(o.total), 'Nominal disalin'); },
  copycode: function (el, id) { K.copy(id, 'Kode disalin'); }
};
document.addEventListener('click', function (e) {
  var el = e.target.closest && e.target.closest('[data-act]'); if (!el) return;
  var f = ACT[el.getAttribute('data-act')]; if (f) f(el, el.getAttribute('data-id'), el.getAttribute('data-v'), e);
});
document.addEventListener('input', function (e) {
  var t = e.target, id = t.id; if (!id) return;
  if (id === 'q') { filt.q = t.value; renderGrid(); return; }
  if (id === 'f-name') { form.name = t.value; ls.set('mk.form', form); showErr('e-name', ''); return; }
  if (id === 'f-phone') { form.phone = t.value; ls.set('mk.form', form); showErr('e-phone', ''); return; }
  if (id === 'f-table') { form.table = t.value.replace(/[^A-Za-z0-9-]/g, ''); ls.set('mk.form', form); renderShop(); return; }
  if (id === 'f-note') { form.note = t.value; ls.set('mk.form', form); }
});
document.addEventListener('change', function (e) {
  var t = e.target;
  if (t.name === 'pay') { form.method = t.value; ls.set('mk.form', form); renderPay(); return; }
  if (t.id === 'f-student') { form.student = t.checked; ls.set('mk.form', form); renderCoSum(); }
});
document.addEventListener('visibilitychange', function () {
  if (!document.hidden) { if (view === 'order' && curCode) startPoll(); if (view === 'menu') loadMenu(); }
});

/* ---------- memuat menu ---------- */
function loadMenu(force) {
  return api('/api/menu').then(function (r) {
    loadErr = '';
    var sg = JSON.stringify(r);
    var changed = sg !== menuSig;
    menuSig = sg; S.shop = r.shop; S.menu = r.menu;
    if (!changed && !force) return;
    pruneCart(); renderShop(); renderChips(); renderGrid(); renderCartBar();
    if (view === 'checkout') renderCheckout();
  }, function (e) {
    if (S.shop) return;
    loadErr = e.message; $('#shop-name').textContent = 'Menu kedai'; renderGrid();
  });
}

/* ---------- mulai ---------- */
mount();
loadMenu().then(function () { return refreshMine(false); }).then(function () {
  // Kembali ke halaman pesanan hanya jika pesanan itu masih berjalan dan pelanggan tidak sedang membuka QR meja baru.
  var c = null; try { c = sessionStorage.getItem('mk.cur'); } catch (e) { /* abaikan */ }
  var freshScan = /[?&]meja=/.test(location.search) || /meja-/i.test(location.hash || '');
  var o = c ? cache[c] : null;
  if (c && !freshScan && entry(c) && o && o.s >= 1 && o.s <= 4) { curCode = c; show('order'); }
});
setInterval(function () { if (!document.hidden && view === 'menu') loadMenu(); }, 45000);
})();
