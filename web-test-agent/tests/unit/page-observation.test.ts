/**
 * Page observation of the dashboard's AI mode (src/server/page-observation.ts):
 * which states and displayed values the generator gets, and that the safety
 * guard decides about every action. Local Chromium on the demo site and on
 * temporary pages; no LLM.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { DEMO_SITE_URL } from '../../src/experiment/project-paths';
import { ContentDomObserver, isContentSignal } from '../../src/rq3/content-observer';
import { observeStates } from '../../src/rq3/observe-states';
import { SafetyGuard } from '../../src/safety/safety-guard';
import { countDisplayedValues, loginAsTestData, observeForGeneration, PageSnapshot } from '../../src/server/page-observation';

const ACCOUNT = { username: 'admin@example.com', password: 'password123' };
const displayed = (s: PageSnapshot) => s.pageSignals.filter(isContentSignal).map((x) => x.selector);

describe('observeForGeneration on the demo site', () => {
  it('without an account: displayed values of the start page only, nothing behind the login', async () => {
    const guard = new SafetyGuard({ startUrl: DEMO_SITE_URL });
    const s = await observeForGeneration(DEMO_SITE_URL, guard);
    expect(s).toMatchObject({ login: 'none', states: ['load'] });
    expect(displayed(s)).toContain('#current-page');
    expect(displayed(s)).not.toContain('#counter-value');
    expect(guard.report().usage.actions).toBe(0);
  }, 30_000);

  it('with an account: the generator sees exactly what the v1.8 experiment gave it', async () => {
    const guard = new SafetyGuard({ startUrl: DEMO_SITE_URL });
    const [product, experiment] = await Promise.all([
      observeForGeneration(DEMO_SITE_URL, guard, ACCOUNT),
      observeStates(DEMO_SITE_URL, { email: ACCOUNT.username, password: ACCOUNT.password }, 'states', new ContentDomObserver()),
    ]);
    expect(product.login).toBe('ok');
    expect(displayed(product)).toEqual(expect.arrayContaining(['#page-indicator', '#current-page', '#counter-value']));
    expect(countDisplayedValues(product)).toBe(3);
    expect(product.states).toEqual(experiment.states);
    expect(product.elements).toEqual(experiment.elements);
    expect(product.pageSignals).toEqual(experiment.pageSignals);
    expect(guard.report().usage.actions).toBeGreaterThan(0);
    expect(guard.report().violations).toEqual([]);
  }, 60_000);

  it('a wrong password is reported and no state is called after-login', async () => {
    const s = await observeForGeneration(DEMO_SITE_URL, new SafetyGuard({ startUrl: DEMO_SITE_URL }), { ...ACCOUNT, password: 'wrong' });
    expect(s.login).toBe('failed');
    expect(s.states!.some((x) => x.includes('after-login'))).toBe(false);
  }, 30_000);
});

describe('observeForGeneration and the safety guard', () => {
  let dir: string;
  const write = (html: string): string => {
    const file = path.join(dir, 'index.html');
    fs.writeFileSync(file, `<!doctype html><meta charset="utf-8"><title>T</title>${html}`);
    return pathToFileURL(file).href;
  };
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-obs-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('never opens a link the guard refuses, and records the block', async () => {
    const url = write(`<a href="#info">Info</a> <a href="#gone">Delete account</a><p id="log">none</p>
      <script>addEventListener('hashchange', () => { document.getElementById('log').textContent = location.hash; });</script>`);
    const guard = new SafetyGuard({ startUrl: url });
    const s = await observeForGeneration(url, guard, ACCOUNT);
    expect(s.login).toBe('no_form');
    expect(s.states).toEqual(['load', 'load > #info']);
    expect(guard.report().violations.map((v) => v.kind)).toEqual(['blocked_action']);
  }, 30_000);

  it('visits at most 8 links and stops when the action budget is used up', async () => {
    const url = write(Array.from({ length: 12 }, (_, i) => `<a href="#s${i}">S${i}</a>`).join(' '));
    expect((await observeForGeneration(url, new SafetyGuard({ startUrl: url }))).states).toHaveLength(9);
    expect((await observeForGeneration(url, new SafetyGuard({ startUrl: url, maxActions: 2 }))).states).toHaveLength(3);
  }, 60_000);
});

describe('loginAsTestData', () => {
  it('writes the account in the form the validator reads', () => {
    expect(loginAsTestData(undefined)).toBeUndefined();
    expect(loginAsTestData(ACCOUNT)).toBe('username: admin@example.com\npassword: password123');
  });
});
