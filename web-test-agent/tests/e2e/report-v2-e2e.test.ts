/**
 * E2E – report v2 explains a failed run and a healed run (no LLM)
 * Real browser on the project demo site (file://). The failing run uses the
 * existing seeded-defect mechanism (?defect=<id>, window.applyDefect) with the
 * hand-written library test; the catalog is not touched. Reports go to a
 * temp folder.
 */

import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { createRunCollector, createRunGuard, executeRun, runTestCase } from '../../src/server/runner';
import { createRun, getRun } from '../../src/server/runs-store';
import { loadLibrary } from '../../src/server/command-planner';
import { loadOriginPolicy } from '../../src/safety/origin-policy';
import { buildReportV2, EMPTY_LLM_USAGE } from '../../src/report-v2/builder';
import { loadReportV2, writeReportV2 } from '../../src/report-v2/writer';
import { TestCase } from '../../src/generator/types';
import { uniqueTempDir } from '../helpers/temp-dir';

const ROOT = path.resolve(__dirname, '../..');
const DEMO_URL = pathToFileURL(path.join(ROOT, 'demo-site/index.html')).href;
const policy = loadOriginPolicy(ROOT, {});

describe('report v2 on real runs', () => {
  const reportsRoot = uniqueTempDir('report-v2-e2e');
  const legacy: string[] = [];

  afterAll(() => {
    fs.rmSync(reportsRoot, { recursive: true, force: true });
    for (const f of legacy) fs.rmSync(f, { force: true });
  });

  it('a run that fails on a seeded defect explains itself: reason, expected/actual, screenshot, JUnit', async () => {
    const runId = 'e2e-defect-counter-increment-by-two';
    const url = `${DEMO_URL}?defect=counter_increment_by_two`;
    createRun({ id: runId, url, objective: 'Counter tăng', startedAt: Date.now(), mode: 'library' });
    const reportPath = await executeRun(runId, url, 'Counter tăng', 'library', { reportsRoot, resetSite: false });
    legacy.push(reportPath, reportPath.replace(/\.html$/, '.json'));
    expect(getRun(runId)?.status).toBe('failed');

    const report = loadReportV2(runId, reportsRoot);
    expect(report).not.toBeNull();
    const r = report!;
    expect(r.schemaVersion).toBe('report-v2.0');
    expect(r.header).toMatchObject({ runId, command: 'Counter tăng', source: 'library', mode: 'library', url });
    expect(r.header.commitHash).toMatch(/^[0-9a-f]{40}$/);
    expect(r.header.browserVersion).toBeTruthy();
    expect(r.llm.calls).toBe(0);

    const t = r.tests.find((x) => x.name === 'Counter tăng 1 khi bấm +');
    expect(t).toBeDefined();
    expect(t!.verdict).toBe('FAIL');
    expect(t!.reason).toBe('Assertion "' + t!.assertions[0].description + '" không đạt: mong đợi "1", thực tế "2".');
    expect(t!.assertions[0]).toMatchObject({ type: 'element_text', target: '#counter-value', expected: '1', actual: '2', passed: false });
    expect(t!.steps.map((s) => s.outcome)).toEqual(['passed', 'passed', 'passed', 'passed']);
    expect(t!.steps[0].urlBefore).toContain('defect=counter_increment_by_two');
    expect(t!.finalScreenshot).toMatch(/^screenshots\/t\d+-final\.jpg$/);
    expect(fs.statSync(path.join(reportsRoot, runId, t!.finalScreenshot!)).size).toBeGreaterThan(1000);
    expect(t!.nextSteps.join(' ')).toMatch(/mong đợi.*thực tế/);
    expect(r.reproduce.command).toContain('--mode library');

    const html = fs.readFileSync(path.join(reportsRoot, runId, 'report.html'), 'utf-8');
    expect(html).toContain(t!.finalScreenshot!);
    expect(html).toContain('mong đợi &quot;1&quot;, thực tế &quot;2&quot;');
    // failed first
    expect(html.indexOf('data-verdict="FAIL"')).toBeLessThan(html.indexOf('data-verdict="PASS"'));
    const junit = fs.readFileSync(path.join(reportsRoot, runId, 'junit.xml'), 'utf-8');
    expect(junit).toMatch(/<failure message="Assertion .*mong đợi &quot;1&quot;, thực tế &quot;2&quot;/);
    expect(junit).toContain('expected=1 actual=2');
  });

  it('a step whose locator broke is healed by grounding: the report shows old -> new locator, candidates and why', async () => {
    const lib = loadLibrary(ROOT).find((e) => e.scenario.id === 'ref-login-valid');
    expect(lib).toBeDefined();
    const tc: TestCase = JSON.parse(JSON.stringify(lib!.scenario.testCase));
    tc.startUrl = DEMO_URL;
    // The id of the email field "changed": the stored locator no longer exists
    tc.steps[0] = { ...tc.steps[0], locator: '#email-old', action: { ...tc.steps[0].action, target_description: '#email-old' }, targetDescription: 'Email' };

    const runId = 'e2e-healed-login';
    const collector = createRunCollector({ reportDir: path.join(reportsRoot, runId) });
    const guard = createRunGuard(DEMO_URL, policy);
    const started = new Date().toISOString();
    const result = await runTestCase(runId, tc, 1, 1, 'library', guard, { report: collector });
    expect(result.status).toBe('passed');

    const report = buildReportV2({
      runId,
      command: 'Đăng nhập',
      source: 'library',
      mode: 'library',
      url: DEMO_URL,
      startedAt: started,
      finishedAt: new Date().toISOString(),
      commitHash: null,
      browserVersion: collector.browserVersion,
      tests: collector.tests,
      safety: guard.report(),
      readOnlyNetwork: guard.readOnlyNetwork,
      llm: EMPTY_LLM_USAGE,
    });
    writeReportV2(report, reportsRoot);
    const t = report.tests[0];
    expect(t.verdict).toBe('PASS');
    expect(t.healing).toHaveLength(1);
    const h = t.healing[0];
    expect(h).toMatchObject({ stepOrder: 1, oldLocator: '#email-old', newLocator: '#email', accepted: true, usedLlm: false });
    expect(h.strategy).toBeTruthy();
    expect(h.confidence).toBeGreaterThanOrEqual(0.75);
    expect(h.topCandidates.length).toBeGreaterThan(0);
    expect(h.topCandidates.length).toBeLessThanOrEqual(3);
    expect(h.topCandidates[0].locator).toBe('#email');
    // candidates are distinct elements: never the same element listed twice
    expect(h.distinctElements).toBeGreaterThanOrEqual(h.topCandidates.length);
    expect(new Set(h.topCandidates.map((c) => c.locator)).size).toBe(h.topCandidates.length);
    for (const c of h.topCandidates.slice(1)) expect([c.locator, ...(c.alsoMatchedBy ?? [])]).not.toContain('#email');
    expect(h.reason).toMatch(/vượt ngưỡng tin cậy và bước chạy lại thành công/);
    expect(t.steps[0]).toMatchObject({ healed: true, locator: '#email', outcome: 'passed' });
    expect(report.summary).toMatchObject({ healingCount: 1, healedAccepted: 1, passed: 1 });
    const html = fs.readFileSync(path.join(reportsRoot, runId, 'report.html'), 'utf-8');
    expect(html).toContain('<code>#email-old</code>');
    expect(html).toContain('đã tự sửa → <code>#email</code>');
  });
});
