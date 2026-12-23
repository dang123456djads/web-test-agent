// ============================================================
// Site map model – web-test-agent / src/explorer/sitemap/model.ts
// Versioned output of the site-map crawl (crawler.ts): pages and in-page
// states, forms with their field constraints and a deterministic
// classification, links, buttons, headings, feedback containers, what was
// skipped and why, budgets used, requests made, and a coverage structure
// (elements discovered vs. elements exercised by tests).
// ============================================================

import type { SafetyReport } from '../../safety/safety-guard';

export const SITE_MAP_VERSION = 'sitemap-v1.0';

export type FormKind = 'login' | 'register' | 'search' | 'contact' | 'other';

export interface FieldInfo {
  /** CSS selector usable by the executor (#id, tag[name=…] or a form-relative path) */
  selector: string;
  tag: string;
  /** input type (text, email, password, number…), "textarea" or "select" */
  type: string;
  name: string | null;
  id: string | null;
  /** Visible label: <label for>, wrapping label, aria-label or aria-labelledby */
  label: string | null;
  placeholder: string | null;
  required: boolean;
  pattern: string | null;
  minLength: number | null;
  maxLength: number | null;
  min: string | null;
  max: string | null;
  step: string | null;
  /** <select> options (value + text); checkbox / radio value */
  options: Array<{ value: string; text: string }>;
  autocomplete: string | null;
  checked: boolean | null;
}

export interface ControlInfo {
  selector: string;
  tag: string;
  type: string | null;
  label: string;
  role: string | null;
  /** In a form and submits it */
  submitsForm: boolean;
  href: string | null;
}

export interface FormClassification {
  kind: FormKind;
  /** Rules that fired, in plain words */
  evidence: string[];
}

export interface FormInfo {
  /** Stable id: hash of url + selector + field signature */
  formId: string;
  stateId: string;
  url: string;
  selector: string;
  /** <form> element, or a group of fields without a <form> */
  isFormElement: boolean;
  name: string | null;
  action: string | null;
  method: string;
  fields: FieldInfo[];
  submit: ControlInfo | null;
  /** Visible text near the form (legend, heading before it) */
  heading: string | null;
  classification: FormClassification;
  /** Inputs that are not for a person (captcha, honeypot, invisible): never designed or filled. Absent in older maps */
  excludedFields?: ExcludedField[];
}

export interface ExcludedField {
  selector: string;
  name: string | null;
  /** Why it is not a user field, in Vietnamese */
  reason: string;
}

export interface LinkInfo {
  href: string;
  text: string;
  selector: string;
  sameOrigin: boolean;
  /** Same document, only the #hash differs */
  inPage: boolean;
}

export interface FeedbackInfo {
  selector: string;
  role: string | null;
  /** Visible text at the time the state was captured (may be empty) */
  text: string;
  visible: boolean;
}

/** An element that only displays a value (a counter, a total), by the rule of src/rq3/content-observer.ts */
export interface DisplayedValue {
  selector: string;
  tag: string;
  text: string;
}

export interface PageState {
  stateId: string;
  url: string;
  title: string;
  depth: number;
  /** How the crawler got here */
  via: { kind: 'start' | 'link' | 'click'; fromStateId: string | null; label: string | null; selector: string | null };
  headings: Array<{ level: number; text: string }>;
  links: LinkInfo[];
  buttons: ControlInfo[];
  formIds: string[];
  feedback: FeedbackInfo[];
  /** Displayed values visible in this state. Absent in older maps */
  displayed?: DisplayedValue[];
  /** Interactive elements visible in this state (for coverage) */
  elementCount: number;
}

export type SkipReason =
  | 'off_origin'
  | 'not_allowed_origin'
  | 'robots_disallow'
  | 'non_http_scheme'
  | 'dangerous_control'
  | 'form_submit_not_own_site'
  | 'download'
  | 'budget'
  | 'depth'
  | 'duplicate_state'
  | 'navigation_error'
  | 'blocked_by_guard';

export interface SkippedItem {
  kind: 'link' | 'control' | 'page';
  target: string;
  reason: SkipReason;
  /** Plain Vietnamese */
  detail: string;
  stateId: string | null;
}

export interface ExploreBudgets {
  maxPages: number;
  maxDepth: number;
  maxActions: number;
  maxSeconds: number;
  /** Polite delay before each navigation / click, ms */
  delayMs: number;
}

export interface CoverageElement {
  key: string;
  url: string;
  selector: string;
  kind: 'field' | 'button' | 'link';
  label: string;
}

export interface Coverage {
  elementsDiscovered: number;
  elementsExercised: number;
  ratio: number;
  discovered: CoverageElement[];
  /** Keys of discovered elements some test step touches */
  exercised: string[];
  /** Which tests were compared ("none" until computeCoverage is given tests) */
  testsCompared: string[];
}

export interface SiteMap {
  version: typeof SITE_MAP_VERSION;
  startUrl: string;
  origin: string;
  ownSite: boolean;
  readOnlyNetwork: boolean;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  budgets: ExploreBudgets;
  used: { pages: number; states: number; actions: number; maxDepthReached: number; seconds: number };
  stopReason: 'frontier_exhausted' | 'max_pages' | 'max_actions' | 'max_seconds' | 'guard_halted';
  requests: { total: number; byMethod: Record<string, number>; blocked: number; robotsTxt: 'not_applicable' | 'fetched' | 'absent' | 'error' };
  states: PageState[];
  forms: FormInfo[];
  skipped: SkippedItem[];
  duplicateStates: number;
  safety: SafetyReport;
  coverage: Coverage;
}

export type TargetRisk = 'dangerous' | 'needs-test-data' | 'needs-credentials';

export interface TestTarget {
  /** Stable id (hash of kind + reference) */
  id: string;
  kind: 'form' | 'field-rules' | 'navigation' | 'state-change' | 'page' | 'dangerous-control';
  /** Vietnamese requirement sentence, also the command routed to the test planner */
  requirement: string;
  refersTo: { stateId: string; url: string; formId: string | null; selector: string | null; label: string | null };
  risks: TargetRisk[];
  priority: 'high' | 'medium' | 'low';
  /** Why this target and priority, plain Vietnamese */
  rationale: string;
  /** Selected by default in the dashboard (never for dangerous targets) */
  suggested: boolean;
}
