import * as path from 'path';
import { pathToFileURL } from 'url';

// ============================================================
// Project paths – web-test-agent / src/experiment/project-paths.ts
// Scenario files write "{{DEMO_SITE}}" instead of an absolute file URL;
// the loader resolves it against this checkout's demo-site folder, so the
// library works from any directory.
// ============================================================

/** web-test-agent/ (this file lives in src/experiment, or dist/experiment when built) */
export const PROJECT_ROOT = path.resolve(__dirname, '../..');

export const DEMO_SITE_PLACEHOLDER = '{{DEMO_SITE}}';

/** file:// URL of the demo-site folder, without a trailing slash */
export function demoSiteBaseUrl(rootDir: string = PROJECT_ROOT): string {
  return pathToFileURL(path.join(rootDir, 'demo-site')).href.replace(/\/+$/, '');
}

/** The demo site's start page in this checkout */
export const DEMO_SITE_URL = `${demoSiteBaseUrl()}/index.html`;

/** Replace "{{DEMO_SITE}}" in every string of a parsed JSON value */
export function resolveScenarioPlaceholders<T>(value: T, rootDir: string = PROJECT_ROOT): T {
  const base = demoSiteBaseUrl(rootDir);
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return v.split(DEMO_SITE_PLACEHOLDER).join(base);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  return walk(value) as T;
}
