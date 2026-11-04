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
  feature: string;
  startUrl: string;
  requirement: string;
  testData: string;
  expectedOutcomes: string[];
  notes?: string;
  verification?: SpecVerification[];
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

function assertSpec(s: any, file: string): asserts s is TestSpec {
  const need = ['specVersion', 'id', 'feature', 'startUrl', 'requirement', 'testData'];
  for (const k of need) {
    if (typeof s?.[k] !== 'string' || s[k].trim() === '') throw new Error(`${file}: missing or empty "${k}"`);
  }
  if (!Array.isArray(s.expectedOutcomes) || s.expectedOutcomes.length === 0 || !s.expectedOutcomes.every((o: unknown) => typeof o === 'string')) {
    throw new Error(`${file}: "expectedOutcomes" must be a non-empty list of strings`);
  }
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
    const spec = resolveScenarioPlaceholders(JSON.parse(content));
    assertSpec(spec, file);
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

/** "valid: user / pass" -> credentials, for the checker's login step */
export function validCredentials(testData: string): { email: string; password: string } {
  const m = /valid:\s*(\S+)\s*\/\s*(\S+)/.exec(testData);
  if (!m) throw new Error(`testData has no "valid: <email> / <password>" entry: ${testData}`);
  return { email: m[1], password: m[2] };
}
