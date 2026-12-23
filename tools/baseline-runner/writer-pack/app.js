'use strict';
// Serves the app on 127.0.0.1 only. A query string is dropped, so the app always starts clean.
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const body = zlib.gunzipSync(Buffer.from(fs.readFileSync(path.join(__dirname, 'app.dat'), 'utf-8'), 'base64'));

function start(port) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.search) return res.writeHead(302, { Location: url.pathname }).end();
    if (url.pathname !== '/') return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(body);
  });
  return new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', () => resolve(server)));
}

module.exports = { start };
if (require.main === module) {
  start(8181).then(
    () => console.log('App: http://127.0.0.1:8181/  (Ctrl+C to stop)'),
    (err) => { console.error(`Cannot start the app: ${err.message}`); process.exit(1); },
  );
}
