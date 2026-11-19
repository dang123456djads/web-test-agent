#!/usr/bin/env node
'use strict';
// ============================================================
// Gemini readiness probe (DEV tool, not part of any experiment). Plain Node 18+, no dependencies.
//   node tools/research/probe-gemini.js [--model <id>] [--n 3] [--gap-seconds 10] [--timeout-seconds 60]
//                                       [--max-output-tokens 256] [--env-file D:\secrets\.env]
// Sends n trivial generateContent calls ("Reply with OK") and prints, per call: HTTP status, duration,
// finishReason and thoughts token count. Last line: READY if at least 2 of n calls returned HTTP 200
// in under 25 s, otherwise NOT READY (exit 1).
// The key comes from GEMINI_API_KEY or the env file; it is sent only in the x-goog-api-key header and
// is never printed or written anywhere.
// Default model: GEMINI_MODEL, else the generator's default (src/llm/gemini-client.ts: gemini-3.6-flash).
// ============================================================
const fs = require('fs');

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_MODEL = 'gemini-3.6-flash';
const READY_MS = 25_000;

function readKey(envFile = 'D:/secrets/.env') {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  if (!fs.existsSync(envFile)) return null;
  const m = fs.readFileSync(envFile, 'utf-8').match(/^\s*GEMINI_API_KEY\s*=\s*['"]?([^'"\r\n]+)/m);
  return m ? m[1].trim() : null;
}

/** never let the key reach the console, even inside an error message */
function scrub(text, key) {
  let s = String(text ?? '');
  if (key) s = s.split(key).join('<redacted>');
  return s.replace(/AQ\.[A-Za-z0-9_-]{10,}|AIza[A-Za-z0-9_-]{20,}/g, '<redacted>');
}

async function request(key, method, path, body, timeoutMs) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  const t0 = Date.now();
  try {
    const r = await fetch(BASE + path, { method, signal: ac.signal, headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return { status: r.status, ms: Date.now() - t0, json };
  } catch (e) {
    const timedOut = e.name === 'AbortError';
    return { status: timedOut ? 'timeout' : 'network', ms: Date.now() - t0, json: null, error: timedOut ? `no response within ${timeoutMs / 1000} s` : scrub(e.cause?.code ?? e.message, key) };
  } finally {
    clearTimeout(timer);
  }
}

async function listModels(key, timeoutMs = 60_000) {
  let models = [];
  let page = '';
  let status = null;
  do {
    const r = await request(key, 'GET', `/models?pageSize=1000${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`, null, timeoutMs);
    status = r.status;
    if (r.status !== 200 || !r.json) break;
    models = models.concat(r.json.models ?? []);
    page = r.json.nextPageToken ?? '';
  } while (page);
  return { status, models };
}

/** one trivial call; returns status, ms, finishReason, thoughts tokens and (for errors) the API message text */
async function probeOnce(key, model, { timeoutMs = 60_000, maxOutputTokens = 256 } = {}) {
  const r = await request(key, 'POST', `/models/${model}:generateContent`, { contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }], generationConfig: { maxOutputTokens } }, timeoutMs);
  return {
    model,
    status: r.status,
    ms: r.ms,
    finishReason: r.json?.candidates?.[0]?.finishReason ?? null,
    thoughtsTokens: r.json?.usageMetadata?.thoughtsTokenCount ?? null,
    message: r.status === 200 ? null : scrub(r.json?.error?.message ?? r.error ?? '', key),
  };
}

function parseArgs(argv) {
  const o = { model: process.env.GEMINI_MODEL || DEFAULT_MODEL, n: 3, gap: 10, timeout: 60, maxOut: 256, envFile: 'D:/secrets/.env' };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => argv[++i];
    if (k === '--model') o.model = v();
    else if (k === '--n') o.n = Number(v());
    else if (k === '--gap-seconds') o.gap = Number(v());
    else if (k === '--timeout-seconds') o.timeout = Number(v());
    else if (k === '--max-output-tokens') o.maxOut = Number(v());
    else if (k === '--env-file') o.envFile = v();
    else throw new Error(`unknown option ${k}`);
  }
  for (const [k, x] of [['--n', o.n], ['--gap-seconds', o.gap], ['--timeout-seconds', o.timeout], ['--max-output-tokens', o.maxOut]]) {
    if (!Number.isFinite(x) || x < 0 || (k !== '--gap-seconds' && x < 1)) throw new Error(`${k} must be a positive number`);
  }
  return o;
}

const fmt = (r) => `HTTP ${r.status}, ${(r.ms / 1000).toFixed(1)} s, finishReason ${r.finishReason ?? '-'}, thoughts tokens ${r.thoughtsTokens ?? '-'}${r.message ? `, message: ${r.message.slice(0, 200)}` : ''}`;

async function main(argv) {
  const o = parseArgs(argv);
  const key = readKey(o.envFile);
  if (!key) {
    console.log('NOT READY: no GEMINI_API_KEY (env var or env file)');
    return 1;
  }
  console.log(`probe: model ${o.model}, n ${o.n}, gap ${o.gap} s, timeout ${o.timeout} s, max output tokens ${o.maxOut}`);
  const results = [];
  for (let i = 1; i <= o.n; i++) {
    const r = await probeOnce(key, o.model, { timeoutMs: o.timeout * 1000, maxOutputTokens: o.maxOut });
    results.push(r);
    console.log(`call ${i}: ${fmt(r)}`);
    if (i < o.n) await new Promise((res) => setTimeout(res, o.gap * 1000));
  }
  const fast = results.filter((r) => r.status === 200 && r.ms < READY_MS).length;
  const ready = fast >= 2;
  console.log(`${ready ? 'READY' : 'NOT READY'}: ${fast}/${o.n} calls returned HTTP 200 in under ${READY_MS / 1000} s`);
  return ready ? 0 : 1;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`probe-gemini: ${scrub(e.message)}`);
      process.exit(2);
    },
  );
}

module.exports = { readKey, listModels, probeOnce, scrub, parseArgs, DEFAULT_MODEL, READY_MS };
