# Kedai Menu QR

Menu yang dibuka lewat scan QR di meja, pesanan masuk otomatis ke layar kasir, dan pelanggan melihat status pesanannya sampai siap disajikan. Dibuat untuk kedai mahasiswa, tema cream dan merah.

Tidak perlu `npm install`. Semua berjalan dari satu program kecil di laptop kasir.

## 1. Jalankan di laptop kasir

1. Pasang **Node.js** (pilih versi LTS) dari https://nodejs.org. Cukup sekali.
2. Ekstrak folder ini, lalu:
   - **Windows:** klik dua kali `Mulai-Kedai.bat`
   - **Mac/Linux:** buka Terminal di folder ini, ketik `sh mulai.sh`
3. Jendela hitam yang terbuka harus tetap terbuka selama kedai buka. Menutupnya menghentikan pesanan.
4. Buka **http://localhost:3000/kasir** di laptop. PIN awal **1234**. Segera ganti di Pengaturan.

## 2. Isi kedai (di layar kasir)

- **Menu:** tambah menu dengan nama, harga, deskripsi, foto, dan label. Tombol "Habis" menyembunyikan menu dari pemesanan. Perubahan langsung tampil ke pelanggan.
- **Pengaturan:** nama kedai, diskon KTM, biaya layanan, perkiraan masak.
- **QRIS GoPay:** di Pengaturan, unggah gambar QRIS asli milik Anda (dari GoPay Merchant atau GoBiz). Opsi QRIS baru muncul di checkout setelah gambarnya ada.

## 3. Buat HP pelanggan bisa membuka menu

Pelanggan harus bisa menjangkau laptop kasir. Pilih salah satu:

**A. Wi-Fi yang sama (paling mudah untuk mencoba).** Saat server berjalan, jendela hitam menampilkan alamat seperti `http://192.168.1.20:3000`. HP yang tersambung ke Wi-Fi kedai bisa membukanya. Pelanggan yang memakai data seluler tidak bisa.

**B. Alamat publik lewat Cloudflare Tunnel (pelanggan dari mana saja).**
1. Pasang `cloudflared` dari dokumentasi Cloudflare.
2. Dengan server sudah berjalan, buka jendela baru dan jalankan:
   `cloudflared tunnel --url http://localhost:3000`
3. Salin alamat `https://....trycloudflare.com` yang muncul.

**Penting soal alamat.** Alamat "quick tunnel" berubah setiap kali dijalankan, sehingga QR meja yang sudah dicetak jadi tidak berlaku. Untuk QR cetak permanen, pakai alamat yang tetap, misalnya tunnel dengan alamat tetap dari akun layanan tunnel, atau domain sendiri. Syarat dan paket layanan itu bisa berubah, jadi periksa dulu di situs penyedianya. Sampai alamat tetap siap, cetak QR setiap kali alamat berganti.

## 4. Cetak QR meja

Layar kasir, tab **QR meja**:
1. Tempel alamat dari langkah 3 (atau tekan salah satu alamat Wi-Fi yang terdeteksi).
2. Isi jumlah meja.
3. Tekan **Cetak semua QR**, atau **Unduh gambar** per meja.

Pelanggan yang scan QR meja langsung melihat menu dengan nomor meja terisi.

## 5. Kasir memakai HP

Buka alamat yang sama dengan `/kasir` di HP kasir, masuk dengan PIN.
- Pesanan baru muncul sendiri, berbunyi, dan HP bergetar. **Ketuk layar sekali** setelah membuka halaman agar browser mengizinkan bunyi.
- Layar HP dijaga tetap menyala selama halaman kasir terbuka (jika didukung browser).
- Tombol di tiap pesanan: **Terima tunai / Pembayaran diterima, Mulai masak, Siap disajikan, Selesai**. Pelanggan melihat tahapnya berubah otomatis.
- **Scan kode pesanan:** pelanggan memiliki QR di halaman pesanannya. Scan dengan kamera HP biasa dan pesanannya langsung terbuka di layar kasir. Tombol scan di pojok atas membuka kamera di dalam halaman jika browser mendukung, dan selalu tersedia kolom untuk mengetik kode (misalnya `CR-4821`).
- Kamera di dalam halaman hanya bisa dipakai lewat alamat `https` (misalnya tunnel) atau `localhost`. Scan dengan kamera HP biasa berfungsi di alamat apa pun.

## Hal yang perlu diketahui

- **Pembayaran tidak terkonfirmasi otomatis.** Tombol "Saya sudah bayar" milik pelanggan hanya menandai. Kasir harus memeriksa notifikasi GoPay sebelum menekan "Pembayaran diterima".
- **Data** tersimpan di `data/db.json` dan foto di `data/uploads/`. Salin folder `data` secara berkala sebagai cadangan. Pesanan selesai atau batal dihapus otomatis setelah 7 hari agar nomor telepon pelanggan tidak menumpuk.
- **Lupa PIN?** Hentikan server, lalu jalankan dengan PIN baru satu kali:
  Windows (Command Prompt): `set RESET_PIN=4321&& node server.js`
  Mac/Linux: `RESET_PIN=4321 node server.js`
- **Port 3000 dipakai program lain?** Jalankan dengan `PORT=3001 node server.js` (Windows: `set PORT=3001&& node server.js`).
- Pelanggan hanya bisa melihat pesanannya sendiri (lewat kode rahasia di perangkatnya). Nomor telepon hanya terlihat oleh kasir.
- Server dibuat untuk satu kedai dengan lalu lintas kecil sampai sedang. Jika ingin dipasang di hosting online, pastikan penyimpanannya permanen karena data berupa berkas.
