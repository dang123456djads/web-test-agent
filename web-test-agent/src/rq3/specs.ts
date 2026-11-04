import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { PROJECT_ROOT, resolveScenarioPlaceholders } from '../experiment/project-paths';

// ============================================================
// RQ3 specifications – web-test-agent / src/rq3/specs.ts
// Frozen per-feature specs (experiments/specs/<site>/*.json, see the
// README there): requirement + testData + expectedOutcomes are what the
// generator sees; `verification` is only for check-specs (clean-build
// oracle check) and never reaches the generator.
// ============================================================

export type SpecAction =
  | { fill: string; value: string }
  | { click: string }
  | { select: string; value: string }
  | { press: string; key?: string };

export type SpecCheck =
  | { type: 'hash' | 'hash_not'; expected: string }
  | { type: 'visible' | 'hidden'; target: string }
  | { type: 'text' | 'text_contains' | 'value'; target: string; expected: string };

export interface SpecVerification {
  /** Index into expectedOutcomes */
  outcome: number;
  /** Log in with the spec's valid test data first */
  login?: boolean;
  actions: SpecAction[];
  checks: SpecCheck[];
}

export interface TestSpec {
  specVersion: string;
  id: string;
  /** Optional in minimal sets (e.g. the vague set) */
  feature?: string;
  /** Filled with the set's default start page when a file has none */
  startUrl: string;
  requirement: string;
  testData: string;
  /** Lines of EXPECTED OUTCOMES; a file may give "" (none), loaded as [] */
  expectedOutcomes: string[];
  notes?: string;
  verification?: SpecVerification[];
  /** Required in the independent set */
  authorship?: SpecAuthorship;
}

export type SpecSetName = 'detailed' | 'vague' | 'independent';

/** Root of the spec set folders */
export const SPECS_ROOT = path.join(PROJECT_ROOT, 'experiments', 'specs');

/** The spec sets of the demo site; each one is a folder with a single specVersion (independent: not written yet) */
export const SPEC_SETS: Readonly<Record<SpecSetName, string>> = {
  detailed: path.join(SPECS_ROOT, 'demo-site'),
  vague: path.join(SPECS_ROOT, 'demo-site-vague'),
  independent: path.join(SPECS_ROOT, 'demo-site-independent'),
};

/** Who wrote a spec and what they had seen (required in the independent set, INDEPENDENT-SPEC-TEMPLATE.md) */
export interface SpecAuthorship {
  author: string;
  date: string;
  hasSeenDefectCatalog: boolean;
  hasSeenReferenceSuite?: boolean;
  hasSeenOtherSpecSets?: boolean;
  howTheSiteWasUsed?: string;
}

/** Throws unless the spec carries authorship.author, authorship.date and authorship.hasSeenDefectCatalog */
export function assertAuthorship(spec: TestSpec, file: string): void {
  const a = spec.authorship as Partial<SpecAuthorship> | undefined;
  const missing = [
    typeof a?.author === 'string' && a.author.trim() !== '' ? null : 'author',
    typeof a?.date === 'string' && a.date.trim() !== '' ? null : 'date',
    typeof a?.hasSeenDefectCatalog === 'boolean' ? null : 'hasSeenDefectCatalog',
  ].filter(Boolean);
  if (missing.length > 0) {
    throw new Error(
      `${file}: missing authorship field(s) ${missing.join(', ')}; every file of the independent set needs ` +
        `"authorship": { "author", "date", "hasSeenDefectCatalog" } (see experiments/specs/INDEPENDENT-SPEC-TEMPLATE.md)`
    );
  }
}

export interface LoadedSpec {
  spec: TestSpec;
  file: string;
  /** sha256 of the file content with LF line endings (before placeholder resolution), same in every checkout */
  hash: string;
}

/** Content hash that does not depend on Git's line-ending conversion */
export function specHash(content: string): string {
  return createHash('sha256').update(content.replace(/\r\n/g, '\n'), 'utf-8').digest('hex');
}

export const DEFAULT_SPEC_DIR = path.join(PROJECT_ROOT, 'experiments', 'specs', 'demo-site');

/** Default start page of a spec file without startUrl */
export const DEFAULT_START_URL = '{{DEMO_SITE}}/index.html';

function normalizeSpec(s: any, file: string): TestSpec {
  for (const k of ['specVersion', 'id', 'requirement']) {
    if (typeof s?.[k] !== 'string' || s[k].trim() === '') throw new Error(`${file}: missing or empty "${k}"`);
  }
  if (s.testData !== undefined && typeof s.testData !== 'string') throw new Error(`${file}: "testData" must be a string`);
  for (const k of ['feature', 'startUrl']) {
    if (s[k] !== undefined && (typeof s[k] !== 'string' || s[k].trim() === '')) throw new Error(`${file}: "${k}" must be a non-empty string when given`);
  }
  const eo = s.expectedOutcomes;
  let expectedOutcomes: string[];
  if (eo === '') expectedOutcomes = [];
  else if (Array.isArray(eo) && eo.length > 0 && eo.every((o: unknown) => typeof o === 'string' && o.trim() !== '')) expectedOutcomes = eo;
  else throw new Error(`${file}: "expectedOutcomes" must be "" (none) or a non-empty list of strings`);
  return { ...s, startUrl: s.startUrl ?? DEFAULT_START_URL, testData: s.testData ?? '', expectedOutcomes };
}

/** All specs of a folder, sorted by id; every file must share one specVersion */
export function loadSpecs(dir: string = DEFAULT_SPEC_DIR): LoadedSpec[] {
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  const specs = files.map((f) => {
    const file = path.join(dir, f);
    const content = fs.readFileSync(file, 'utf-8');
    const spec = resolveScenarioPlaceholders(normalizeSpec(JSON.parse(content), file));
    return { spec, file, hash: specHash(content) };
  });
  const versions = new Set(specs.map((s) => s.spec.specVersion));
  if (versions.size > 1) throw new Error(`${dir}: mixed specVersion values ${[...versions].join(', ')}`);
  const ids = specs.map((s) => s.spec.id);
  if (new Set(ids).size !== ids.length) throw new Error(`${dir}: duplicate spec ids`);
  return specs.sort((a, b) => a.spec.id.localeCompare(b.spec.id));
}

/** The text block the generator receives as EXPECTED OUTCOMES */
export function expectedOutcomesText(spec: TestSpec): string {
  return spec.expectedOutcomes.join('\n');
}

/** Credentials of the "valid: <email> / <password>" entry, or null when testData has none */
export function maybeCredentials(testData: string): { email: string; password: string } | null {
  try {
    return validCredentials(testData);
  } catch {
    return null;
  }
}

/** "valid: user / pass" -> credentials, for the checker's login step */
export function validCredentials(testData: string): { email: string; password: string } {
  const m = /valid:\s*(\S+)\s*\/\s*(\S+)/.exec(testData);
  if (!m) throw new Error(`testData has no "valid: <email> / <password>" entry: ${testData}`);
  return { email: m[1], password: m[2] };
}
