#!/usr/bin/env node
'use strict';
// FAKE claude for the autopilot tests: never calls a model. Behaviour from ./fake-mode.json in the cwd:
//   { "mode": "report" | "no-report" | "sleep" | "exit3" }
// Every spawn appends its arguments to ./fake-spawned.log.
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
fs.appendFileSync('fake-spawned.log', JSON.stringify(args) + '\n');
const mode = (() => {
  try {
    return JSON.parse(fs.readFileSync('fake-mode.json', 'utf-8')).mode;
  } catch {
    return 'report';
  }
})();
const instruction = args[args.indexOf('-p') + 1] ?? '';
const file = (/to-claude-code\/(\d{3}-[A-Za-z0-9._-]+\.md)/.exec(instruction) ?? [])[1];
if (mode === 'sleep') setInterval(() => {}, 1000);
else if (mode === 'exit3') process.exit(3);
else {
  if (mode === 'report' && file) {
    fs.mkdirSync(path.join('ai-mailbox', 'from-claude-code'), { recursive: true });
    fs.writeFileSync(path.join('ai-mailbox', 'from-claude-code', file), `Re: ${file.slice(0, 3)}\nfake run done\n`);
  }
  console.log(JSON.stringify({ result: 'ok' }));
}
