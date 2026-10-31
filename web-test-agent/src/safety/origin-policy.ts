import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { getLogger } from '../logger';

// ============================================================
// Origin Policy – web-test-agent / src/safety/origin-policy.ts
// Which targets the dashboard may test. Defaults: the project's own
// demo site from disk, localhost / 127.0.0.1 on any port, and
// practicetestautomation.com. Extra origins come from
// docs/origin-allowlist.json and the DASHBOARD_EXTRA_ORIGINS variable
// (comma separated); nothing else in the environment is read.
//
// Any other origin is rejected unless the request asks for it
// (allowExternal) AND the policy file sets allowExternalOverride.
//
// "Own sites" (the only targets whose network may write) are files under
// allowedFileDirs and allowed origins also listed in ownOrigins.
// ownOrigins never widens the allowlist.
// ============================================================

const log = getLogger('origin-policy');

export const ORIGIN_POLICY_FILE = 'docs/origin-allowlist.json';
export const EXTRA_ORIGINS_ENV = 'DASHBOARD_EXTRA_ORIGINS';

export interface OriginPolicy {
  /** Project-relative folders whose file:// pages may be tested (the project's own site) */
  allowedFileDirs: string[];
  /** Origins such as "https://example.com"; a ":*" port allows any port */
  allowedOrigins: string[];
  /**
   * Allowed origins that are the project's own sites (e.g. "http://localhost:4000"), so tests may
   * write there (readOnlyNetwork off). Only marks origins; an origin must also be in allowedOrigins.
   */
  ownOrigins: string[];
  /** Whether a request may pass allowExternal: true to test any other http(s) origin */
  allowExternalOverride: boolean;
}

export const DEFAULT_ORIGIN_POLICY: OriginPolicy = {
  allowedFileDirs: ['demo-site'],
  allowedOrigins: [
    'http://localhost:*',
    'https://localhost:*',
    'http://127.0.0.1:*',
    'https://127.0.0.1:*',
    'https://practicetestautomation.com',
  ],
  ownOrigins: [],
  allowExternalOverride: false,
};

export interface LoadedOriginPolicy extends OriginPolicy {
  rootDir: string;
}

export interface OriginDecision {
  allowed: boolean;
  /** URL as it will be opened (scheme added when missing) */
  url: string;
  origin: string;
  /** One of the project's own sites (demo-site file or ownOrigins): the only targets whose network may write */
  ownSite: boolean;
  /** Allowed only because of allowExternal + allowExternalOverride */
  viaOverride: boolean;
  /** Why the URL is rejected; shown to the user as is */
  message?: string;
}

/** Same rule the dashboard always used: no scheme means https */
export function normalizeTargetUrl(url: string): string {
  const trimmed = url.trim();
  return /^(https?|file):\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function asStringList(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((v) => typeof v === 'string') ? (value as string[]) : null;
}

/**
 * Policy from docs/origin-allowlist.json (defaults when the file is missing;
 * defaults plus a warning when it is invalid) plus DASHBOARD_EXTRA_ORIGINS.
 */
export function loadOriginPolicy(
  rootDir: string = process.cwd(),
  env: Record<string, string | undefined> = process.env
): LoadedOriginPolicy {
  let policy: OriginPolicy = { ...DEFAULT_ORIGIN_POLICY };
  const file = path.resolve(rootDir, ORIGIN_POLICY_FILE);
  if (fs.existsSync(file)) {
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf-8'));
      const dirs = asStringList(raw.allowedFileDirs);
      const origins = asStringList(raw.allowedOrigins);
      const own = raw.ownOrigins === undefined ? [] : asStringList(raw.ownOrigins);
      if (!dirs || !origins || !own || (raw.allowExternalOverride !== undefined && typeof raw.allowExternalOverride !== 'boolean')) {
        throw new Error(
          'expected allowedFileDirs: string[], allowedOrigins: string[], ownOrigins?: string[], allowExternalOverride: boolean'
        );
      }
      policy = {
        allowedFileDirs: dirs,
        allowedOrigins: origins,
        ownOrigins: own,
        allowExternalOverride: raw.allowExternalOverride === true,
      };
    } catch (err) {
      log.warn({ event: 'origin_policy_invalid', file, error: String(err) }, 'Invalid origin allowlist; using the defaults');
    }
  }
  const extra = (env[EXTRA_ORIGINS_ENV] ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return { ...policy, allowedOrigins: [...policy.allowedOrigins, ...extra], rootDir };
}

/** "https://host" or "http://host:*" against a URL; default ports count as written */
function originMatches(pattern: string, url: URL): boolean {
  const m = /^(https?):\/\/([^/:]+)(?::(\d+|\*))?\/?$/i.exec(pattern.trim());
  if (!m) return false;
  const [, scheme, host, port] = m;
  if (`${scheme.toLowerCase()}:` !== url.protocol || host.toLowerCase() !== url.hostname.toLowerCase()) return false;
  if (port === '*') return true;
  const defaultPort = url.protocol === 'https:' ? '443' : '80';
  return (port ?? defaultPort) === (url.port || defaultPort);
}

function isInside(file: string, dir: string): boolean {
  const rel = path.relative(dir, file);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Whether `url` is a file:// page under one of the allowed folders */
function isAllowedFile(parsed: URL, policy: LoadedOriginPolicy): boolean {
  let file: string;
  try {
    file = fileURLToPath(parsed);
  } catch {
    return false;
  }
  const norm = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p);
  return policy.allowedFileDirs.some((d) => isInside(norm(path.resolve(file)), norm(path.resolve(policy.rootDir, d))));
}

/**
 * Whether `url` is one of the project's own sites: a file under allowedFileDirs, or an origin
 * in ownOrigins that is also allowed (ownOrigins alone never makes a site testable).
 */
export function isOwnSite(url: string, policy: LoadedOriginPolicy): boolean {
  let parsed: URL;
  try {
    parsed = new URL(normalizeTargetUrl(url));
  } catch {
    return false;
  }
  if (parsed.protocol === 'file:') return isAllowedFile(parsed, policy);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  return policy.ownOrigins.some((p) => originMatches(p, parsed)) && policy.allowedOrigins.some((p) => originMatches(p, parsed));
}

/** Decide whether the dashboard may run tests against `rawUrl` */
export function checkTargetUrl(
  rawUrl: string,
  policy: LoadedOriginPolicy,
  options: { allowExternal?: boolean } = {}
): OriginDecision {
  const url = normalizeTargetUrl(rawUrl);
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { allowed: false, url, origin: url, ownSite: false, viaOverride: false, message: `URL rejected: "${rawUrl}" is not a valid URL.` };
  }

  if (parsed.protocol === 'file:') {
    const ownSite = isAllowedFile(parsed, policy);
    return ownSite
      ? { allowed: true, url, origin: 'file://', ownSite, viaOverride: false }
      : {
          allowed: false,
          url,
          origin: 'file://',
          ownSite,
          viaOverride: false,
          message:
            `URL rejected: local file ${decodeURIComponent(parsed.pathname)} is outside the allowed folders ` +
            `(${policy.allowedFileDirs.join(', ')}). Only the project's own demo site can be tested from disk.`,
        };
  }

  const origin = parsed.origin;
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { allowed: false, url, origin, ownSite: false, viaOverride: false, message: `URL rejected: only http, https and file URLs can be tested.` };
  }
  if (policy.allowedOrigins.some((p) => originMatches(p, parsed))) {
    return { allowed: true, url, origin, ownSite: isOwnSite(url, policy), viaOverride: false };
  }
  if (options.allowExternal && policy.allowExternalOverride) {
    return { allowed: true, url, origin, ownSite: false, viaOverride: true };
  }

  const base =
    `URL rejected: origin ${origin} is not on the dashboard allowlist (${ORIGIN_POLICY_FILE}). ` +
    `Add it to allowedOrigins there, or to the ${EXTRA_ORIGINS_ENV} environment variable, to test it.`;
  const overrideNote = options.allowExternal
    ? ` allowExternal was requested, but allowExternalOverride is false in ${ORIGIN_POLICY_FILE}.`
    : '';
  return { allowed: false, url, origin, ownSite: false, viaOverride: false, message: base + overrideNote };
}
