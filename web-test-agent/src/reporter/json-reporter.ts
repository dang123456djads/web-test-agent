import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { getLogger } from '../logger';
import { Report, ReportSchema } from './types';

// ============================================================
// JSON Reporter – web-test-agent / src/reporter/json-reporter.ts
// Serializes Report into deterministic, machine-readable JSON.
// ============================================================

const log = getLogger('json-reporter');

export interface JsonReporterOptions {
  outputDir?: string;
  filename?: string;
  pretty?: boolean;
}

export class JsonReporter {
  private readonly defaultOutputDir: string;

  constructor(defaultOutputDir?: string) {
    this.defaultOutputDir = defaultOutputDir ?? path.resolve(process.cwd(), 'reports');
  }

  /**
   * Renders a Report model into a deterministic JSON string.
   * Validates with Zod to guarantee no invalid data or cyclic runtime objects.
   */
  render(report: Report, pretty = true): string {
    // Validate schema
    const validated = ReportSchema.parse(report);
    return JSON.stringify(validated, null, pretty ? 2 : undefined);
  }

  /**
   * Saves the Report into a JSON file in the destination folder.
   * Default filename: report-<timestamp>.json
   * Returns the absolute path of the created file.
   */
  async save(report: Report, options: JsonReporterOptions = {}): Promise<string> {
    const outputDir = options.outputDir ?? this.defaultOutputDir;
    const timestamp = new Date(report.finishedAt || Date.now())
      .toISOString()
      .replace(/[:.]/g, '-');
    const filename = options.filename ?? `report-${timestamp}.json`;
    const filePath = path.resolve(outputDir, filename);

    const jsonContent = this.render(report, options.pretty ?? true);

    await fs.mkdir(outputDir, { recursive: true });
    await fs.writeFile(filePath, jsonContent, 'utf-8');

    log.info({ event: 'json_report_saved', filePath, reportId: report.reportId }, `JSON report written to: ${filePath}`);
    return filePath;
  }
}
