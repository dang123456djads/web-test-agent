/**
 * E2E – site-map crawl on a local fixture site (tests/fixtures/explore-site)
 * served over http://127.0.0.1:<port> (allowed origin, not the project's
 * own site: read-only network, no form submits). The fixture has a
 * deliberate dangerous "Xoá tài khoản" button, an off-origin link, a
 * mailto link and a robots.txt exclusion. Nothing leaves this machine.
 */

import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import type { AddressInfo } from 'net';
import { crawlSiteMap, OriginNotAllowedError } from '../../src/explorer/sitemap/crawler';
import { DEMO_SITE_URL } from '../../src/experiment/project-paths';
import { planTargets } from '../../src/explorer/sitemap/planner';
import { loadOriginPolicy } from '../../src/safety/origin-policy';

const ROOT = path.resolve(__dirname, '../..');
const SITE = path.join(ROOT, 'tests/fixtures/explore-site');
const policy = loadOriginPolicy(ROOT, {});

describe('site-map crawl on the fixture site', () => {
  let server: http.Server;
  let base: string;
  const hits: string[] = [];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://x');
      hits.push(`${req.method} ${url.pathname}`);
      if (url.pathname === '/go-away') {
        // server-side redirect off the origin: the crawler must not follow it
        res.writeHead(302, { Location: 'https://example.com/landing' });
        res.end();
        return;
      }
      const file = path.join(SITE, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
      if (!file.startsWith(SITE) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': file.endsWith('.txt') ? 'text/plain' : 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(file));
    });
    server.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((r) => server.close(r));
  });

  it('discovers pages and forms, classifies them, skips dangerous / off-origin / robots links, never submits', async () => {
    hits.length = 0;
    const map = await crawlSiteMap(`${base}/index.html`, { policy, budgets: { maxPages: 10, maxDepth: 2, maxActions: 30, maxSeconds: 90, delayMs: 0 } });

    expect(map.version).toBe('sitemap-v1.0');
    expect(map.ownSite).toBe(false);
    expect(map.readOnlyNetwork).toBe(true);
    expect(map.requests.robotsTxt).toBe('fetched');

    const pages = map.states.filter((s) => s.via.kind !== 'click').map((s) => new URL(s.url).pathname).sort();
    expect(pages).toEqual(['/booking.html', '/contact.html', '/index.html', '/join.html', '/login.html', '/search.html']);

    const kinds = Object.fromEntries(map.forms.map((f) => [new URL(f.url).pathname, f.classification.kind]));
    expect(kinds).toEqual({ '/login.html': 'login', '/join.html': 'register', '/search.html': 'search', '/contact.html': 'contact', '/booking.html': 'other' });

    const login = map.forms.find((f) => f.classification.kind === 'login')!;
    expect(login.fields.find((x) => x.type === 'password')).toMatchObject({ selector: '#password', required: true, minLength: 8, label: 'Mật khẩu' });
    const booking = map.forms.find((f) => f.classification.kind === 'other')!;
    expect(booking.fields.find((x) => x.type === 'number')).toMatchObject({ min: '1', max: '10', required: true });
    expect(booking.fields.find((x) => x.type === 'select')!.options.map((o) => o.value)).toEqual(['', 'a', 'b']);

    const reasons = (r: string) => map.skipped.filter((s) => s.reason === r).map((s) => s.target);
    expect(reasons('dangerous_control')).toContain('Xoá tài khoản');
    expect(reasons('not_allowed_origin')).toContain('https://example.com/');
    expect(reasons('robots_disallow')).toEqual([`${base}/private/secret.html`]);
    expect(reasons('non_http_scheme')).toContain('mailto:test@example.com');
    expect(map.skipped.find((s) => s.target === `${base}/go-away`)).toMatchObject({ reason: 'off_origin', detail: expect.stringContaining('chuyển hướng ra origin khác (https://example.com/landing)') });
    expect(hits.filter((h) => h.endsWith('/go-away'))).toEqual(['HEAD /go-away']);
    expect(reasons('form_submit_not_own_site').length).toBeGreaterThanOrEqual(3);
    // never clicked, never submitted, never left the origin
    expect(hits.filter((h) => /deleted-hit|-submit|\/search(\?|$)|secret/.test(h))).toEqual([]);
    expect(map.states.some((s) => s.url.includes('example.com'))).toBe(false);
    expect(map.safety.usage.llmCalls).toBe(0);

    // In-page state change found, no-op click detected as a duplicate state
    expect(map.states.some((s) => s.via.kind === 'click' && s.via.label === 'Hiện thêm' && s.headings.some((h) => h.text === 'Nội dung thêm'))).toBe(true);
    expect(map.duplicateStates).toBeGreaterThanOrEqual(1);
    expect(map.used.actions).toBeLessThanOrEqual(30);

    const targets = planTargets(map);
    expect(targets.filter((t) => t.risks.includes('needs-credentials')).map((t) => t.requirement)).toEqual([
      'Đăng nhập với tài khoản hợp lệ thì vào được trang sau đăng nhập.',
      'Đăng nhập sai mật khẩu thì hiển thị thông báo lỗi.',
    ]);
    expect(targets.filter((t) => t.risks.includes('dangerous')).every((t) => !t.suggested)).toBe(true);
    expect(targets.some((t) => t.kind === 'dangerous-control' && t.refersTo.label === 'Xoá tài khoản')).toBe(true);
    expect(map.coverage.elementsDiscovered).toBeGreaterThan(10);
  });

  it('records the elements that only display a value, state by state', async () => {
    const map = await crawlSiteMap(DEMO_SITE_URL, { budgets: { maxPages: 1, maxDepth: 1, maxActions: 5, maxSeconds: 60, delayMs: 0 } });
    expect(map.states[0].displayed).toEqual([
      { selector: '#page-indicator', tag: 'p', text: 'Trang hiện tại: login' },
      { selector: '#current-page', tag: 'span', text: 'login' },
    ]);
  }, 60_000);

  it('stops at the page budget and says so', async () => {
    const map = await crawlSiteMap(`${base}/index.html`, { policy, budgets: { maxPages: 2, maxDepth: 2, maxActions: 30, maxSeconds: 60, delayMs: 0 } });
    expect(map.used.pages).toBe(2);
    expect(map.stopReason).toBe('max_pages');
    expect(map.skipped.some((s) => s.reason === 'budget' && s.kind === 'page')).toBe(true);
  });

  it('stops clicking at the action budget and says so', async () => {
    const map = await crawlSiteMap(`${base}/index.html`, { policy, budgets: { maxPages: 1, maxDepth: 1, maxActions: 1, maxSeconds: 60, delayMs: 0 } });
    expect(map.used.actions).toBe(1);
    expect(map.stopReason).toBe('max_actions');
    expect(map.skipped.some((s) => s.reason === 'budget' && s.kind === 'control')).toBe(true);
  });

  it('on a site marked as own (ownOrigins), submit controls may be clicked; dangerous ones still not', async () => {
    hits.length = 0;
    const own = { ...policy, ownOrigins: [base] };
    const map = await crawlSiteMap(`${base}/login.html`, { policy: own, budgets: { maxPages: 1, maxDepth: 1, maxActions: 5, maxSeconds: 60, delayMs: 0 } });
    expect(map.ownSite).toBe(true);
    expect(map.readOnlyNetwork).toBe(false);
    expect(map.skipped.some((s) => s.reason === 'form_submit_not_own_site')).toBe(false);
    expect(hits.some((h) => h.includes('deleted-hit'))).toBe(false);
  });

  it('refuses a start URL outside the allowlist', async () => {
    await expect(crawlSiteMap('https://example.com/', { policy })).rejects.toBeInstanceOf(OriginNotAllowedError);
  });
});
