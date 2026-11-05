import * as fs from 'fs';
import * as path from 'path';
import { renderReportV2Html } from './html';
import { toJUnitXml } from './junit';
import { ReportV2, ReportV2Schema } from './model';

// ============================================================
// Report v2 files – web-test-agent / src/report-v2/writer.ts
// reports/<runId>/report.json   (ReportV2, schema report-v2.0)
// reports/<runId>/report.html   (self-contained page)
// reports/<runId>/junit.xml     (one file per run)
// reports/<runId>/screenshots/  (written by the evidence recorder)
// These folders are git-ignored (.gitignore: reports/*-*-*-*-*/).
// ============================================================

export const DEFAULT_REPORTS_ROOT = path.resolve(process.cwd(), 'reports');

/** Run ids are UUIDs; anything else could escape the reports folder */
export function isSafeRunId(runId: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,80}$/.test(runId);
}

export function reportDirOf(runId: string, root: string = DEFAULT_REPORTS_ROOT): string {
  if (!isSafeRunId(runId)) throw new Error(`Invalid run id: ${runId}`);
  return path.join(root, runId);
}

export interface WrittenReportV2 {
  dir: string;
  json: string;
  html: string;
  junit: string;
}

export function writeReportV2(report: ReportV2, root: string = DEFAULT_REPORTS_ROOT): WrittenReportV2 {
  const dir = reportDirOf(report.header.runId, root);
  fs.mkdirSync(dir, { recursive: true });
  const out = {
    dir,
    json: path.join(dir, report.files.json),
    html: path.join(dir, report.files.html),
    junit: path.join(dir, report.files.junit),
  };
  fs.writeFileSync(out.json, JSON.stringify(report, null, 2) + '\n', 'utf-8');
  fs.writeFileSync(out.html, renderReportV2Html(report), 'utf-8');
  fs.writeFileSync(out.junit, toJUnitXml(report), 'utf-8');
  return out;
}

/** The stored v2 report of a run, or null (older runs have none) */
export function loadReportV2(runId: string, root: string = DEFAULT_REPORTS_ROOT): ReportV2 | null {
  if (!isSafeRunId(runId)) return null;
  const file = path.join(root, runId, 'report.json');
  if (!fs.existsSync(file)) return null;
  try {
    return ReportV2Schema.parse(JSON.parse(fs.readFileSync(file, 'utf-8')));
  } catch {
    return null;
  }
}
