'use strict';
/*
 * Fungsi serverless Vercel. Semua permintaan /api/* diarahkan ke sini
 * melalui vercel.json. File statis dilayani Vercel dari folder public/.
 */
const app = require('../lib/app');

module.exports = async function handler(req, res) {
  try {
    await app.handle(req, res);
  } catch (err) {
    app.logError(err, req, 'unhandled');
    app.logConfig();
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Terjadi masalah di server.' }));
    }
  }
};
