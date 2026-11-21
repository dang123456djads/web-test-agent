#!/usr/bin/env node
'use strict';
// ============================================================
// tools/agy-bridge/mcp-server.js – MCP server (stdio, newline-delimited JSON-RPC 2.0), built-ins only.
//
// Tools (all return at once; none waits for a task – the supervisor polls get_report):
//   submit_task  { task: <task object> }   -> accepted id, or the refusal reasons
//   get_report   { id?: string }           -> that report, or the next unread one when id is omitted
//   list_tasks   {}                        -> session counters, STOP flag, inbox / running / reports
// It never runs a task: `node tools/agy-bridge/bridge.js serve` does that, one at a time.
// Mailbox: --mailbox <dir> or AGY_BRIDGE_MAILBOX, default tools/agy-bridge/mailbox.
// ============================================================

const path = require('path');
const readline = require('readline');
const { createBridge } = require('./lib/bridge');

const REPO = path.resolve(__dirname, '..', '..');
const argMailbox = (() => {
  const i = process.argv.indexOf('--mailbox');
  return i > 0 ? process.argv[i + 1] : null;
})();
const MAILBOX = path.resolve(argMailbox ?? process.env.AGY_BRIDGE_MAILBOX ?? path.join(__dirname, 'mailbox'));
const MAX_CALL_MS = 30_000;

const TOOLS = [
  {
    name: 'submit_task',
    description: 'Queue one class-G task (orchestrator task schema plus "bridge": {"class":"G", "teamTest"?, "fixRounds"?}). Returns at once; poll get_report.',
    inputSchema: { type: 'object', properties: { task: { type: 'object', description: 'the task JSON' } }, required: ['task'] },
  },
  {
    name: 'get_report',
    description: 'Return the report (JSON, <= 60 lines) of a task id, or the next unread report when id is omitted.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
  },
  {
    name: 'list_tasks',
    description: 'Session counters and limits, STOP flag, queued / running tasks and reports.',
    inputSchema: { type: 'object', properties: {} },
  },
];

function callTool(bridge, name, args = {}) {
  if (name === 'submit_task') {
    const r = bridge.submit(args.task);
    return { text: JSON.stringify(r, null, 1), isError: !r.accepted };
  }
  if (name === 'get_report') {
    const r = args.id ? bridge.report(String(args.id)) : bridge.next();
    return { text: r ?? (args.id ? `no report for ${args.id} yet` : 'no unread report'), isError: false };
  }
  if (name === 'list_tasks') return { text: JSON.stringify(bridge.status(), null, 1), isError: false };
  throw Object.assign(new Error(`unknown tool ${name}`), { code: -32602 });
}

function handle(bridge, msg) {
  const { id, method, params } = msg;
  if (method === 'initialize') {
    return { protocolVersion: params?.protocolVersion ?? '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'agy-bridge', version: '1.0.0' } };
  }
  if (method === 'ping') return {};
  if (method === 'tools/list') return { tools: TOOLS };
  if (method === 'tools/call') {
    const r = callTool(bridge, params?.name, params?.arguments);
    return { content: [{ type: 'text', text: r.text }], isError: r.isError };
  }
  if (id === undefined) return undefined; // notification (e.g. notifications/initialized)
  throw Object.assign(new Error(`method not found: ${method}`), { code: -32601 });
}

function start({ input = process.stdin, output = process.stdout, mailbox = MAILBOX } = {}) {
  const bridge = createBridge({ mailbox, repo: REPO });
  const send = (o) => output.write(JSON.stringify(o) + '\n');
  const rl = readline.createInterface({ input });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } });
    }
    const t0 = Date.now();
    try {
      const result = handle(bridge, msg);
      if (msg.id === undefined) return;
      if (Date.now() - t0 > MAX_CALL_MS) process.stderr.write(`agy-bridge: ${msg.method} took ${Date.now() - t0} ms\n`);
      send({ jsonrpc: '2.0', id: msg.id, result: result ?? {} });
    } catch (err) {
      if (msg.id !== undefined) send({ jsonrpc: '2.0', id: msg.id, error: { code: err.code ?? -32603, message: String(err.message ?? err) } });
    }
  });
  return rl;
}

if (require.main === module) start();

module.exports = { start, handle, callTool, TOOLS };
