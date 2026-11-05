import * as fs from 'fs';
import * as path from 'path';
import {
  AssertionRef,
  CatalogDefect,
  GeneratedScenario,
  GenerationUnit,
  InvalidUnit,
  MatrixData,
  RunRecord,
  ScenarioSet,
  StepRef,
} from './analyze';

// ============================================================
// RQ3 analysis inputs – web-test-agent / src/rq3/analyze-load.ts
// Reads stored files only (read-only): a defect-matrix JSON and a
// scenario folder in one of two layouts:
//   flat (the pilot):   <dir>/<scenarioId>.json + <scenarioId>.meta.json
//   generated-rq3:      <root>/<specVersion>/<specId>/r<n>/{_run.meta.json, <id>.json, <id>.meta.json}
//                       <root>/<specVersion>/_runs.jsonl
// ============================================================

const readJson = (file: string): any => JSON.parse(fs.readFileSync(file, 'utf-8'));
const isDir = (p: string) => fs.existsSync(p) && fs.statSync(p).isDirectory();
/** _runs.jsonl statuses of attempts that are not results (plan A5, A12): excluded and listed */
export const INVALID_STATUSES = new Set(['invalid_quota', 'invalid_api', 'invalid_truncated']);

export function loadMatrix(file: string, configuration = 'baseline'): MatrixData {
  const m = readJson(file);
  if (!Array.isArray(m.records) || !Array.isArray(m.catalog) || !Array.isArray(m.scenarioIds)) {
    throw new Error(`${file}: not a defect-matrix JSON (records, catalog and scenarioIds expected)`);
  }
  const catalog: CatalogDefect[] = m.catalog.map((d: any) => ({
    id: d.id,
    feature: d.feature,
    trigger: d.trigger,
    category: d.category,
    title: d.title,
    expectedBehavior: d.expectedBehavior,
    defectiveBehavior: d.defectiveBehavior,
  }));
  const records: RunRecord[] = m.records.map((r: any) => ({
    scenarioId: r.scenarioId,
    defectId: r.defectId ?? null,
    configuration: r.configuration,
    repeat: r.repeat,
    verdict: r.verdict,
    failureKind: r.failureKind ?? null,
    llmErrors: r.llmErrors ?? 0,
  }));
  const configs = [...new Set(records.map((r) => r.configuration))];
  if (!configs.includes(configuration)) throw new Error(`${file}: no records for configuration "${configuration}" (has: ${configs.join(', ')})`);
  const stored = Array.isArray(m.metrics) ? m.metrics.find((x: any) => x.configuration === configuration) : undefined;
  return { file, configuration, catalog, scenarioIds: m.scenarioIds, records, storedDetected: stored?.detectedDefects };
}

function stepsOf(raw: any[] | undefined, preferLocator: boolean): StepRef[] {
  return (raw ?? []).map((s: any, i: number) => ({
    order: typeof s.order === 'number' ? s.order : i + 1,
    actionId: s.action?.id,
    type: s.action?.type ?? '?',
    target: String((preferLocator ? s.locator : undefined) ?? s.action?.target_description ?? ''),
    ...(s.value ?? s.action?.value) !== undefined ? { value: String(s.value ?? s.action?.value) } : {},
  }));
}

function assertionsOf(raw: any[] | undefined): AssertionRef[] {
  return (raw ?? []).map((a: any) => ({ type: a.type, target: a.target ?? undefined, expected: a.expected ?? undefined }));
}

function parseRawScenarios(text: unknown): any[] | null {
  if (typeof text !== 'string' || text.trim() === '') return null;
  try {
    const cleaned = text.replace(/^```json\s*/m, '').replace(/^```\s*/m, '').replace(/\s*```$/m, '').trim();
    const parsed = JSON.parse(cleaned);
    return Array.isArray(parsed?.scenarios) ? parsed.scenarios : null;
  } catch {
    return null;
  }
}

const dateOf = (iso: unknown) => (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : null);
const signature = (name: unknown, steps: StepRef[]) => `${String(name ?? '')}|${steps.map((s) => `${s.type}:${s.target}`).join(',')}`;

// ─── Flat layout (pilot) ───────────────────────────────────────

export function loadFlatSet(dir: string): ScenarioSet {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && !f.endsWith('.meta.json')).sort();
  const notes: string[] = [
    'Flat folder: no spec / repeat structure. Each distinct raw generator answer (sidecar rawResponse) is one generation; spec ids are unknown ("flat").',
  ];
  type Saved = { scenarioId: string; testCase: any; meta: any };
  const groups = new Map<string, Saved[]>();
  for (const f of files) {
    const scenario = readJson(path.join(dir, f));
    const metaFile = path.join(dir, f.replace(/\.json$/, '.meta.json'));
    const meta = fs.existsSync(metaFile) ? readJson(metaFile) : {};
    const key = typeof meta.rawResponse === 'string' ? meta.rawResponse : `__no_raw__${f}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push({ scenarioId: scenario.id, testCase: scenario.testCase, meta });
  }
  const ordered = [...groups.entries()].sort((a, b) => {
    const t = (xs: Saved[]) => xs.map((x) => String(x.meta.generatedAt ?? x.testCase?.metadata?.generatedAt ?? '')).sort()[0];
    return t(a[1]).localeCompare(t(b[1]));
  });
  const units: GenerationUnit[] = ordered.map(([raw, saved], gi) => {
    const generation = gi + 1;
    const key = `flat/g${generation}`;
    const rawScenarios = parseRawScenarios(raw);
    const scenarios: GeneratedScenario[] = [];
    const used = new Set<string>();
    const savedSig = saved.map((s) => ({ s, sig: signature(s.testCase?.name, stepsOf(s.testCase?.steps, false)) }));
    if (rawScenarios) {
      rawScenarios.forEach((r, i) => {
        const steps = stepsOf(r.steps, false);
        const match = savedSig.find((x) => !used.has(x.s.scenarioId) && x.sig === signature(r.name, steps));
        if (match) {
          used.add(match.s.scenarioId);
          scenarios.push({
            key: match.s.scenarioId,
            scenarioId: match.s.scenarioId,
            accepted: true,
            category: r.category ?? null,
            steps: stepsOf(match.s.testCase?.steps, true),
            assertions: assertionsOf(match.s.testCase?.assertions),
            validationFlags: match.s.meta.validationFlags ?? [],
            oracleConfidence: match.s.meta.oracleConfidence ?? null,
            name: match.s.testCase?.name,
          });
        } else {
          scenarios.push({
            key: `${key}#${i}`,
            scenarioId: null,
            accepted: false,
            category: r.category ?? null,
            steps,
            assertions: assertionsOf(r.assertions),
            validationFlags: r.validationFlags ?? [],
            oracleConfidence: r.oracle_confidence ?? null,
            name: r.name,
          });
        }
      });
    }
    for (const x of savedSig) {
      if (used.has(x.s.scenarioId)) continue;
      // Saved but not found in the raw answer: count it as accepted with the category from its tags
      scenarios.push({
        key: x.s.scenarioId,
        scenarioId: x.s.scenarioId,
        accepted: true,
        category: x.s.testCase?.metadata?.tags?.[0] ?? null,
        steps: stepsOf(x.s.testCase?.steps, true),
        assertions: assertionsOf(x.s.testCase?.assertions),
        validationFlags: x.s.meta.validationFlags ?? [],
        oracleConfidence: x.s.meta.oracleConfidence ?? null,
        name: x.s.testCase?.name,
      });
    }
    const first = saved[0]?.meta ?? {};
    return {
      key,
      specId: 'flat',
      generation,
      status: 'completed' as const,
      servedModelVersion: first.modelVersion ?? first.model ?? null,
      date: dateOf(first.generatedAt),
      scenarios,
      rawMissing: rawScenarios === null,
    };
  });
  return { name: `flat:${path.basename(dir)}`, layout: 'flat', dir, expectedSpecIds: [], units, invalidUnits: [], notes };
}

// ─── generated-rq3 layout ─────────────────────────────────────

/** Spec ids of the spec folder whose files carry this specVersion (for completeness), or null */
export function specIdsForVersion(specVersion: string, specsRoot: string): string[] | null {
  if (!isDir(specsRoot)) return null;
  for (const d of fs.readdirSync(specsRoot)) {
    const dir = path.join(specsRoot, d);
    if (!isDir(dir)) continue;
    const ids: string[] = [];
    let matches = false;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
      try {
        const s = readJson(path.join(dir, f));
        if (s.specVersion === specVersion) {
          matches = true;
          ids.push(s.id);
        }
      } catch {
        // not a spec file
      }
    }
    if (matches) return ids.sort();
  }
  return null;
}

export function loadRq3Set(versionDir: string, specsRoot?: string): ScenarioSet {
  const specVersion = path.basename(versionDir);
  const notes: string[] = [];
  const units: GenerationUnit[] = [];
  const specDirs = fs.readdirSync(versionDir).filter((d) => isDir(path.join(versionDir, d))).sort();
  for (const specId of specDirs) {
    const repeatDirs = fs
      .readdirSync(path.join(versionDir, specId))
      .filter((d) => /^r\d+$/.test(d) && isDir(path.join(versionDir, specId, d)))
      .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
    for (const rd of repeatDirs) {
      const unitDir = path.join(versionDir, specId, rd);
      const metaFile = path.join(unitDir, '_run.meta.json');
      if (!fs.existsSync(metaFile)) {
        notes.push(`${specId}/${rd}: no _run.meta.json (unfinished unit, ignored)`);
        continue;
      }
      const meta = readJson(metaFile);
      if (meta.status !== 'completed' && meta.status !== 'generation_error') {
        notes.push(`${specId}/${rd}: status ${meta.status} (ignored)`);
        continue;
      }
      const verdicts: any[] = Array.isArray(meta.verdicts) ? meta.verdicts : [];
      const files = fs.readdirSync(unitDir);
      const sidecars = files.filter((f) => f.endsWith('.meta.json') && f !== '_run.meta.json');
      // Raw answer: the durable run record, else any sidecar (same answer for the whole call)
      let raw: any[] | null = null;
      if (meta.runRecordFile && fs.existsSync(meta.runRecordFile)) raw = parseRawScenarios(readJson(meta.runRecordFile).cleanedResponse);
      if (!raw && sidecars.length > 0) raw = parseRawScenarios(readJson(path.join(unitDir, sidecars[0])).rawResponse);
      const key = `${specVersion}/${specId}/${rd}`;
      const scenarios: GeneratedScenario[] = [];
      if (raw && raw.length !== verdicts.length) notes.push(`${key}: ${raw.length} raw scenarios but ${verdicts.length} verdicts; matched by position up to the shorter list`);
      const n = raw ? Math.max(raw.length, verdicts.length) : verdicts.length;
      for (let i = 0; i < n; i++) {
        const v = verdicts[i];
        const r = raw?.[i];
        const scenarioFile = v?.scenarioId ? path.join(unitDir, `${v.scenarioId}.json`) : null;
        const saved = scenarioFile && fs.existsSync(scenarioFile) ? readJson(scenarioFile) : null;
        const accepted = Boolean(v?.accepted && saved);
        scenarios.push({
          key: accepted ? v.scenarioId : `${key}#${i}`,
          scenarioId: accepted ? v.scenarioId : null,
          accepted,
          category: r?.category ?? null,
          steps: accepted ? stepsOf(saved.testCase?.steps, true) : stepsOf(r?.steps, false),
          assertions: accepted ? assertionsOf(saved.testCase?.assertions) : assertionsOf(r?.assertions),
          validationFlags: v?.validationFlags ?? r?.validationFlags ?? [],
          oracleConfidence: v?.oracleConfidence ?? r?.oracle_confidence ?? null,
          name: v?.name ?? r?.name,
        });
      }
      units.push({
        key,
        specId,
        generation: Number(rd.slice(1)),
        status: meta.status,
        servedModelVersion: meta.servedModelVersion ?? null,
        date: dateOf(meta.generatedAt),
        scenarios,
        rawMissing: raw === null && meta.status === 'completed',
      });
    }
  }
  // Invalid attempts (quota / API / truncated answer) without a finished unit for the same spec and repeat
  const invalidUnits: InvalidUnit[] = [];
  const log = path.join(versionDir, '_runs.jsonl');
  if (fs.existsSync(log)) {
    for (const line of fs.readFileSync(log, 'utf-8').split('\n').filter(Boolean)) {
      try {
        const e = JSON.parse(line);
        if (INVALID_STATUSES.has(e.status) && !units.some((u) => u.specId === e.specId && u.generation === e.repeat)) {
          invalidUnits.push({ specId: e.specId, repeat: e.repeat, status: e.status, error: e.error, at: e.at });
        }
      } catch {
        notes.push(`_runs.jsonl: unreadable line ignored`);
      }
    }
  }
  let expected = specsRoot ? specIdsForVersion(specVersion, specsRoot) : null;
  if (!expected) {
    expected = [...new Set(units.map((u) => u.specId))].sort();
    notes.push(`No spec folder with specVersion ${specVersion} found; a complete generation = the ${expected.length} spec(s) seen in this set`);
  }
  return { name: specVersion, layout: 'rq3', dir: versionDir, expectedSpecIds: expected, units, invalidUnits, notes };
}

// ─── Any folder ────────────────────────────────────────────────

export const PLANNED_SET_VERSIONS = ['demo-site-v1', 'demo-site-vague-v1', 'demo-site-independent-v1'];

/** Every scenario set in a folder: a flat folder, one specVersion folder, or the generated-rq3 root */
export function loadScenarioSets(dir: string, specsRoot?: string): { sets: ScenarioSet[]; messages: string[] } {
  if (!isDir(dir)) throw new Error(`Scenario folder not found: ${dir}`);
  const entries = fs.readdirSync(dir);
  if (entries.some((f) => f.endsWith('.json') && !f.endsWith('.meta.json'))) return { sets: [loadFlatSet(dir)], messages: [] };
  const subdirs = entries.filter((d) => isDir(path.join(dir, d)));
  const looksLikeVersion = (p: string) =>
    fs.readdirSync(p).some((d) => isDir(path.join(p, d)) && fs.readdirSync(path.join(p, d)).some((r) => /^r\d+$/.test(r))) ||
    fs.existsSync(path.join(p, '_runs.jsonl'));
  if (looksLikeVersion(dir)) return { sets: [loadRq3Set(dir, specsRoot)], messages: [] };
  const sets = subdirs.filter((d) => looksLikeVersion(path.join(dir, d))).map((d) => loadRq3Set(path.join(dir, d), specsRoot));
  const messages = PLANNED_SET_VERSIONS.filter((v) => !sets.some((s) => s.name === v)).map(
    (v) => `Spec set ${v} is absent from ${dir}: skipped${v.includes('independent') ? ' (the independent set has not been written yet)' : ''}`
  );
  if (sets.length === 0) messages.push(`No scenario set found in ${dir}`);
  return { sets, messages };
}
