'use strict';
/*
 * Salin data lokal (data/db.json + data/uploads) ke Supabase.
 *
 * Pemakaian:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run migrate:supabase
 *   npm run migrate:supabase -- --dry-run
 *
 * Jalankan setelah supabase/schema.sql dieksekusi. Skrip ini hanya membaca
 * data lokal; data/db.json tidak diubah. Kunci API tidak pernah dicetak.
 */
const fs = require('fs');
const path = require('path');
const store = require('../lib/store');

const DRY = process.argv.indexOf('--dry-run') >= 0;
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

async function main() {
  if (!store.USE_SUPABASE) {
    console.error('SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY belum diatur. Tidak ada yang diubah.');
    process.exit(1);
  }
  if (!fs.existsSync(store.DBF)) {
    console.error('data/db.json tidak ditemukan.');
    process.exit(1);
  }

  const db = JSON.parse(fs.readFileSync(store.DBF, 'utf8'));
  const jobs = [];
  (db.menu || []).forEach(m => { if (m.img && !/^https?:\/\//i.test(m.img)) jobs.push({ owner: m, key: 'img', file: m.img }); });
  if (db.shop && db.shop.qrisImg && !/^https?:\/\//i.test(db.shop.qrisImg)) jobs.push({ owner: db.shop, key: 'qrisImg', file: db.shop.qrisImg });

  let uploaded = 0, skipped = 0;
  for (const job of jobs) {
    const full = path.join(store.UP, job.file);
    if (!fs.existsSync(full)) {
      console.warn('Lewati (berkas tidak ada): ' + job.file);
      skipped++;
      continue;
    }
    const ext = path.extname(job.file).toLowerCase();
    const mime = MIME[ext];
    if (!mime) {
      console.warn('Lewati (bukan gambar): ' + job.file);
      skipped++;
      continue;
    }
    if (DRY) {
      console.log('Akan diunggah: ' + job.file);
      uploaded++;
      continue;
    }
    const name = await store.saveImageBuffer(fs.readFileSync(full), ext.slice(1).replace('jpeg', 'jpg'), mime);
    job.owner[job.key] = name;
    console.log('Diunggah: ' + job.file + ' -> ' + name);
    uploaded++;
  }

  if (DRY) {
    console.log('\nDry run: ' + uploaded + ' gambar akan diunggah, ' + skipped + ' dilewati. Tidak ada perubahan.');
    return;
  }
  await store.save(db);
  console.log('\nSelesai: ' + uploaded + ' gambar diunggah, ' + skipped + ' dilewati.');
  console.log('State kedai disimpan ke Supabase (tabel ' + store.TABLE + ').');
  console.log('Data lokal tidak diubah.');
}

main().catch(err => {
  console.error('Migrasi gagal: ' + (err && err.message ? err.message : err));
  process.exit(1);
});
