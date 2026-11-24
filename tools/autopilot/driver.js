#!/usr/bin/env node
'use strict';
// tools/autopilot/driver.js – run ai-mailbox prompts unattended, within the limits of ai-mailbox/PLAN.md.
//   node tools/autopilot/driver.js --once | --watch  [--approvals-dir <dir>] [--claude <exe>]
//        [--budget-usd 1.5] [--max-per-24h 3] [--cooling-min 5]   (limits can only be lowered)
// --watch polls every 60 s; an idle cycle spawns nothing. See tools/autopilot/lib.js for the rules.
const { createDriver, lowerOnly, DEFAULTS } = require('./lib');

function parseArgs(argv) {
  const a = { mode: null, approvalsDir: DEFAULTS.approvalsDir, claude: DEFAULTS.claude.command, budgetUsd: undefined, maxPer24h: undefined, coolingMs: undefined };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => {
      if (i + 1 >= argv.length) throw new Error(`missing value for ${k}`);
      return argv[++i];
    };
    if (k === '--once' || k === '--watch') a.mode = k.slice(2);
    else if (k === '--approvals-dir') a.approvalsDir = v();
    else if (k === '--claude') a.claude = v();
    else if (k === '--budget-usd') a.budgetUsd = Number(v());
    else if (k === '--max-per-24h') a.maxPer24h = Number(v());
    else if (k === '--cooling-min') a.coolingMs = Number(v()) * 60_000;
    else throw new Error(`unknown option ${k}`);
  }
  if (!a.mode) throw new Error('usage: driver.js --once | --watch');
  // the same lower-only rule as the driver itself, checked before anything runs
  lowerOnly('--budget-usd', a.budgetUsd, DEFAULTS.budgetUsd, 0.01);
  lowerOnly('--max-per-24h', a.maxPer24h, DEFAULTS.maxPer24h, 1);
  lowerOnly('--cooling-min', a.coolingMs, DEFAULTS.coolingMs, 0);
  return a;
}

if (require.main === module) {
  let a;
  try {
    a = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`driver: ${err.message}`);
    process.exit(2);
  }
  const d = createDriver({ approvalsDir: a.approvalsDir, claude: { command: a.claude, prefix: [] }, budgetUsd: a.budgetUsd, maxPer24h: a.maxPer24h, coolingMs: a.coolingMs });
  (a.mode === 'once' ? d.cycle() : d.watch()).then(
    (r) => {
      console.log(JSON.stringify(r));
      process.exit(0);
    },
    (err) => {
      console.error(`driver: ${err.message}`);
      process.exit(1);
    },
  );
}

module.exports = { parseArgs };
