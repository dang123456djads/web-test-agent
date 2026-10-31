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

const VARIANT_KEYWORDS: Record<TestVariant, string[]> = {
  empty: ['empty', 'blank', 'bo trong', 'de trong', 'o trong'],
  negative: ['negative', 'invalid', 'wrong', 'fail', 'error', 'sai', 'khong hop le', 'that bai', 'loi', 'am tinh'],
  positive: ['positive', 'valid', 'success', 'happy', 'hop le', 'thanh cong', 'duong tinh'],
};

const ALL_KEYWORDS = ['all', 'full', 'everything', 'toan bo', 'tat ca', 'toan trang', 'day du', 'moi chuc nang'];

/** Markers in a scenario id/name that make it a negative (or empty-input) case */
const NEGATIVE_MARKERS = ['wrong', 'invalid', 'empty', 'prefix', 'fail', 'sai', 'that bai', 'bo trong'];
const EMPTY_MARKERS = ['empty', 'bo trong'];

/** Hand-written scenario files that make up the dashboard's test library */
export const LIBRARY_FILES = [
  'experiments/defects/reference-suite.json',
  'experiments/external-scenarios',
];

export interface ParsedCommand {
  normalized: string;
  topics: TestTopic[];
  variants: TestVariant[];
  wantsAll: boolean;
}

export interface LibraryEntry {
  scenario: ExperimentScenario;
  topics: TestTopic[];
  negative: boolean;
  empty: boolean;
}

export type TestPlan =
  | { source: 'library'; command: ParsedCommand; scenarios: ExperimentScenario[]; reason: string }
  | { source: 'generate'; command: ParsedCommand; scenarios: []; reason: string };

/** Whole-word / whole-phrase match on normalized text */
function hasPhrase(text: string, phrase: string): boolean {
  return ` ${text} `.includes(` ${phrase} `);
}

function matchAny(text: string, phrases: string[]): boolean {
  return phrases.some((p) => hasPhrase(text, p));
}

export function parseCommand(raw: string): ParsedCommand {
  const normalized = normalizeLabel(raw);
  const topics = (Object.keys(TOPIC_KEYWORDS) as TestTopic[]).filter((t) => matchAny(normalized, TOPIC_KEYWORDS[t]));
  // "empty" also counts as negative; "positive" only when no negative wording is present
  const variants = (Object.keys(VARIANT_KEYWORDS) as TestVariant[]).filter((v) =>
    matchAny(normalized, VARIANT_KEYWORDS[v])
  );
  const hasNegative = variants.includes('negative') || variants.includes('empty');
  return {
    normalized,
    topics,
    variants: hasNegative ? variants.filter((v) => v !== 'positive') : variants,
    wantsAll: matchAny(normalized, ALL_KEYWORDS),
  };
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

function variantFilter(entry: LibraryEntry, variants: TestVariant[]): boolean {
  if (variants.length === 0) return true;
  if (variants.includes('positive')) return !entry.negative;
  if (variants.includes('empty') && !variants.includes('negative')) return entry.empty;
  return entry.negative;
}

/**
 * Choose the test cases for a command on a page. Pure (no browser, no LLM),
 * so the dashboard can preview the plan before running.
 */
export function planFromLibrary(rawCommand: string, url: string, library: LibraryEntry[]): TestPlan {
  const command = parseCommand(rawCommand);
  const key = pageKey(url);
  const onPage = library.filter((e) => pageKey(e.scenario.testCase.startUrl) === key);

  // Exact scenario id (older dashboard runs sent the id as the objective)
  const exact = onPage.find((e) => e.scenario.id.toLowerCase() === rawCommand.trim().toLowerCase());
  if (exact) {
    return { source: 'library', command, scenarios: [exact.scenario], reason: `Scenario id "${exact.scenario.id}"` };
  }

  if (onPage.length === 0) {
    return { source: 'generate', command, scenarios: [], reason: 'No hand-written tests for this page' };
  }

  if (command.topics.length === 0 && !command.wantsAll) {
    return { source: 'generate', command, scenarios: [], reason: 'Command names no known feature of this page' };
  }

  const inTopic = command.topics.length === 0 ? onPage : onPage.filter((e) => e.topics.some((t) => command.topics.includes(t)));
  const selected = inTopic.filter((e) => variantFilter(e, command.variants));
  if (selected.length === 0) {
    return { source: 'generate', command, scenarios: [], reason: 'No hand-written test matches this feature and case type' };
  }

  const what = command.topics.length > 0 ? command.topics.join(', ') : 'all features';
  const variant = command.variants.length > 0 ? ` (${command.variants.join(', ')})` : '';
  return {
    source: 'library',
    command,
    scenarios: selected.map((e) => e.scenario),
    reason: `${selected.length} hand-written test(s) for ${what}${variant}`,
  };
}
