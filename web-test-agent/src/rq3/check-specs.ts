import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { chromium, Page } from 'playwright';
import { DEFAULT_SPEC_DIR, loadSpecs, SpecAction, SpecCheck, validCredentials } from './specs';
import { PROJECT_ROOT } from '../experiment/project-paths';

// ============================================================
// Spec oracle check – web-test-agent / src/rq3/check-specs.ts
// Drives the CLEAN demo-site (no defect) for every verification case of
// every spec and prints PASS/FAIL per check with the observed value. It
// validates the expected outcomes (the oracle), not the generator.
//
//   npm run specs:check                          # experiments/specs/demo-site
//   npm run specs:check -- --dir <folder> --md experiments/specs/CHECK.md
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

interface SpecHash {
  id: string;
  file: string;
  hash: string;
}

function toMarkdown(results: CheckResult[], specVersion: string, dir: string, uncovered: string[], hashes: SpecHash[]): string {
  const lines: string[] = [];
  const outcomes = new Map<string, CheckResult[]>();
  for (const r of results) {
    const k = `${r.specId}#${r.outcome}`;
    outcomes.set(k, [...(outcomes.get(k) ?? []), r]);
  }
  const failed = results.filter((r) => !r.pass).length;
  lines.push(`# Spec check: ${specVersion} against the clean demo-site`);
  lines.push('');
  lines.push(`- Date: ${new Date().toISOString()}`);
  lines.push(`- HEAD: \`${headCommit()}\` · spec files ${specsCommitted(dir)}`);
  lines.push(`- Specs: \`${path.relative(PROJECT_ROOT, dir).replace(/\\/g, '/')}\` · command: \`npm run specs:check -- --md experiments/specs/CHECK.md\``);
  lines.push(`- Build: demo-site/index.html with no defect applied (fresh page per case)`);
  lines.push(`- Result: ${results.length - failed}/${results.length} checks PASS, ${outcomes.size} expected outcomes checked${uncovered.length ? `, not checkable: ${uncovered.join(', ')}` : ''}`);
  lines.push('');
  lines.push('| Spec | File | sha256 |', '|---|---|---|');
  for (const h of hashes) lines.push(`| ${h.id} | \`${path.basename(h.file)}\` | \`${h.hash}\` |`);
  lines.push('');
  let current = '';
  for (const [k, rs] of outcomes) {
    const [specId] = k.split('#');
    if (specId !== current) {
      current = specId;
      lines.push(`## ${specId}`, '', '| # | Expected outcome | Result | Checks (observed) |', '|---|---|---|---|');
    }
    const ok = rs.every((r) => r.pass);
    const checks = rs.map((r) => `${r.pass ? '✓' : '✗'} ${r.check} (${r.observed})`).join('<br>').replace(/\|/g, '\\|');
    lines.push(`| ${rs[0].outcome + 1} | ${rs[0].outcomeText.replace(/\|/g, '\\|')} | ${ok ? 'PASS' : '**FAIL**'} | ${checks} |`);
    const next = [...outcomes.keys()][[...outcomes.keys()].indexOf(k) + 1];
    if (!next || next.split('#')[0] !== specId) lines.push('');
  }
  return lines.join('\n');
}

export async function checkSpecs(
  dir: string = DEFAULT_SPEC_DIR
): Promise<{ results: CheckResult[]; uncovered: string[]; specVersion: string; hashes: SpecHash[] }> {
  const specs = loadSpecs(dir);
  const results: CheckResult[] = [];
  const uncovered: string[] = [];
  const browser = await chromium.launch({ headless: true });
  try {
    for (const { spec } of specs) {
      const checked = new Set((spec.verification ?? []).map((v) => v.outcome));
      spec.expectedOutcomes.forEach((_, i) => {
        if (!checked.has(i)) uncovered.push(`${spec.id}#${i + 1}`);
      });
      for (const v of spec.verification ?? []) {
        const context = await browser.newContext();
        const page = await context.newPage();
        try {
          await page.goto(spec.startUrl, { waitUntil: 'load' });
          if (v.login) {
            const { email, password } = validCredentials(spec.testData);
            await act(page, { fill: '#email', value: email });
            await act(page, { fill: '#password', value: password });
            await act(page, { click: '#login-btn' });
          }
          for (const a of v.actions) await act(page, a);
          for (const c of v.checks) {
            const r = await evaluate(page, c);
            results.push({ specId: spec.id, outcome: v.outcome, outcomeText: spec.expectedOutcomes[v.outcome], check: r.label, pass: r.pass, observed: r.observed });
          }
        } catch (err) {
          results.push({
            specId: spec.id,
            outcome: v.outcome,
            outcomeText: spec.expectedOutcomes[v.outcome],
            check: 'actions',
            pass: false,
            observed: `ERROR ${String(err).split('\n')[0]}`,
          });
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
  return {
    results,
    uncovered,
    specVersion: specs[0]?.spec.specVersion ?? 'none',
    hashes: specs.map((s) => ({ id: s.spec.id, file: s.file, hash: s.hash })),
  };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const arg = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const dir = path.resolve(arg('--dir') ?? DEFAULT_SPEC_DIR);
  const md = arg('--md');
  checkSpecs(dir)
    .then(({ results, uncovered, specVersion, hashes }) => {
      let last = '';
      for (const r of results) {
        const head = `${r.specId} #${r.outcome + 1}`;
        if (head !== last) {
          console.log(`\n${head}: ${r.outcomeText}`);
          last = head;
        }
        console.log(`  ${r.pass ? 'PASS' : 'FAIL'}  ${r.check}  observed=${r.observed}`);
      }
      const failed = results.filter((r) => !r.pass).length;
      console.log(`\n${specVersion}: ${results.length - failed}/${results.length} checks PASS` + (uncovered.length ? `; not checkable: ${uncovered.join(', ')}` : ''));
      if (md) {
        fs.writeFileSync(path.resolve(md), toMarkdown(results, specVersion, dir, uncovered, hashes) + '\n');
        console.log(`Wrote ${md}`);
      }
      process.exit(failed > 0 ? 1 : 0);
    })
    .catch((err) => {
      console.error('check-specs failed:', err);
      process.exit(2);
    });
}
