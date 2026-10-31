/**
 * Unit Tests – dashboard origin allowlist (src/safety/origin-policy.ts)
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import {
  checkTargetUrl,
  DEFAULT_ORIGIN_POLICY,
  isOwnSite,
  loadOriginPolicy,
  normalizeTargetUrl,
  ORIGIN_POLICY_FILE,
} from '../../src/safety/origin-policy';

const ROOT = path.resolve(__dirname, '../..');

/** A project folder with its own (optional) policy file */
function tempProject(policy?: unknown): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'origin-policy-'));
  if (policy !== undefined) {
    fs.mkdirSync(path.join(dir, 'docs'));
    fs.writeFileSync(path.join(dir, ORIGIN_POLICY_FILE), typeof policy === 'string' ? policy : JSON.stringify(policy));
  }
  return dir;
}

const fileUrl = (root: string, rel: string) => pathToFileURL(path.join(root, rel)).href;

describe('origin policy defaults', () => {
  const policy = loadOriginPolicy(tempProject(), {});

  it('uses the defaults when there is no policy file', () => {
    expect(policy).toMatchObject(DEFAULT_ORIGIN_POLICY);
  });

  it('allows the project demo site from disk and marks it as the own site', () => {
    const url = fileUrl(policy.rootDir, 'demo-site/index.html');
    expect(checkTargetUrl(url, policy)).toMatchObject({ allowed: true, ownSite: true, viaOverride: false });
    expect(isOwnSite(url, policy)).toBe(true);
  });

  it('rejects other local files, including ../ escapes from demo-site', () => {
    for (const rel of ['secret.html', 'demo-site-other/index.html']) {
      const d = checkTargetUrl(fileUrl(policy.rootDir, rel), policy);
      expect(d).toMatchObject({ allowed: false, ownSite: false });
      expect(d.message).toMatch(/is outside the allowed folders \(demo-site\)/);
    }
    const escape = `${fileUrl(policy.rootDir, 'demo-site')}/../secret.html`;
    expect(checkTargetUrl(escape, policy).allowed).toBe(false);
  });

  it('allows localhost and 127.0.0.1 on any port (http and https), not as the own site', () => {
    for (const url of ['http://localhost:5173/', 'http://localhost/', 'https://localhost:8443/x', 'http://127.0.0.1:3001/login']) {
      expect(checkTargetUrl(url, policy)).toMatchObject({ allowed: true, ownSite: false });
    }
  });

  it('allows https://practicetestautomation.com, any path, but not look-alikes', () => {
    expect(checkTargetUrl('https://practicetestautomation.com/practice-test-login/', policy).allowed).toBe(true);
    expect(checkTargetUrl('practicetestautomation.com/practice-test-login/', policy).allowed).toBe(true); // https added
    for (const url of [
      'http://practicetestautomation.com/',
      'https://evil.practicetestautomation.com/',
      'https://practicetestautomation.com.evil.com/',
      'https://practicetestautomation.com:8443/',
    ]) {
      expect(checkTargetUrl(url, policy).allowed).toBe(false);
    }
  });

  it('rejects any other origin with a message naming the origin and how to allow it', () => {
    const d = checkTargetUrl('https://example.com/login', policy);
    expect(d).toMatchObject({ allowed: false, origin: 'https://example.com' });
    expect(d.message).toBe(
      'URL rejected: origin https://example.com is not on the dashboard allowlist (docs/origin-allowlist.json). ' +
        'Add it to allowedOrigins there, or to the DASHBOARD_EXTRA_ORIGINS environment variable, to test it.'
    );
  });

  it('rejects non-web schemes', () => {
    expect(checkTargetUrl('javascript:alert(1)', policy).allowed).toBe(false);
    expect(checkTargetUrl('ftp://localhost/file', policy).allowed).toBe(false);
  });

  it('normalizes a URL without a scheme to https', () => {
    expect(normalizeTargetUrl('  example.com/a ')).toBe('https://example.com/a');
    expect(normalizeTargetUrl('HTTP://localhost:1')).toBe('HTTP://localhost:1');
  });
});

describe('origin policy override', () => {
  it('denies allowExternal when the policy file does not enable the override', () => {
    const policy = loadOriginPolicy(tempProject(), {});
    const d = checkTargetUrl('https://example.com/', policy, { allowExternal: true });
    expect(d.allowed).toBe(false);
    expect(d.message).toMatch(/allowExternal was requested, but allowExternalOverride is false in docs\/origin-allowlist\.json\.$/);
  });

  it('allows an external origin only with allowExternal AND allowExternalOverride: true', () => {
    const policy = loadOriginPolicy(tempProject({ ...DEFAULT_ORIGIN_POLICY, allowExternalOverride: true }), {});
    expect(checkTargetUrl('https://example.com/', policy)).toMatchObject({ allowed: false });
    expect(checkTargetUrl('https://example.com/', policy, { allowExternal: true })).toMatchObject({
      allowed: true,
      viaOverride: true,
      ownSite: false,
    });
  });

  it('never lets the override open local files outside the demo site', () => {
    const policy = loadOriginPolicy(tempProject({ ...DEFAULT_ORIGIN_POLICY, allowExternalOverride: true }), {});
    expect(checkTargetUrl(fileUrl(policy.rootDir, 'secret.html'), policy, { allowExternal: true }).allowed).toBe(false);
  });
});

describe('origin policy configuration', () => {
  it('adds origins from DASHBOARD_EXTRA_ORIGINS and reads nothing else from the environment', () => {
    const policy = loadOriginPolicy(tempProject(), {
      DASHBOARD_EXTRA_ORIGINS: 'https://staging.example.com, http://test.local:8080',
      GEMINI_API_KEY: 'must-not-appear',
    });
    expect(checkTargetUrl('https://staging.example.com/app', policy).allowed).toBe(true);
    expect(checkTargetUrl('http://test.local:8080/', policy).allowed).toBe(true);
    expect(checkTargetUrl('http://test.local:8081/', policy).allowed).toBe(false);
    expect(JSON.stringify(policy)).not.toContain('must-not-appear');
  });

  it('reads allowed origins and folders from the policy file', () => {
    const policy = loadOriginPolicy(
      tempProject({ allowedFileDirs: ['site'], allowedOrigins: ['https://app.example.org'], allowExternalOverride: false }),
      {}
    );
    expect(checkTargetUrl('https://app.example.org/', policy).allowed).toBe(true);
    expect(checkTargetUrl('http://localhost:5173/', policy).allowed).toBe(false);
    expect(checkTargetUrl(fileUrl(policy.rootDir, 'site/a.html'), policy)).toMatchObject({ allowed: true, ownSite: true });
  });

  it('falls back to the defaults when the policy file is invalid', () => {
    expect(loadOriginPolicy(tempProject('{ not json'), {})).toMatchObject(DEFAULT_ORIGIN_POLICY);
    expect(loadOriginPolicy(tempProject({ allowedOrigins: 'https://x.com' }), {})).toMatchObject(DEFAULT_ORIGIN_POLICY);
    expect(loadOriginPolicy(tempProject({ ...DEFAULT_ORIGIN_POLICY, allowExternalOverride: 'yes' }), {})).toMatchObject(
      DEFAULT_ORIGIN_POLICY
    );
  });

  it("ships docs/origin-allowlist.json with exactly the defaults (override off)", () => {
    expect(loadOriginPolicy(ROOT, {})).toMatchObject(DEFAULT_ORIGIN_POLICY);
  });
});

describe('own origins', () => {
  const withOwn = (ownOrigins: string[], extra: Partial<typeof DEFAULT_ORIGIN_POLICY> = {}) =>
    loadOriginPolicy(tempProject({ ...DEFAULT_ORIGIN_POLICY, ownOrigins, ...extra }), {});

  it('allows localhost:4000 as a target but not as an own site while ownOrigins is empty', () => {
    const policy = loadOriginPolicy(tempProject(), {});
    expect(policy.ownOrigins).toEqual([]);
    expect(checkTargetUrl('http://localhost:4000/', policy)).toMatchObject({ allowed: true, ownSite: false });
    expect(isOwnSite('http://localhost:4000/', policy)).toBe(false);
  });

  it('makes an allowed origin listed in ownOrigins an own site, and only that origin', () => {
    const policy = withOwn(['http://localhost:4000']);
    expect(checkTargetUrl('http://localhost:4000/login', policy)).toMatchObject({ allowed: true, ownSite: true });
    expect(checkTargetUrl('http://localhost:4001/', policy)).toMatchObject({ allowed: true, ownSite: false });
    expect(checkTargetUrl('https://localhost:4000/', policy)).toMatchObject({ allowed: true, ownSite: false });
    expect(checkTargetUrl('https://practicetestautomation.com/', policy)).toMatchObject({ allowed: true, ownSite: false });
  });

  it('never widens the allowlist: an origin only in ownOrigins is still rejected', () => {
    const policy = withOwn(['https://own.example.com']);
    const d = checkTargetUrl('https://own.example.com/', policy);
    expect(d).toMatchObject({ allowed: false, ownSite: false });
    expect(d.message).toMatch(/^URL rejected: origin https:\/\/own\.example\.com is not on the dashboard allowlist/);
    expect(isOwnSite('https://own.example.com/', policy)).toBe(false);
  });

  it('does not make an override-allowed external origin an own site', () => {
    const policy = withOwn(['https://own.example.com'], { allowExternalOverride: true });
    expect(checkTargetUrl('https://own.example.com/', policy, { allowExternal: true })).toMatchObject({
      allowed: true,
      viaOverride: true,
      ownSite: false,
    });
  });

  it('keeps the demo-site files as own sites', () => {
    const policy = withOwn([]);
    expect(checkTargetUrl(fileUrl(policy.rootDir, 'demo-site/index.html'), policy)).toMatchObject({ allowed: true, ownSite: true });
  });

  it('falls back to the defaults when ownOrigins is not a string list', () => {
    expect(loadOriginPolicy(tempProject({ ...DEFAULT_ORIGIN_POLICY, ownOrigins: 'http://localhost:4000' }), {})).toMatchObject(
      DEFAULT_ORIGIN_POLICY
    );
  });

  it('accepts an older policy file without ownOrigins', () => {
    const { ownOrigins, ...older } = DEFAULT_ORIGIN_POLICY;
    expect(ownOrigins).toEqual([]);
    expect(loadOriginPolicy(tempProject(older), {}).ownOrigins).toEqual([]);
  });
});
