import * as path from 'node:path';
import { getLogger } from '../logger';
import {
  Report,
  ReportBuilderInput,
  ReporterOptions,
} from './types';
import { ReportBuilder } from './report-builder';
import { JsonReporter, JsonReporterOptions } from './json-reporter';
import { HtmlReporter, HtmlReporterOptions } from './html-reporter';
import { ConsoleReporter } from './console-reporter';

// ============================================================
// Test Reporter Facade – web-test-agent / src/reporter/reporter.ts
// Unified facade coordinating ReportBuilder, JsonReporter,
// HtmlReporter, and ConsoleReporter.
// ============================================================

const log = getLogger('test-reporter');

export interface FullExportResult {
  report: Report;
  jsonPath: string;
  htmlPath: string;
  consoleSummary: string;
}

export class TestReporter {
  private readonly outputDir: string;
  private readonly projectName: string;
  private readonly jsonReporter: JsonReporter;
  private readonly htmlReporter: HtmlReporter;
  private readonly consoleReporter: ConsoleReporter;

  constructor(options: ReporterOptions = {}) {
    this.outputDir = options.outputDir ?? path.resolve(process.cwd(), 'reports');
    this.projectName = options.projectName ?? 'AI Web Test Agent';
    this.jsonReporter = new JsonReporter(this.outputDir);
    this.htmlReporter = new HtmlReporter(this.outputDir);
    this.consoleReporter = new ConsoleReporter();
  }

  /**
   * Builds the centralized, validated Report model from raw inputs.
   */
  buildReport(input: ReportBuilderInput = {}): Report {
    return ReportBuilder.build({
      projectName: this.projectName,
      ...input,
    });
  }

  /**
   * Renders the report for console output.
   */
  renderConsole(report: Report): string {
    return this.consoleReporter.render(report);
  }

  /**
   * Prints the console summary to stdout.
   */
  printConsole(report: Report): void {
    this.consoleReporter.print(report);
  }

  /**
   * Exports the report to a JSON file.
   */
  async exportJson(report: Report, options?: JsonReporterOptions): Promise<string> {
    return this.jsonReporter.save(report, {
      outputDir: this.outputDir,
      ...options,
    });
  }

  /**
   * Exports the report to a standalone HTML file.
   */
  async exportHtml(report: Report, options?: HtmlReporterOptions): Promise<string> {
    return this.htmlReporter.save(report, {
      outputDir: this.outputDir,
      ...options,
    });
  }

  /**
   * Convenience method to build the report, export both JSON and HTML,
   * and return console summary.
   */
  async generateAndExportAll(
    input: ReportBuilderInput = {},
    options?: { jsonFilename?: string; htmlFilename?: string; print?: boolean }
  ): Promise<FullExportResult> {
    const report = this.buildReport(input);

    const [jsonPath, htmlPath] = await Promise.all([
      this.exportJson(report, { filename: options?.jsonFilename }),
      this.exportHtml(report, { filename: options?.htmlFilename }),
    ]);

    const consoleSummary = this.renderConsole(report);
    if (options?.print) {
      console.log(consoleSummary);
    }

    log.info(
      {
        event: 'report_pipeline_complete',
        reportId: report.reportId,
        jsonPath,
        htmlPath,
      },
      `Generated all test reports for ${report.summary.total} tests (${report.summary.passRate}% pass)`
    );

    return {
      report,
      jsonPath,
      htmlPath,
      consoleSummary,
    };
  }
}
