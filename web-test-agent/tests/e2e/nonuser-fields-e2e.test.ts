/**
 * E2E – captcha / honeypot / hidden inputs are not user fields (no LLM)
 * Fixture tests/fixtures/ptam-contact.html is shaped like the contact form of
 * practicetestautomation.com (WPForms): 4 real fields, a reCAPTCHA helper input,
 * an off-screen WPForms honeypot, a keyboard-unreachable honeypot and a
 * type=hidden input. Site map forms and generated cases keep only the 4.
 * The real site map saved earlier (copied from the gitignored reports/explore/ptam-final.json into tests/fixtures/ptam-sitemap-2026-11-05.json)
 * still lists g-recaptcha-hidden; the generator must ignore it there too.
 */

import * as fs from 'fs';
import * as path from 'path';
import { crawlSiteMap } from '../../src/explorer/sitemap/crawler';
import { userFields } from '../../src/explorer/sitemap/classify';
import { generateProductTests } from '../../src/product-gen/generate';
import { SiteMap } from '../../src/explorer/sitemap/model';
import { uniqueTempDir } from '../helpers/temp-dir';
import { serveFolder, StaticServer } from '../helpers/static-server';
import { loadOriginPolicy } from '../../src/safety/origin-policy';

const ROOT = path.resolve(__dirname, '../..');
const NON_USER = ['g-recaptcha-hidden', 'wpforms[hp]', 'website_url', 'wpforms[id]'];

const stepTargets = (cases: Array<{ raw: { steps: Array<{ target?: string; locator?: string }> } }>) =>
  cases.flatMap((c) => c.raw.steps.map((s) => `${s.target ?? ''} ${s.locator ?? ''}`)).join('\n');

describe('non-user fields (contact fixture shaped like practicetestautomation.com)', () => {
  const outRoot = uniqueTempDir('nonuser-fields');
  let map: SiteMap;
  let site: StaticServer;

  beforeAll(async () => {
    site = await serveFolder(path.join(ROOT, 'tests/fixtures'));
    map = await crawlSiteMap(`${site.base}/ptam-contact.html`, {
      policy: loadOriginPolicy(ROOT, {}),
      budgets: { maxPages: 1, maxActions: 5, maxDepth: 0, maxSeconds: 60, delayMs: 0 },
    });
  }, 120_000);
  afterAll(async () => {
    await site.close();
    fs.rmSync(outRoot, { recursive: true, force: true });
  });

  it('the site map form keeps only the 4 fields a person fills, and says why the others were left out', () => {
    expect(map.forms).toHaveLength(1);
    const form = map.forms[0];
    expect(form.fields.map((f) => f.name)).toEqual(['wpforms[fields][0][first]', 'wpforms[fields][0][last]', 'wpforms[fields][1]', 'wpforms[fields][2]']);
    const ex = Object.fromEntries((form.excludedFields ?? []).map((x) => [x.name, x.reason]));
    expect(Object.keys(ex).sort()).toEqual(['g-recaptcha-hidden', 'website_url', 'wpforms[hp]']); // type=hidden is never a candidate
    expect(ex['g-recaptcha-hidden']).toMatch(/captcha/);
    expect(ex['wpforms[hp]']).toMatch(/honeypot/);
    expect(ex['website_url']).toMatch(/honeypot/);
    expect(form.classification.kind).toBe('contact');
  });

  it('heuristic generation never fills or targets them', async () => {
    const res = await generateProductTests(map, { mode: 'heuristic', outRoot, record: false });
    expect(res.cases.length).toBeGreaterThan(0);
    const all = stepTargets(res.cases as any);
    for (const n of NON_USER) expect(all).not.toContain(n);
    expect(all).not.toMatch(/captcha|website|hp\]/i);
  });

  it('the real site map saved before this rule (still listing g-recaptcha-hidden) is cleaned at generation time', async () => {
    const saved: SiteMap = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/ptam-sitemap-2026-11-05.json'), 'utf-8'));
    const contact = saved.forms.find((f) => f.classification.kind === 'contact')!;
    expect(contact.fields.map((f) => f.name)).toContain('g-recaptcha-hidden');
    expect(userFields(contact).map((f) => f.name)).not.toContain('g-recaptcha-hidden');
    const res = await generateProductTests(saved, { mode: 'heuristic', outRoot, record: false });
    expect(stepTargets(res.cases as any)).not.toMatch(/recaptcha/i);
  });
});
