# Kedai Menu QR

Menu yang dibuka lewat scan QR di meja, pesanan masuk otomatis ke layar kasir, dan pelanggan melihat status pesanannya sampai siap disajikan. Dibuat untuk kedai mahasiswa, tema cream dan merah.

Ada dua cara menjalankan:

- **Lokal di laptop kasir** — data di `data/db.json` dan foto di `data/uploads/`.
- **Online di Vercel** — data dan foto di Supabase (wajib, karena penyimpanan berkas Vercel tidak permanen).

## 1. Jalankan lokal

1. Pasang **Node.js 18 atau lebih baru** dari https://nodejs.org. Cukup sekali. Untuk mode Supabase, gunakan **Node.js 22 atau lebih baru** karena paket Supabase membutuhkannya.
2. Ekstrak folder ini, lalu:
   - **Windows:** klik dua kali `Mulai-Kedai.bat`
   - **Mac/Linux:** buka Terminal di folder ini, ketik `sh mulai.sh`
3. Jendela hitam yang terbuka harus tetap terbuka selama kedai buka. Menutupnya menghentikan pesanan.
4. Buka **http://localhost:3000/kasir** di laptop. Saat pertama kali, layar kasir meminta Anda **membuat PIN sendiri 6–12 angka**. Tidak ada PIN bawaan `1234`.

Mode lokal tidak memerlukan `npm install`. Jalankan `npm install` bila memakai Supabase, atau bila folder `node_modules` belum ada.

## 2. Isi kedai (di layar kasir)

Tidak ada halaman admin terpisah. Semua pengelolaan kedai ada di layar kasir `/kasir`, pada tab **Pesanan**, **Menu**, **QR meja**, dan **Pengaturan**.

- **Menu:** tambah menu dengan nama, harga, deskripsi, foto, dan label. Tombol "Habis" menyembunyikan menu dari pemesanan. Perubahan langsung tampil ke pelanggan.
- **Pengaturan:** nama kedai, diskon KTM, biaya layanan, perkiraan masak, dan **ganti PIN**.
- **QRIS GoPay:** di Pengaturan, unggah gambar QRIS asli milik Anda (dari GoPay Merchant atau GoBiz). Opsi QRIS baru muncul di checkout setelah gambarnya ada.

## 3. Buat HP pelanggan bisa membuka menu

Pelanggan harus bisa menjangkau server. Pilih salah satu:

**A. Wi-Fi yang sama (paling mudah untuk mencoba).** Saat server berjalan, jendela hitam menampilkan alamat seperti `http://192.168.1.20:3000`. HP yang tersambung ke Wi-Fi kedai bisa membukanya. Pelanggan yang memakai data seluler tidak bisa.

**B. Alamat publik lewat Cloudflare Tunnel (tanpa Vercel).**
1. Pasang `cloudflared` dari dokumentasi Cloudflare.
2. Dengan server sudah berjalan, buka jendela baru dan jalankan:
   `cloudflared tunnel --url http://localhost:3000`
3. Salin alamat `https://....trycloudflare.com` yang muncul.

**C. Vercel + Supabase (permanen, tanpa laptop menyala).** Lihat bagian 6.

**Penting soal alamat.** Alamat "quick tunnel" berubah setiap kali dijalankan, sehingga QR meja yang sudah dicetak jadi tidak berlaku. Untuk QR cetak permanen, pakai Vercel atau alamat tunnel tetap.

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
- Kamera di dalam halaman hanya bisa dipakai lewat alamat `https` (misalnya tunnel/Vercel) atau `localhost`.

## 6. Deploy ke Vercel + Supabase

Vercel menjalankan fungsi tanpa penyimpanan berkas permanen. Karena itu aplikasi ini memakai Supabase untuk **state** (tabel `kedai_state`) dan **foto** (bucket `kedai-uploads`). Kunci Supabase hanya dipakai di server; jangan pernah memasukkannya ke HTML/JavaScript browser.

### 6.1 Siapkan Supabase

1. Buat proyek di https://supabase.com.
2. Buka **SQL Editor**, tempel isi `supabase/schema.sql`, lalu jalankan. Skrip itu membuat tabel `kedai_state` dan bucket publik `kedai-uploads`.
3. Buka **Project Settings → API**. Catat:
   - `Project URL` → menjadi `SUPABASE_URL`
   - `service_role` key → menjadi `SUPABASE_SERVICE_ROLE_KEY`
4. Jangan memakai `anon` key untuk aplikasi ini. Tabel dilindungi RLS; hanya service role yang boleh membaca/menulis.

### 6.2 Siapkan environment

Untuk pengembangan lokal dengan Supabase, salin `.env.example` menjadi `.env` lalu isi nilainya. `server.js` memuat `.env` otomatis; saat `npm test`, berkas itu diabaikan. Di Vercel, isi environment lewat dashboard atau CLI (berkas `.env` tidak dibaca).

Buat `SESSION_SECRET` acak (jangan pakai contoh ini):

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Environment yang wajib di Vercel:

| Nama | Isi |
| --- | --- |
| `SUPABASE_URL` | Project URL Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key (rahasia) |
| `SESSION_SECRET` | hasil acak 32 byte, minimal 32 karakter |

Opsional:

| Nama | Isi |
| --- | --- |
| `SUPABASE_TABLE` | default `kedai_state` |
| `SUPABASE_BUCKET` | default `kedai-uploads` |
| `KASIR_PIN` | hanya dipakai bila belum ada PIN; PIN tetap disimpan sebagai hash |
| `RESET_PIN` | **hanya untuk lokal**; di Vercel diabaikan |

Contoh menambahkan lewat CLI (nilai tidak ditampilkan di layar):

```sh
vercel env add SUPABASE_URL production
vercel env add SUPABASE_SERVICE_ROLE_KEY production
vercel env add SESSION_SECRET production
```

### 6.3 Pindahkan data lama (opsional)

Bila sudah punya data di `data/db.json` dan ingin mempertahankan menu, pesanan, serta PIN lama:

1. Pasang dependensi: `npm install`
2. Set environment Supabase di terminal lokal (PowerShell):

   ```powershell
   $env:SUPABASE_URL="https://PROJECT_REF.supabase.co"
   $env:SUPABASE_SERVICE_ROLE_KEY="ISI_SERVICE_ROLE_KEY"
   npm run migrate:supabase -- --dry-run
   npm run migrate:supabase
   ```

3. Skrip mengunggah foto ke bucket, lalu menyalin state ke tabel. `data/db.json` lokal tidak diubah. PIN lama tetap berlaku karena yang dipindahkan adalah hash-nya.

Bila memulai dari kosong, lewati langkah ini. Setelah deploy, buka `/kasir` dan buat PIN baru.

### 6.4 Deploy

Dari folder proyek:

```sh
npm install
npm run check
vercel --prod
```

Bila deploy lewat GitHub, pastikan semua berkas baru ikut di-commit: `api/`, `lib/`, `scripts/`, `supabase/`, `test/`, `vercel.json`, `.env.example`, dan `.gitignore`. Jangan commit `.env` berisi kunci asli.

Atau hubungkan repository GitHub ke Vercel. Konfigurasi sudah ada di `vercel.json`:

- `/api/*` → fungsi `api/index.js`
- `/kasir` → `public/kasir.html`
- folder `public/` menjadi berkas statis
- build menjalankan `npm run build` (pemeriksaan sintaks/berkas)

Setelah deploy, buka `https://domain-anda/kasir`:
- Bila memindahkan data lama, masuk dengan PIN lama.
- Bila mulai baru, buat PIN 6–12 angka.
- Di tab **QR meja**, ganti alamat dengan domain Vercel agar QR pelanggan mengarah ke alamat permanen.

### 6.5 Yang perlu diperhatikan di Vercel

- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, dan `SESSION_SECRET` wajib. Tanpa itu server menolak berjalan (bukan diam-diam memakai berkas lokal).
- `SESSION_SECRET` harus sama untuk semua instance. Jangan menggantinya sembarangan; semua session kasir akan keluar.
- Session kasir: cookie `HttpOnly`, `SameSite=Strict`, `Secure` saat HTTPS. Idle 2 jam, batas absolut 12 jam. Logout mencabut token; ganti PIN mengeluarkan semua perangkat.
- Foto baru diunggah ke Supabase Storage. Foto lama harus dipindahkan dengan `npm run migrate:supabase`.
- Jangan mengubah `data/db.json` di server Vercel; perubahan state dilakukan lewat aplikasi ke Supabase.

## 7. Keamanan dan perawatan

- **PIN tidak pernah disimpan sebagai teks biasa.** PIN di-hash dengan `scrypt` + salt. PIN baru wajib 6–12 angka dan tidak boleh berurutan/berulang/mudah ditebak.
- **Lupa PIN?** Hentikan server lokal, lalu jalankan sekali dengan PIN baru:
  - Windows (Command Prompt): `set RESET_PIN=246810&& node server.js`
  - Mac/Linux: `RESET_PIN=246810 node server.js`
  - Setelah berhasil masuk, hentikan dan jalankan lagi tanpa `RESET_PIN`.
- **Port 3000 dipakai program lain?** Jalankan `PORT=3001 node server.js` (Windows: `set PORT=3001&& node server.js`).
- **Cadangan lokal:** setiap server lokal dijalankan, `data/db.json` disalin ke `data/backups` sebelum diproses. Maksimal 60 cadangan terbaru disimpan. Untuk cadangan lengkap, salin seluruh folder `data` (termasuk `data/uploads`).
- **Pembayaran tidak terkonfirmasi otomatis.** Tombol "Saya sudah bayar" milik pelanggan hanya menandai. Kasir harus memeriksa notifikasi GoPay sebelum menekan "Pembayaran diterima".
- Pesanan selesai atau batal dihapus otomatis setelah 7 hari agar nomor telepon pelanggan tidak menumpuk. Pesanan lebih dari 14 hari juga dibersihkan.
- Pelanggan hanya bisa melihat pesanannya sendiri lewat kode + token rahasia di perangkatnya. Nomor telepon hanya terlihat oleh kasir.

## 8. Perintah pengembangan

```sh
npm run dev                 # server lokal
npm run build               # cek sintaks, JSON, dan berkas wajib
npm test                    # uji end-to-end dengan data sementara
npm run check               # build + test
npm run migrate:supabase    # salin data lokal ke Supabase
```

Pengujian memakai `DATA_DIR` sementara, sehingga `data/db.json` asli tidak tersentuh.
