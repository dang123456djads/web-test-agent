import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { chromium, Page } from 'playwright';
import { loadSpecs, maybeCredentials, SPEC_SETS, SpecAction, SpecCheck, TestSpec } from './specs';
import { PROJECT_ROOT } from '../experiment/project-paths';

// ============================================================
// Spec oracle check – web-test-agent / src/rq3/check-specs.ts
// Drives the CLEAN demo-site (no defect) for every verification case of
// every spec and prints PASS/FAIL per check with the observed value. It
// validates the expected outcomes (the oracle), not the generator.
//
// A spec without a verification block and without expected outcomes
// (the vague set) has nothing to verify except its testData: the checker
// logs in with the valid account and checks that the dashboard opens.
//
//   npm run specs:check                                  # every spec set
//   npm run specs:check -- --dir <folder> [--dir <folder>]
//   npm run specs:check -- --md experiments/specs/CHECK.md
// Exit code 1 when any check fails.
// ============================================================

interface CheckResult {
  specId: string;
  outcome: number;
  outcomeText: string;
  check: string;
  pass: boolean;
  observed: string;
}

interface SpecHash {
  id: string;
  file: string;
  hash: string;
}

export interface SetCheck {
  dir: string;
  specVersion: string;
  results: CheckResult[];
  uncovered: string[];
  hashes: SpecHash[];
}

/** Label of the testData check, used as the "expected outcome" of specs that have none */
export const TESTDATA_CHECK = 'testData: đăng nhập bằng tài khoản hợp lệ mở được Dashboard';

async function act(page: Page, a: SpecAction): Promise<void> {
  if ('fill' in a) await page.fill(a.fill, a.value, { timeout: 3000 });
  else if ('select' in a) await page.selectOption(a.select, a.value, { timeout: 3000 });
  else if ('press' in a) await page.press(a.press, a.key ?? 'Enter', { timeout: 3000 });
  else await page.click(a.click, { timeout: 3000 });
  await page.waitForTimeout(100);
}

async function evaluate(page: Page, c: SpecCheck): Promise<{ label: string; pass: boolean; observed: string }> {
  const hash = await page.evaluate(() => location.hash);
  switch (c.type) {
    case 'hash':
      return { label: `hash = ${c.expected}`, pass: hash === c.expected, observed: JSON.stringify(hash) };
    case 'hash_not':
      return { label: `hash ≠ ${c.expected}`, pass: hash !== c.expected, observed: JSON.stringify(hash) };
    case 'visible':
    case 'hidden': {
      const visible = await page.locator(c.target).first().isVisible();
      return { label: `${c.target} ${c.type}`, pass: c.type === 'visible' ? visible : !visible, observed: visible ? 'visible' : 'hidden' };
    }
    case 'value': {
      const v = await page.inputValue(c.target, { timeout: 2000 }).catch((e) => `ERROR ${String(e).split('\n')[0]}`);
      return { label: `${c.target} value = ${JSON.stringify(c.expected)}`, pass: v === c.expected, observed: JSON.stringify(v) };
    }
    case 'text':
    case 'text_contains': {
      const loc = page.locator(c.target).first();
      const visible = await loc.isVisible();
      const raw = visible ? await loc.innerText({ timeout: 2000 }) : '';
      const text = raw.replace(/\s+/g, ' ').trim();
      const pass = visible && (c.type === 'text' ? text === c.expected : text.includes(c.expected));
      const shown = text.length > 90 ? `${text.slice(0, 90)}…` : text;
      return {
        label: `${c.target} ${c.type === 'text' ? '=' : '∋'} ${JSON.stringify(c.expected)}`,
        pass,
        observed: visible ? JSON.stringify(shown) : '(not visible)',
      };
    }
  }
}

/** The valid testData account opens the dashboard (the only check of a spec without outcomes) */
const TESTDATA_CASE = {
  checks: [
    { type: 'hash', expected: '#dashboard' },
    { type: 'visible', target: '#dashboard-page' },
    { type: 'hidden', target: '#error-message' },
  ] as SpecCheck[],
};

function headCommit(): string {
  try {
    return execSync('git rev-parse HEAD', { cwd: PROJECT_ROOT, encoding: 'utf-8' }).trim();
  } catch {
    return 'unknown';
  }
}

function specsCommitted(dir: string): string {
  try {
    const out = execSync(`git status --porcelain -- "${dir}"`, { cwd: PROJECT_ROOT, encoding: 'utf-8' }).trim();
    return out === '' ? 'committed at HEAD' : 'not yet committed at HEAD (pinned by the hashes below)';
  } catch {
    return 'unknown';
  }
}

const rel = (p: string) => path.relative(PROJECT_ROOT, p).replace(/\\/g, '/');

function setMarkdown(set: SetCheck): string[] {
  const lines: string[] = [];
  const outcomes = new Map<string, CheckResult[]>();
  for (const r of set.results) {
    const k = `${r.specId}#${r.outcome}`;
    outcomes.set(k, [...(outcomes.get(k) ?? []), r]);
  }
  const failed = set.results.filter((r) => !r.pass).length;
  lines.push(`## ${set.specVersion} (\`${rel(set.dir)}\`)`, '');
  lines.push(`- Spec files ${specsCommitted(set.dir)}`);
  lines.push(
    `- Result: ${set.results.length - failed}/${set.results.length} checks PASS, ${outcomes.size} outcome(s) checked` +
      (set.uncovered.length ? `, not checkable: ${set.uncovered.join(', ')}` : '')
  );
  lines.push('');
  lines.push('| Spec | File | sha256 |', '|---|---|---|');
  for (const h of set.hashes) lines.push(`| ${h.id} | \`${path.basename(h.file)}\` | \`${h.hash}\` |`);
  lines.push('');
  const keys = [...outcomes.keys()];
  let current = '';
  keys.forEach((k, i) => {
    const rs = outcomes.get(k)!;
    const [specId] = k.split('#');
    if (specId !== current) {
      current = specId;
      lines.push(`### ${specId}`, '', '| # | Expected outcome | Result | Checks (observed) |', '|---|---|---|---|');
    }
    const ok = rs.every((r) => r.pass);
    const checks = rs.map((r) => `${r.pass ? '✓' : '✗'} ${r.check} (${r.observed})`).join('<br>').replace(/\|/g, '\\|');
    const num = rs[0].outcome < 0 ? '–' : String(rs[0].outcome + 1);
    lines.push(`| ${num} | ${rs[0].outcomeText.replace(/\|/g, '\\|')} | ${ok ? 'PASS' : '**FAIL**'} | ${checks} |`);
    if (i === keys.length - 1 || keys[i + 1].split('#')[0] !== specId) lines.push('');
  });
  return lines;
}

function toMarkdown(sets: SetCheck[]): string {
  const total = sets.reduce((n, s) => n + s.results.length, 0);
  const failed = sets.reduce((n, s) => n + s.results.filter((r) => !r.pass).length, 0);
  const lines: string[] = [];
  lines.push(`# Spec check against the clean demo-site`);
  lines.push('');
  lines.push(`- Date: ${new Date().toISOString()}`);
  lines.push(`- HEAD: \`${headCommit()}\``);
  lines.push(`- Command: \`npm run specs:check -- --md experiments/specs/CHECK.md\``);
  lines.push(`- Build: demo-site/index.html with no defect applied (fresh page per case)`);
  lines.push(`- Sets: ${sets.map((s) => s.specVersion).join(', ')} · result ${total - failed}/${total} checks PASS`);
  lines.push(
    `- A spec without expected outcomes is only checked for its testData: the valid account logs in and the dashboard opens.`
  );
  lines.push('');
  for (const s of sets) lines.push(...setMarkdown(s));
  return lines.join('\n');
}

async function caseResults(page: Page, spec: TestSpec, outcome: number, outcomeText: string, checks: SpecCheck[]): Promise<CheckResult[]> {
  const out: CheckResult[] = [];
  for (const c of checks) {
    const r = await evaluate(page, c);
    out.push({ specId: spec.id, outcome, outcomeText, check: r.label, pass: r.pass, observed: r.observed });
  }
  return out;
}

export async function checkSpecs(dir: string): Promise<SetCheck> {
  const specs = loadSpecs(dir);
  const results: CheckResult[] = [];
  const uncovered: string[] = [];
  const browser = await chromium.launch({ headless: true });
  try {
    for (const { spec } of specs) {
      const credentials = maybeCredentials(spec.testData);
      const checked = new Set((spec.verification ?? []).map((v) => v.outcome));
      spec.expectedOutcomes.forEach((_, i) => {
        if (!checked.has(i)) uncovered.push(`${spec.id}#${i + 1}`);
      });

      // Specs with outcomes: every verification case; specs without: their testData only
      const cases =
        spec.verification && spec.verification.length > 0
          ? spec.verification.map((v) => ({ outcome: v.outcome, text: spec.expectedOutcomes[v.outcome], login: !!v.login, actions: v.actions, checks: v.checks }))
          : spec.expectedOutcomes.length === 0 && credentials
            ? [{ outcome: -1, text: TESTDATA_CHECK, login: true, actions: [] as SpecAction[], checks: TESTDATA_CASE.checks }]
            : [];
      if (cases.length === 0 && spec.expectedOutcomes.length === 0) uncovered.push(`${spec.id} (no outcomes, no valid testData)`);

      for (const c of cases) {
        const context = await browser.newContext();
        const page = await context.newPage();
        try {
          await page.goto(spec.startUrl, { waitUntil: 'load' });
          if (c.login) {
            if (!credentials) throw new Error('testData has no valid credentials');
            await act(page, { fill: '#email', value: credentials.email });
            await act(page, { fill: '#password', value: credentials.password });
            await act(page, { click: '#login-btn' });
          }
          for (const a of c.actions) await act(page, a);
          results.push(...(await caseResults(page, spec, c.outcome, c.text, c.checks)));
        } catch (err) {
          results.push({ specId: spec.id, outcome: c.outcome, outcomeText: c.text, check: 'actions', pass: false, observed: `ERROR ${String(err).split('\n')[0]}` });
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
  return {
    dir,
    specVersion: specs[0]?.spec.specVersion ?? 'none',
    results,
    uncovered,
    hashes: specs.map((s) => ({ id: s.spec.id, file: s.file, hash: s.hash })),
  };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const dirs: string[] = [];
  let md: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dir') dirs.push(path.resolve(argv[++i]));
    else if (argv[i] === '--md') md = argv[++i];
    else {
      console.error(`Unknown argument: ${argv[i]}`);
      process.exit(2);
    }
  }
  const targets = dirs.length > 0 ? dirs : Object.values(SPEC_SETS).filter((d) => fs.existsSync(d));
  (async () => {
    const sets: SetCheck[] = [];
    for (const d of targets) sets.push(await checkSpecs(d));
    let failed = 0;
    for (const set of sets) {
      console.log(`\n===== ${set.specVersion} (${rel(set.dir)})`);
      let last = '';
      for (const r of set.results) {
        const head = `${r.specId} #${r.outcome < 0 ? '–' : r.outcome + 1}`;
        if (head !== last) {
          console.log(`\n${head}: ${r.outcomeText}`);
          last = head;
        }
        console.log(`  ${r.pass ? 'PASS' : 'FAIL'}  ${r.check}  observed=${r.observed}`);
      }
      const f = set.results.filter((r) => !r.pass).length;
      failed += f;
      console.log(`\n${set.specVersion}: ${set.results.length - f}/${set.results.length} checks PASS` + (set.uncovered.length ? `; not checkable: ${set.uncovered.join(', ')}` : ''));
    }
    if (md) {
      fs.writeFileSync(path.resolve(md), toMarkdown(sets) + '\n');
      console.log(`Wrote ${md}`);
    }
    process.exit(failed > 0 ? 1 : 0);
  })().catch((err) => {
    console.error('check-specs failed:', err);
    process.exit(2);
  });
}
