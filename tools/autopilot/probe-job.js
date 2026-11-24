#!/usr/bin/env node
'use strict';
// tools/autopilot/probe-job.js – zero-Claude READY detector for Gemini (backlog B3).
//   node tools/autopilot/probe-job.js
// Runs tools/research/probe-gemini.js with --n 2 and appends one line "<ISO time> READY|NOT READY" to
// ai-mailbox/status/probe-log.txt. Refuses a third probe within 24 h. The probe script reads the key itself and
// never prints it; this job only keeps its last READY / NOT READY line.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..');
const DAY = 24 * 3600_000;

function runProbeJob({ logFile = path.join(REPO, 'ai-mailbox', 'status', 'probe-log.txt'), probe = path.join(REPO, 'tools', 'research', 'probe-gemini.js'), now = () => Date.now(), maxPer24h = 2 } = {}) {
  const lines = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf-8').split(/\r?\n/).filter(Boolean) : [];
  const recent = lines.filter((l) => now() - Date.parse(l.split(' ')[0]) < DAY && /^\S+ (READY|NOT READY)$/.test(l));
  if (recent.length >= maxPer24h) return { refused: `${recent.length} probes in the last 24 h (max ${maxPer24h})` };
  const r = spawnSync(process.execPath, [probe, '--n', '2'], { cwd: REPO, encoding: 'utf-8', timeout: 5 * 60_000 });
  const ready = r.status === 0 && /^READY:/m.test(r.stdout ?? '');
  const line = `${new Date(now()).toISOString()} ${ready ? 'READY' : 'NOT READY'}`;
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  fs.appendFileSync(logFile, line + '\n');
  return { line };
}

if (require.main === module) {
  const r = runProbeJob();
  console.log(r.refused ? `probe-job refused: ${r.refused}` : r.line);
  process.exit(r.refused ? 3 : 0);
}

module.exports = { runProbeJob };
