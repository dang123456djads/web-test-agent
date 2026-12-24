import * as path from 'path';
import { ScenarioLoader } from '../experiment/scenario-loader';
import { ExperimentScenario } from '../experiment/types';
import { normalizeLabel } from '../safety/action-classifier';

// ============================================================
// Command Planner – web-test-agent / src/server/command-planner.ts
// Turns a free-text test command from the dashboard ("kiểm thử trang
// Login", "test logout", "sai mật khẩu"…) into the test cases to run.
//
// Library first: hand-written, validated scenarios whose page matches the
// target URL, selected by topic keywords (VI + EN, diacritics ignored).
// When the command names no known topic, or the page has no library, the
// runner falls back to LLM generation (RQ1 requirement generator).
//
// Modes: 'auto' (library, else LLM), 'library' (never the LLM) and
// 'generate' (always the LLM, library ignored) so RQ1 measurements can
// keep the two paths apart.
// ============================================================

export type TestTopic = 'login' | 'logout' | 'counter' | 'role' | 'navigation';
export type TestVariant = 'positive' | 'negative' | 'empty';

/** Keywords per topic, already normalized (lowercase, no diacritics) */
const TOPIC_KEYWORDS: Record<TestTopic, string[]> = {
  login: ['login', 'log in', 'signin', 'sign in', 'dang nhap'],
  logout: ['logout', 'log out', 'signout', 'sign out', 'dang xuat', 'thoat'],
  counter: ['counter', 'bo dem', 'dem so', 'tang giam'],
  role: ['role', 'vai tro', 'phan quyen', 'quyen'],
  navigation: ['nav', 'navigation', 'dieu huong', 'menu', 'about', 'gioi thieu', 'profile', 'ho so', 'settings', 'cai dat'],
};

export type PlanMode = 'auto' | 'library' | 'generate';
export const PLAN_MODES: readonly PlanMode[] = ['auto', 'library', 'generate'];

/**
 * Features a user may name that no hand-written test covers yet. Named in a
 * command they are reported as uncovered instead of being dropped silently.
 */
const OTHER_FEATURE_KEYWORDS: Record<string, string[]> = {
  register: ['register', 'registration', 'sign up', 'signup', 'dang ky', 'tao tai khoan'],
  'forgot password': ['forgot password', 'reset password', 'quen mat khau', 'dat lai mat khau'],
  cart: ['cart', 'basket', 'gio hang'],
  checkout: ['checkout', 'check out', 'dat hang'],
  payment: ['payment', 'pay', 'thanh toan'],
  search: ['search', 'tim kiem'],
  'contact form': ['contact', 'lien he'],
  upload: ['upload', 'tai len'],
};

const VARIANT_KEYWORDS: Record<TestVariant, string[]> = {
  empty: ['empty', 'blank', 'bo trong', 'de trong', 'o trong'],
  negative: [
    'negative', 'invalid', 'wrong', 'incorrect', 'fail', 'error', 'unsuccessful',
    'sai', 'khong hop le', 'khong dung', 'khong thanh cong', 'that bai', 'loi', 'am tinh',
  ],
  // Bare "dung" is not here: without diacritics "đúng" (correct) and "dùng" (use) look alike
  positive: [
    'positive', 'valid', 'correct', 'success', 'successful', 'happy', 'hop le', 'thanh cong', 'duong tinh',
    'tai khoan dung', 'mat khau dung', 'thong tin dung',
  ],
};

/** Positive phrases that only count when typed with diacritics ("dùng tài khoản" means "use the account") */
const POSITIVE_DIACRITIC_PHRASES = ['đúng tài khoản', 'đúng mật khẩu', 'đăng nhập đúng'];

const ALL_KEYWORDS = ['all', 'full', 'everything', 'toan bo', 'tat ca', 'toan trang', 'day du', 'moi chuc nang'];

/** Markers in a scenario id/name that make it a negative (or empty-input) case */
const NEGATIVE_MARKERS = ['wrong', 'invalid', 'empty', 'prefix', 'fail', 'sai', 'that bai', 'bo trong'];
const EMPTY_MARKERS = ['empty', 'bo trong'];

/** Hand-written scenario files that make up the dashboard's test library */
export const LIBRARY_FILES = [
  'experiments/defects/reference-suite.json',
  'experiments/external-scenarios',
];

/** Features named together in a command, with the case types written for them */
export interface CommandPart {
  topics: TestTopic[];
  otherFeatures: string[];
  variants: TestVariant[];
}

export interface ParsedCommand {
  normalized: string;
  /** The command split at its features: "đăng nhập sai, đăng xuất" asks for failing cases of login only */
  parts: CommandPart[];
  topics: TestTopic[];
  /** Named features outside TestTopic (cart, register, …) */
  otherFeatures: string[];
  variants: TestVariant[];
  wantsAll: boolean;
}

export interface LibraryEntry {
  scenario: ExperimentScenario;
  topics: TestTopic[];
  negative: boolean;
  empty: boolean;
}

export interface TestPlan {
  /** Where the tests come from; a 'library' plan may be empty in library-only mode */
  source: 'library' | 'generate';
  mode: PlanMode;
  command: ParsedCommand;
  scenarios: ExperimentScenario[];
  reason: string;
  /** Features named in the command that the page's library has no test for */
  uncoveredTerms: string[];
  /** Library tests run, but some named features (uncoveredTerms) are not tested */
  partial: boolean;
}

export interface PlanOptions {
  mode?: PlanMode;
}

/** Whole-word / whole-phrase match on normalized text */
function hasPhrase(text: string, phrase: string): boolean {
  return ` ${text} `.includes(` ${phrase} `);
}

function matchAny(text: string, phrases: string[]): boolean {
  return phrases.some((p) => hasPhrase(text, p));
}

/** Remove every occurrence of the phrases, so "khong hop le" no longer contains "hop le" */
function withoutPhrases(text: string, phrases: string[]): string {
  let out = ` ${text} `;
  for (const p of phrases) out = out.split(` ${p} `).join(' | ');
  return out.trim();
}

/** Punctuation and joining words between the parts of a command */
const PART_SEPARATOR = /[,;:&\n]+|\.(?=\s|$)|(?<=\s)(?:và|va|and|rồi|roi|then|sau đó|sau do)(?=\s)/i;

const union = <T>(a: T[], b: T[]): T[] => [...new Set([...a, ...b])];

/**
 * Case types belong to the features they are written with. A piece without a
 * feature ("sai username") continues the feature before it; before any feature
 * ("các ca sai: …") it applies to every feature that has no case type of its own.
 */
function splitParts(raw: string): CommandPart[] {
  const parts: CommandPart[] = [];
  let leading: TestVariant[] = [];
  for (const piece of raw.normalize('NFC').split(PART_SEPARATOR)) {
    const { topics, otherFeatures, variants } = readWords(piece);
    const last = parts[parts.length - 1];
    if (topics.length > 0 || otherFeatures.length > 0) parts.push({ topics, otherFeatures, variants });
    else if (last) last.variants = union(last.variants, variants);
    else leading = union(leading, variants);
  }
  return parts.map((p) => (p.variants.length > 0 ? p : { ...p, variants: leading }));
}

export function parseCommand(raw: string): ParsedCommand {
  return { ...readWords(raw), parts: splitParts(raw) };
}

function readWords(raw: string): Omit<ParsedCommand, 'parts'> {
  // Punctuation separates words too: "login: tài khoản đúng, sai username"
  const normalized = normalizeLabel(raw).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const topics = (Object.keys(TOPIC_KEYWORDS) as TestTopic[]).filter((t) => matchAny(normalized, TOPIC_KEYWORDS[t]));
  const otherFeatures = Object.keys(OTHER_FEATURE_KEYWORDS).filter((f) => matchAny(normalized, OTHER_FEATURE_KEYWORDS[f]));

  const empty = matchAny(normalized, VARIANT_KEYWORDS.empty);
  const negative = matchAny(normalized, VARIANT_KEYWORDS.negative);
  // Positive wording counts outside negative phrases; with negative wording too, the plan takes the union
  const positiveText = withoutPhrases(normalized, [...VARIANT_KEYWORDS.negative, ...VARIANT_KEYWORDS.empty]);
  const rawLower = raw.normalize('NFC').toLowerCase();
  const positive =
    matchAny(positiveText, VARIANT_KEYWORDS.positive) || POSITIVE_DIACRITIC_PHRASES.some((p) => rawLower.includes(p));

  const variants: TestVariant[] = [];
  if (empty) variants.push('empty');
  if (negative) variants.push('negative');
  if (positive) variants.push('positive');
  return { normalized, topics, otherFeatures, variants, wantsAll: matchAny(normalized, ALL_KEYWORDS) };
}

/** Comparable key for "same page": file paths case-insensitively, web URLs by origin + path */
export function pageKey(url: string): string {
  try {
    const u = new URL(url.trim());
    if (u.protocol === 'file:') return `file:${decodeURIComponent(u.pathname).toLowerCase().replace(/\/+$/, '')}`;
    return `${u.origin}${u.pathname.replace(/\/+$/, '')}`.toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
}

/**
 * Topics of a library scenario: from its id first (names such as
 * "Đăng xuất quay về trang Login" mention other features), else its name.
 */
export function describeScenario(scenario: ExperimentScenario): LibraryEntry {
  const id = normalizeLabel(scenario.id);
  const name = normalizeLabel(scenario.testCase.name);
  const topicsOf = (text: string) =>
    (Object.keys(TOPIC_KEYWORDS) as TestTopic[]).filter((t) => matchAny(text, TOPIC_KEYWORDS[t]));
  const topics = topicsOf(id).length > 0 ? topicsOf(id) : topicsOf(name);
  const text = `${id} ${name}`;
  return {
    scenario,
    topics,
    negative: matchAny(text, NEGATIVE_MARKERS),
    empty: matchAny(text, EMPTY_MARKERS),
  };
}

export function loadLibrary(rootDir: string = process.cwd()): LibraryEntry[] {
  const entries: LibraryEntry[] = [];
  for (const rel of LIBRARY_FILES) {
    try {
      for (const s of ScenarioLoader.loadFromPath(path.resolve(rootDir, rel))) {
        // Mutation scenarios need an injected UI change; not runnable as plain tests
        if (s.mutation) continue;
        entries.push(describeScenario(s));
      }
    } catch {
      // A missing library file only narrows the library
    }
  }
  return entries;
}

/** Case types asked for each named topic; empty = every test of the topic */
function variantsByTopic(parts: CommandPart[]): Map<TestTopic, TestVariant[]> {
  const asked = new Map<TestTopic, TestVariant[]>();
  for (const part of parts) {
    for (const topic of part.topics) {
      const before = asked.get(topic);
      const all = part.variants.length === 0 || before?.length === 0;
      asked.set(topic, all ? [] : union(before ?? [], part.variants));
    }
  }
  return asked;
}

/** Union of the requested case types; no case type = every test of the topic */
function variantFilter(entry: LibraryEntry, variants: TestVariant[]): boolean {
  if (variants.length === 0) return true;
  return (
    (variants.includes('positive') && !entry.negative) ||
    (variants.includes('negative') && entry.negative) ||
    (variants.includes('empty') && entry.empty)
  );
}

/**
 * Choose the test cases for a command on a page. Pure (no browser, no LLM),
 * so the dashboard can preview the plan before running.
 */
export function planFromLibrary(
  rawCommand: string,
  url: string,
  library: LibraryEntry[],
  options: PlanOptions = {}
): TestPlan {
  const mode = options.mode ?? 'auto';
  const command = parseCommand(rawCommand);
  const plan = (
    source: TestPlan['source'],
    reason: string,
    scenarios: ExperimentScenario[] = [],
    uncoveredTerms: string[] = []
  ): TestPlan => ({
    source,
    mode,
    command,
    scenarios,
    reason,
    uncoveredTerms,
    partial: source === 'library' && scenarios.length > 0 && uncoveredTerms.length > 0,
  });

  if (mode === 'generate') {
    return plan('generate', 'Generate mode: the LLM writes the tests, the hand-written library is not used');
  }

  // Nothing left to try in library-only mode: an empty plan that says why
  const fallback = (reason: string, uncovered: string[]): TestPlan =>
    mode === 'library'
      ? plan('library', `${reason}; library-only mode does not call the LLM`, [], uncovered)
      : plan('generate', reason, [], uncovered);

  const key = pageKey(url);
  const onPage = library.filter((e) => pageKey(e.scenario.testCase.startUrl) === key);
  const coveredTopics = new Set(onPage.flatMap((e) => e.topics));
  const asked = variantsByTopic(command.parts);
  // Case types a covered topic has no test for, e.g. "logout (negative)"
  const missingCases = [...asked].flatMap(([topic, variants]) => {
    const tests = onPage.filter((e) => e.topics.includes(topic));
    return tests.length === 0 ? [] : variants.filter((v) => !tests.some((e) => variantFilter(e, [v]))).map((v) => `${topic} (${v})`);
  });
  const uncoveredTerms = [...command.topics.filter((t) => !coveredTopics.has(t)), ...missingCases, ...command.otherFeatures];

  // Exact scenario id (older dashboard runs sent the id as the objective)
  const exact = onPage.find((e) => e.scenario.id.toLowerCase() === rawCommand.trim().toLowerCase());
  if (exact) {
    return plan('library', `Scenario id "${exact.scenario.id}"`, [exact.scenario]);
  }

  if (onPage.length === 0) {
    return fallback('No hand-written tests for this page', uncoveredTerms);
  }

  const topics = command.topics.filter((t) => coveredTopics.has(t));
  if (topics.length === 0 && !command.wantsAll) {
    return fallback(
      uncoveredTerms.length > 0
        ? `No hand-written test for ${uncoveredTerms.join(', ')} on this page`
        : 'Command names no known feature of this page',
      uncoveredTerms
    );
  }

  const selected = onPage.filter((e) =>
    topics.length === 0
      ? variantFilter(e, command.variants)
      : topics.some((t) => e.topics.includes(t) && variantFilter(e, asked.get(t) ?? []))
  );
  if (selected.length === 0) {
    return fallback('No hand-written test matches this feature and case type', uncoveredTerms);
  }

  const withCases = (name: string, variants: TestVariant[]): string => (variants.length > 0 ? `${name} (${variants.join(', ')})` : name);
  const what =
    topics.length > 0 ? topics.map((t) => withCases(t, asked.get(t) ?? [])).join(', ') : withCases('all features', command.variants);
  const missing = uncoveredTerms.length > 0 ? `; not covered: ${uncoveredTerms.join(', ')}` : '';
  return plan(
    'library',
    `${selected.length} hand-written test(s) for ${what}${missing}`,
    selected.map((e) => e.scenario),
    uncoveredTerms
  );
}
