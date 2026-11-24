#!/usr/bin/env node
'use strict';
// tools/autopilot/ack.js – the user acknowledges the unattended runs: resets the consecutive-run counter
// in ai-mailbox/STATUS.json and prints the state (runs in the last 24 h, last run).
const { createDriver } = require('./lib');

if (require.main === module) {
  const d = createDriver();
  const s = d.ack();
  const recent = (s.runs ?? []).filter((t) => Date.now() - Date.parse(t) < 24 * 3600_000).length;
  console.log(`consecutive: ${s.consecutive}, runs in the last 24 h: ${recent}/${d.config.maxPer24h}, last: ${s.last ? `${s.last.file} exit ${s.last.exitCode ?? '?'}${s.last.reported === false ? ' (no report)' : ''}` : 'none'}`);
}
