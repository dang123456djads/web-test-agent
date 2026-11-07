'use strict';
// Fake agent / acceptance command that never ends and leaves descendants:
// this process -> child -> grandchild, all idle. Every PID goes to <tmp>/orch-pids-<tag>.txt.
// Usage: node spawn-tree.js [tag] [role]   (tag defaults to ORCH_TASK_ID)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const tag = process.argv[2] || process.env.ORCH_TASK_ID || 'x';
const role = process.argv[3] || 'root';
const file = path.join(os.tmpdir(), `orch-pids-${tag}.txt`);
fs.appendFileSync(file, `${role} ${process.pid}\n`);
const next = { root: 'child', child: 'grandchild' }[role];
if (next) spawn(process.execPath, [__filename, tag, next], { stdio: 'ignore', windowsHide: true });
setInterval(() => {}, 1000);
