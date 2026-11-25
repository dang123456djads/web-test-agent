#!/usr/bin/env node
'use strict';
// Serves the vendored TodoMVC app (apps/todomvc/) on http://127.0.0.1:8282/ (fixed port, loopback only).
// Only the files present in apps/todomvc are served (no directory listing, no path traversal); query strings
// are ignored. Plain Node 18+, no dependencies. Used as the second local app for RQ1.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 8282;
const ROOT = path.join(__dirname, 'todomvc');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.md': 'text/markdown; charset=utf-8' };
const FILES = new Set(fs.readdirSync(ROOT).filter((f) => TYPES[path.extname(f)] && !f.startsWith('.')));

function createServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    const name = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      return res.end();
    }
    if (!FILES.has(name)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('not found');
    }
    fs.readFile(path.join(ROOT, name), (err, body) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('cannot read the file');
      }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(name)], 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : body);
    });
  });
}

if (require.main === module) {
  createServer().listen(PORT, '127.0.0.1', () => console.log(`TodoMVC running at http://127.0.0.1:${PORT}/  (Ctrl+C to stop)`));
}

module.exports = { createServer, PORT, FILES };
