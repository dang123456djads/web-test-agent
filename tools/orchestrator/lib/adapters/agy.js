'use strict';
// Antigravity CLI adapter (agy). Every flag used here was read from the
// installed CLI's own help (agy 1.5.1, C:\Users\<you>\.gemini\bin\agy.exe):
//   --print <prompt>        run one prompt non-interactively and print the response
//   --output-format json    machine-readable final response (kept in the log, never trusted)
//   --print-timeout <dur>   CLI-side time limit (Go duration, e.g. "600s")
//   --mode <m>              accept-edits | auto | plan  (default here: accept-edits)
//   --sandbox               terminal restrictions enabled (default here: ON)
//   --model <id>            ONLY when the task file sets `model:` (ids from `agy models`);
//                           without it no model flag is passed and agy uses its default
//   --dangerously-skip-permissions   only when explicitly asked (default: OFF)
// The agent works in the worktree (cwd), with the scrubbed environment; the
// orchestrator's own timeout kills it a little after the CLI's timeout.
// After the run, the model the JSON output says answered (if it says so) is
// reported next to the requested one, so a mismatch is visible in verdict.json.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { launch } = require('../proc');

const AGY_MODES = ['accept-edits', 'auto', 'plan'];
/** Keys under which a CLI's JSON output may name the model that answered */
const MODEL_KEYS = /^(model|modelId|model_id|modelName|model_name|servedModel|served_model|modelVersion|model_version)$/;

/** agy on PATH, else the default install location of the Antigravity CLI */
function findAgy(env = process.env) {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];
  for (const dir of String(env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean)) {
    for (const e of exts) {
      const p = path.join(dir, `agy${e}`);
      if (fs.existsSync(p)) return p;
    }
  }
  const home = env.USERPROFILE ?? env.HOME ?? os.homedir();
  const def = path.join(home, '.gemini', 'bin', process.platform === 'win32' ? 'agy.exe' : 'agy');
  return fs.existsSync(def) ? def : null;
}

function agyArgs(ctx, { mode = 'accept-edits', model = null, sandbox = true, skipPermissions = false } = {}) {
  if (!AGY_MODES.includes(mode)) throw new Error(`agy --mode must be one of ${AGY_MODES.join(', ')}`);
  const seconds = Math.max(1, Math.floor(ctx.timeoutMs / 1000));
  const args = ['--print', ctx.prompt, '--output-format', 'json', '--print-timeout', `${seconds}s`, '--mode', mode];
  if (sandbox) args.push('--sandbox');
  if (model) args.push('--model', model);
  if (skipPermissions) args.push('--dangerously-skip-permissions');
  return args;
}

/** Every JSON value found in a text: the whole text, each line, and each {...} block between braces at line starts */
function jsonValues(text) {
  const out = [];
  const tryParse = (s) => {
    try {
      out.push(JSON.parse(s));
    } catch {
      /* not JSON */
    }
  };
  tryParse(text.trim());
  for (const line of text.split(/\r?\n/)) if (/^\s*[{[]/.test(line)) tryParse(line.trim());
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) tryParse(text.slice(start, end + 1));
  return out;
}

/** The model the agy output names (the last one found), or null when it does not say */
function reportedModel(output) {
  let found = null;
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if (MODEL_KEYS.test(k) && typeof x === 'string' && x.trim()) found = x.trim();
        else walk(x);
      }
    }
  };
  for (const v of jsonValues(output)) walk(v);
  return found;
}

function createAgyAdapter({ agyPath, mode, sandbox = true, skipPermissions = false, launcher = launch, graceMs = 30_000 } = {}) {
  const bin = agyPath ?? findAgy();
  if (!bin) throw new Error('agy not found on PATH nor at %USERPROFILE%\\.gemini\\bin\\agy.exe (pass --agy-path)');
  return {
    name: 'agy',
    headless: true,
    selectsModel: true,
    async run(ctx) {
      const model = ctx.task.model ?? null;
      const args = agyArgs(ctx, { mode, model, sandbox, skipPermissions });
      fs.appendFileSync(ctx.logFile, `[orchestrator] ${bin} ${args.map((a) => (a === ctx.prompt ? '<prompt>' : a)).join(' ')}\n`);
      const from = fs.statSync(ctx.logFile).size;
      const r = await launcher(bin, args, { cwd: ctx.worktree, env: ctx.env, stdin: '', timeoutMs: ctx.timeoutMs + graceMs, logFile: ctx.logFile });
      // what agy printed in this attempt (the log also holds orchestrator lines, which are not JSON)
      const output = fs.readFileSync(ctx.logFile, 'utf-8').slice(from).replace(/^\[orchestrator\].*$/gm, '');
      return {
        completion: r.timedOut ? 'timeout' : r.error ? 'error' : 'process-exit',
        exitCode: r.exitCode,
        timedOut: r.timedOut,
        durationMs: r.durationMs,
        agentReport: null, // the JSON response stays in the log; it is never read for the verdict
        modelRequested: model,
        modelReported: reportedModel(output),
        detail: `agy --print (mode ${mode ?? 'accept-edits'}, sandbox ${sandbox ? 'on' : 'off'}, model ${model ?? 'agy default'}${skipPermissions ? ', permissions skipped' : ''})${r.error ? `: ${r.error}` : ''}`,
      };
    },
  };
}

module.exports = { createAgyAdapter, agyArgs, findAgy, reportedModel, AGY_MODES };
