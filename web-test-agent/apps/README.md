# Local apps under test
- `todomvc/`: TodoMVC vanilla JS (ES5), MIT, vendored unchanged from tastejs/todomvc; provenance and hashes in `todomvc/SOURCE.md`.
- Start: `start-todomvc.cmd` or `node apps/serve-todomvc.js` (from web-test-agent/) -> http://127.0.0.1:8282/ (loopback only).
- No external network: all scripts/styles are local; footer links are never loaded; analytics runs only on todomvc.com; `learn.json` is left out on purpose (its 404 stops the sidebar and its api.github.com call). Smoke: `node apps/smoke-todomvc.js`.
- Origin policy: http://127.0.0.1:* is already in docs/origin-allowlist.json; nothing there was changed. Specs for this app are not written yet.
