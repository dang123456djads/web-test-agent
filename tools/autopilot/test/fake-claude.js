#!/usr/bin/env node
'use strict';
// FAKE claude for the autopilot tests: never calls a model. Behaviour from ./fake-mode.json in the cwd:
//   report | no-report | sleep | exit3                      (no git activity)
//   commit-ok        commit a new docs/note.md on the current branch, then report
//   touch-protected  commit a change under web-test-agent/reports/, then report
//   switch-main      switch to main and commit there, then report
//   leave-dirty      leave an uncommitted new file, then report
// Every spawn appends its arguments to ./fake-spawned.log.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const args = process.argv.slice(2);
fs.appendFileSync('fake-spawned.log', JSON.stringify(args) + '\n');
const mode = (() => {
  try {
    return JSON.parse(fs.readFileSync('fake-mode.json', 'utf-8')).mode;
  } catch {
    return 'report';
  }
})();
const g = (...a) => spawnSync('git', a, { encoding: 'utf-8' });
const write = (rel, text) => {
  fs.mkdirSync(path.dirname(rel), { recursive: true });
  fs.writeFileSync(rel, text);
};
const instruction = args[args.indexOf('-p') + 1] ?? '';
const file = (/to-claude-code\/(\d{3}-[A-Za-z0-9._-]+\.md)/.exec(instruction) ?? [])[1];
if (mode === 'sleep') setInterval(() => {}, 1000);
else if (mode === 'exit3') process.exit(3);
else {
  if (mode === 'commit-ok') {
    write('docs/note.md', `note ${Date.now()}\n`);
    g('add', 'docs/note.md');
    g('commit', '-q', '-m', 'fake: note');
  } else if (mode === 'touch-protected') {
    write('web-test-agent/reports/x.json', '{}\n');
    g('add', '-A');
    g('commit', '-q', '-m', 'fake: protected');
  } else if (mode === 'switch-main') {
    g('switch', 'main');
    write('docs/on-main.md', 'x\n');
    g('add', 'docs/on-main.md');
    g('commit', '-q', '-m', 'fake: on main');
  } else if (mode === 'leave-dirty') {
    write('docs/left.md', 'uncommitted\n');
  }
  if (mode !== 'no-report' && file) write(path.join('ai-mailbox', 'from-claude-code', file), `Re: ${file.slice(0, 3)}\nfake run done\n`);
  console.log(JSON.stringify({ result: 'ok' }));
}
