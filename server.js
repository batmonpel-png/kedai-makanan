#!/usr/bin/env node
'use strict';
/*
 * Titik masuk lokal. Untuk Vercel, lihat api/index.js.
 * Jalankan: node server.js  (lihat README.md)
 */
if (parseInt(process.versions.node, 10) < 18) {
  console.error('Butuh Node.js versi 18 atau lebih baru. Unduh di https://nodejs.org');
  process.exit(1);
}
/*
 * Muat .env hanya untuk server lokal. Di Vercel environment diisi lewat
 * dashboard/CLI, dan api/index.js tidak memakai berkas ini.
 * Saat test, .env diabaikan agar kredensial asli tidak pernah tersentuh.
 */
(function loadEnvFile() {
  if (process.env.NODE_ENV === 'test') return;
  const fs = require('fs');
  const path = require('path');
  let text;
  try { text = fs.readFileSync(path.join(__dirname, '.env'), 'utf8'); } catch (e) { return; }
  text.split(/\r?\n/).forEach(line => {
    const s = line.trim();
    if (!s || s.charAt(0) === '#') return;
    const i = s.indexOf('=');
    if (i < 1) return;
    const key = s.slice(0, i).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || process.env[key] !== undefined) return;
    let val = s.slice(i + 1).trim();
    if (val.length >= 2) {
      const q = val.charAt(0);
      if ((q === '"' || q === "'") && val.charAt(val.length - 1) === q) val = val.slice(1, -1);
    }
    process.env[key] = val;
  });
})();
const app = require('./lib/app');

if (require.main === module) {
  app.start().catch(err => {
    console.error(err && err.message ? err.message : err);
    process.exit(1);
  });
}

module.exports = app;
