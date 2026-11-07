'use strict';
// Test helpers: a throwaway git repository shaped like the real one
// (web-test-agent/docs/rq3-analysis-plan.md with a frozen-hash row, a frozen
// file, an ignored .env holding a fake key, the smoke target), so the tests
// never create branches or worktrees in the real repository.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { sha256Lf } = require('../lib/frozen');

const ORCH = path.resolve(__dirname, '..');
const FAKE = (name) => path.join(ORCH, 'test', 'fake-agents', `${name}.js`);

function sh(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function makeRepo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orch-test-'));
  const repo = path.join(root, 'repo');
  const w = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
    fs.writeFileSync(path.join(repo, rel), text);
  };
  const frozen = '// frozen analysis code\nexport const RULE = 1;\n';
  w('web-test-agent/src/frozen.ts', frozen);
  w('web-test-agent/README.md', '# project\n');
  w('web-test-agent/.gitignore', '.env\nnode_modules/\n');
  w('web-test-agent/docs/rq3-analysis-plan.md', ['# plan', '', '| File | SHA-256 |', '|---|---|', `| \`src/frozen.ts\` | \`${sha256Lf(frozen)}\` |`, ''].join('\n'));
  // protected files that exist in the real repository (always forbidden for an agent)
  w('CLAUDE.md', '# project memory\n');
  w('tools/check-frozen.js', '// frozen-hash check\n');
  w('tools/orchestrator/lib/verify.js', '// verifier\n');
  w('tools/orchestrator/smoke/smoke-target.js', fs.readFileSync(path.join(ORCH, 'smoke', 'smoke-target.js'), 'utf-8'));
  sh(repo.replace(/repo$/, ''), 'init', '-q', repo);
  sh(repo, 'config', 'user.email', 'test@example.invalid');
  sh(repo, 'config', 'user.name', 'orchestrator test');
  sh(repo, 'config', 'core.autocrlf', 'false');
  sh(repo, 'add', '-A');
  sh(repo, 'commit', '-q', '-m', 'base');
  // a secret that must never reach a worktree (ignored, so never checked out)
  w('web-test-agent/.env', 'GEMINI_API_KEY=fake-test-key\n');
  const tasksDir = path.join(root, 'tasks');
  fs.mkdirSync(tasksDir);
  return {
    root,
    repo,
    tasksDir,
    runsDir: path.join(root, 'runs'),
    outboxDir: path.join(root, 'outbox'),
    inboxDir: path.join(root, 'inbox'),
    worktreesDir: path.join(root, 'worktrees'),
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

/** Write a task file (smoke-like by default) and return its path */
function writeTask(env, overrides = {}) {
  const t = {
    id: 'T-100',
    title: 'Smoke in a test repo',
    goal: 'Add one "// smoke:" comment line to the smoke target.',
    context_files: ['tools/orchestrator/smoke/smoke-target.js'],
    allowed_paths: ['tools/orchestrator/smoke/smoke-target.js'],
    forbidden_paths: ['web-test-agent/**'],
    acceptance: [
      'node tools/orchestrator/smoke/smoke-target.js',
      `node -e "const t=require('fs').readFileSync('tools/orchestrator/smoke/smoke-target.js','utf8');process.exit(t.split(/\\r?\\n/).filter(l=>l.startsWith('// smoke:')).length===1?0:1)"`,
    ],
    setup: [],
    max_minutes: 1,
    max_attempts: 1,
    ...overrides,
  };
  const yamlList = (xs) => (xs.length ? `\n${xs.map((x) => `  - ${JSON.stringify(x)}`).join('\n')}` : ' []');
  const fm = [
    '---',
    `id: ${t.id}`,
    `title: ${JSON.stringify(t.title)}`,
    `goal: ${JSON.stringify(t.goal)}`,
    `context_files:${yamlList(t.context_files)}`,
    `allowed_paths:${yamlList(t.allowed_paths)}`,
    `forbidden_paths:${yamlList(t.forbidden_paths)}`,
    `acceptance:${yamlList(t.acceptance)}`,
    `setup:${yamlList(t.setup)}`,
    `max_minutes: ${t.max_minutes}`,
    `max_attempts: ${t.max_attempts}`,
    ...(t.model ? [`model: ${t.model}`] : []),
    '---',
    'Body text.',
  ].join('\n');
  const file = path.join(env.tasksDir, `${t.id}.md`);
  fs.writeFileSync(file, fm + '\n');
  return file;
}

const runOpts = (env, adapter, taskFile) => ({
  taskFile,
  adapter,
  repo: env.repo,
  runsDir: env.runsDir,
  outboxDir: env.outboxDir,
  worktreesDir: env.worktreesDir,
  commandTimeoutMs: 60_000,
});

module.exports = { makeRepo, writeTask, runOpts, sh, FAKE, ORCH };
