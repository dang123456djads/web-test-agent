import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { getLogger } from '../logger';
import { Report, ReportSchema } from './types';

// ============================================================
// HTML Reporter – web-test-agent / src/reporter/html-reporter.ts
// Generates a standalone, secure, injection-free HTML test report.
// ============================================================

const log = getLogger('html-reporter');

/**
 * Escapes characters with special meaning in HTML to prevent XSS / HTML injection.
 */
export function escapeHtml(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface HtmlReporterOptions {
  outputDir?: string;
  filename?: string;
}

export class HtmlReporter {
  private readonly defaultOutputDir: string;

  constructor(defaultOutputDir?: string) {
    this.defaultOutputDir = defaultOutputDir ?? path.resolve(process.cwd(), 'reports');
  }

  /**
   * Renders a Report into a standalone HTML string with zero external CDN dependencies.
   */
  render(report: Report): string {
    const validated = ReportSchema.parse(report);

    const title = escapeHtml(`${validated.projectName} – Test Execution Report`);
    const reportId = escapeHtml(validated.reportId);
    // The caller's run (e.g. the dashboard run record); the report has its own id
    const runIdMeta = validated.metadata?.runId;
    const runId = typeof runIdMeta === 'string' && runIdMeta.length > 0 ? escapeHtml(runIdMeta) : null;
    const started = escapeHtml(validated.startedAt);
    const finished = escapeHtml(validated.finishedAt);
    const duration = validated.durationMs;

    const summary = validated.summary;
    const passPercent = summary.total > 0 ? (summary.passed / summary.total) * 100 : 0;
    const failPercent = summary.total > 0 ? (summary.failed / summary.total) * 100 : 0;
    const skipPercent = summary.total > 0 ? (summary.skipped / summary.total) * 100 : 0;

    // Test results table rows
    const testResultRows = validated.testResults
      .map((t) => {
        const statusClass = t.status === 'passed' ? 'badge-pass' : t.status === 'failed' ? 'badge-fail' : 'badge-skip';
        const flkBadge = t.flakinessClassification
          ? `<span class="badge ${t.flakinessClassification === 'flaky' ? 'badge-flaky' : 'badge-neutral'}">${escapeHtml(t.flakinessClassification)}</span>`
          : '';

        return `
        <tr>
          <td><strong>${escapeHtml(t.name)}</strong></td>
          <td><span class="badge ${statusClass}">${escapeHtml(t.status.toUpperCase())}</span></td>
          <td>${t.durationMs}ms</td>
          <td>${t.stepsExecuted}</td>
          <td>${t.assertionsEvaluated}</td>
          <td>${flkBadge}</td>
        </tr>`;
      })
      .join('\n');

    // Failures section cards
    const failureCards =
      validated.failures.length === 0
        ? '<div class="empty-state">No failures recorded. All executed tests passed! 🎉</div>'
        : validated.failures
            .map((f) => {
              return `
          <div class="card failure-card">
            <div class="card-header">
              <span class="badge badge-fail">${escapeHtml(f.classification)}</span>
              <span class="failure-title">${escapeHtml(f.testCaseName)}</span>
              ${f.stepOrder !== undefined ? `<span class="step-num">Step #${f.stepOrder}</span>` : ''}
            </div>
            <div class="card-body">
              <div class="error-msg">${escapeHtml(f.message)}</div>
              ${f.locator ? `<div class="meta-row"><span class="meta-label">Locator:</span> <code>${escapeHtml(f.locator)}</code></div>` : ''}
              ${f.target ? `<div class="meta-row"><span class="meta-label">Target:</span> <code>${escapeHtml(f.target)}</code></div>` : ''}
              ${f.expected ? `<div class="meta-row"><span class="meta-label">Expected:</span> <code>${escapeHtml(f.expected)}</code></div>` : ''}
              ${f.actual ? `<div class="meta-row"><span class="meta-label">Actual:</span> <code>${escapeHtml(f.actual)}</code></div>` : ''}
            </div>
          </div>`;
            })
            .join('\n');

    // Flakiness section rows
    const flakinessRows =
      validated.flakiness.length === 0
        ? '<div class="empty-state">No flakiness data recorded.</div>'
        : `<table class="styled-table">
            <thead>
              <tr>
                <th>Test Case</th>
                <th>Classification</th>
                <th>Pass Rate</th>
                <th>Fail Rate</th>
                <th>Total Runs</th>
                <th>Pass / Fail</th>
              </tr>
            </thead>
            <tbody>
              ${validated.flakiness
                .map((flk) => {
                  const badgeClass =
                    flk.classification === 'stable_pass'
                      ? 'badge-pass'
                      : flk.classification === 'stable_fail'
                        ? 'badge-fail'
                        : flk.classification === 'flaky'
                          ? 'badge-flaky'
                          : 'badge-neutral';
                  return `
                <tr>
                  <td><strong>${escapeHtml(flk.testCaseName)}</strong></td>
                  <td><span class="badge ${badgeClass}">${escapeHtml(flk.classification)}</span></td>
                  <td>${flk.passRate.toFixed(1)}%</td>
                  <td>${flk.failRate.toFixed(1)}%</td>
                  <td>${flk.totalRuns}</td>
                  <td>${flk.passedRuns} / ${flk.failedRuns}</td>
                </tr>`;
                })
                .join('\n')}
            </tbody>
          </table>`;

    // Metrics breakdown
    const failureDistKeys = Object.keys(validated.metrics.failureDistribution);
    const failureDistItems =
      failureDistKeys.length === 0
        ? '<li>None</li>'
        : failureDistKeys
    // Healing section rows
    const healingCards =
      !validated.healingAttempts || validated.healingAttempts.length === 0
        ? ''
        : `<h2 class="section-title">Self-Healing Analysis (${validated.healingSummary?.healingSuccesses ?? 0}/${validated.healingSummary?.healingAttempts ?? 0} Healed)</h2>
           <table class="styled-table">
             <thead>
               <tr>
                 <th>Original Locator</th>
                 <th>Status</th>
                 <th>Healed Locator</th>
                 <th>Strategy</th>
                 <th>Confidence</th>
                 <th>Duration</th>
               </tr>
             </thead>
             <tbody>
               ${validated.healingAttempts
                 .map((h: any) => `
                 <tr>
                   <td><code>${escapeHtml(h.originalLocator)}</code></td>
                   <td><span class="badge ${h.success ? 'badge-pass' : 'badge-fail'}">${h.success ? 'HEALED' : 'UNHEALED'}</span></td>
                   <td>${h.healedLocator ? `<code>${escapeHtml(h.healedLocator)}</code>` : '<span style="color:#94a3b8">N/A</span>'}</td>
                   <td>${escapeHtml(h.strategy ?? 'none')}</td>
                   <td>${((h.confidence ?? 0) * 100).toFixed(1)}%</td>
                   <td>${h.durationMs ?? 0}ms</td>
                 </tr>`)
                 .join('\n')}
             </tbody>
           </table>`;

    const experimentSection =
      typeof validated.metadata?.experimentHtml === 'string'
        ? validated.metadata.experimentHtml
        : '';

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <style>
    :root {
      --bg: #0f172a;
      --card-bg: #1e293b;
      --card-border: #334155;
      --text: #f8fafc;
      --text-muted: #94a3b8;
      --pass: #10b981;
      --fail: #ef4444;
      --skip: #eab308;
      --flaky: #f97316;
      --primary: #3b82f6;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background-color: var(--bg);
      color: var(--text);
      line-height: 1.5;
      padding: 24px;
    }
    .container { max-width: 1200px; margin: 0 auto; }
    header {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 12px;
      padding: 24px;
      margin-bottom: 24px;
    }
    h1 { font-size: 1.8rem; margin-bottom: 8px; color: #fff; }
    .header-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      color: var(--text-muted);
      font-size: 0.9rem;
    }
    .header-meta span strong { color: var(--text); }
    
    .section-title {
      font-size: 1.3rem;
      font-weight: 600;
      margin: 32px 0 16px;
      display: flex;
      align-items: center;
      gap: 8px;
    }

    /* Summary Grid */
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 16px;
      margin-bottom: 16px;
    }
    .stat-card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 8px;
      padding: 16px;
      text-align: center;
    }
    .stat-val { font-size: 2rem; font-weight: 700; line-height: 1.1; margin-bottom: 4px; }
    .stat-lbl { font-size: 0.85rem; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; }
    .val-pass { color: var(--pass); }
    .val-fail { color: var(--fail); }
    .val-skip { color: var(--skip); }
    .val-flaky { color: var(--flaky); }

    /* Progress bar */
    .progress-bar-container {
      background: #334155;
      height: 12px;
      border-radius: 6px;
      display: flex;
      overflow: hidden;
      margin-bottom: 24px;
    }
    .bar-pass { background-color: var(--pass); }
    .bar-fail { background-color: var(--fail); }
    .bar-skip { background-color: var(--skip); }

    /* Tables */
    .styled-table {
      width: 100%;
      border-collapse: collapse;
      background: var(--card-bg);
      border-radius: 8px;
      overflow: hidden;
      border: 1px solid var(--card-border);
    }
    .styled-table th, .styled-table td {
      padding: 12px 16px;
      text-align: left;
      border-bottom: 1px solid var(--card-border);
    }
    .styled-table th {
      background: #111827;
      color: var(--text-muted);
      font-size: 0.85rem;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .styled-table tr:last-child td { border-bottom: none; }

    /* Badges */
    .badge {
      display: inline-block;
      padding: 3px 8px;
      border-radius: 4px;
      font-size: 0.75rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .badge-pass { background: rgba(16, 185, 129, 0.2); color: var(--pass); border: 1px solid var(--pass); }
    .badge-fail { background: rgba(239, 68, 68, 0.2); color: var(--fail); border: 1px solid var(--fail); }
    .badge-skip { background: rgba(234, 179, 8, 0.2); color: var(--skip); border: 1px solid var(--skip); }
    .badge-flaky { background: rgba(249, 115, 22, 0.2); color: var(--flaky); border: 1px solid var(--flaky); }
    .badge-neutral { background: rgba(148, 163, 184, 0.2); color: var(--text-muted); border: 1px solid var(--text-muted); }

    /* Failures */
    .failure-card {
      background: var(--card-bg);
      border: 1px solid var(--fail);
      border-left: 5px solid var(--fail);
      border-radius: 8px;
      padding: 16px;
      margin-bottom: 12px;
    }
    .card-header {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 12px;
    }
    .failure-title { font-weight: 600; font-size: 1.05rem; }
    .step-num { font-size: 0.85rem; color: var(--text-muted); }
    .error-msg {
      background: #0b0f19;
      color: #fca5a5;
      padding: 12px;
      border-radius: 6px;
      font-family: monospace;
      font-size: 0.9rem;
      white-space: pre-wrap;
      word-break: break-all;
      margin-bottom: 12px;
    }
    .meta-row { font-size: 0.85rem; margin-top: 4px; color: var(--text-muted); }
    .meta-label { font-weight: 600; color: var(--text); }
    code { background: #0f172a; padding: 2px 6px; border-radius: 4px; font-family: monospace; color: #38bdf8; }

    /* Metrics Grid */
    .metrics-container {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 16px;
    }
    .metric-card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 8px;
      padding: 16px;
    }
    .metric-card h3 { font-size: 1rem; margin-bottom: 12px; color: var(--text-muted); }
    .metric-card ul { list-style: none; }
    .metric-card li { margin-bottom: 8px; font-size: 0.9rem; }

    .empty-state {
      background: var(--card-bg);
      border: 1px dashed var(--card-border);
      border-radius: 8px;
      padding: 24px;
      text-align: center;
      color: var(--text-muted);
    }
    footer {
      text-align: center;
      color: var(--text-muted);
      font-size: 0.8rem;
      margin-top: 48px;
      padding-top: 24px;
      border-top: 1px solid var(--card-border);
    }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>${title}</h1>
      <div class="header-meta">
        ${runId ? `<span>Run ID: <strong>${runId}</strong></span>` : ''}
        <span>Report ID: <strong>${reportId}</strong></span>
        <span>Started: <strong>${started}</strong></span>
        <span>Finished: <strong>${finished}</strong></span>
        <span>Duration: <strong>${duration}ms</strong></span>
      </div>
    </header>

    <div class="summary-grid">
      <div class="stat-card">
        <div class="stat-val">${summary.total}</div>
        <div class="stat-lbl">Total Tests</div>
      </div>
      <div class="stat-card">
        <div class="stat-val val-pass">${summary.passed}</div>
        <div class="stat-lbl">Passed</div>
      </div>
      <div class="stat-card">
        <div class="stat-val val-fail">${summary.failed}</div>
        <div class="stat-lbl">Failed</div>
      </div>
      <div class="stat-card">
        <div class="stat-val val-skip">${summary.skipped}</div>
        <div class="stat-lbl">Skipped</div>
      </div>
      <div class="stat-card">
        <div class="stat-val ${summary.passRate >= 80 ? 'val-pass' : 'val-fail'}">${summary.passRate.toFixed(1)}%</div>
        <div class="stat-lbl">Pass Rate</div>
      </div>
      <div class="stat-card">
        <div class="stat-val val-flaky">${summary.flakyCount}</div>
        <div class="stat-lbl">Flaky Tests</div>
      </div>
    </div>

    <div class="progress-bar-container" title="Pass: ${passPercent.toFixed(1)}%, Fail: ${failPercent.toFixed(1)}%, Skip: ${skipPercent.toFixed(1)}%">
      <div class="bar-pass" style="width: ${passPercent}%;"></div>
      <div class="bar-fail" style="width: ${failPercent}%;"></div>
      <div class="bar-skip" style="width: ${skipPercent}%;"></div>
    </div>

    <!-- Test Results -->
    <h2 class="section-title">Test Results</h2>
    <table class="styled-table">
      <thead>
        <tr>
          <th>Test Name</th>
          <th>Status</th>
          <th>Duration</th>
          <th>Steps</th>
          <th>Assertions</th>
          <th>Flakiness</th>
        </tr>
      </thead>
      <tbody>
        ${testResultRows}
      </tbody>
    </table>

    <!-- Failures -->
    <h2 class="section-title">Failures (${validated.failures.length})</h2>
    <div>
      ${failureCards}
    </div>

    <!-- Flakiness -->
    <h2 class="section-title">Flakiness Analysis</h2>
    <div>
      ${flakinessRows}
    </div>

    <!-- Self-Healing -->
    <div>
      ${healingCards}
    </div>

    <!-- Metrics -->
    <h2 class="section-title">Execution Metrics</h2>
    <div class="metrics-container">
      <div class="metric-card">
        <h3>Overview</h3>
        <ul>
          <li><strong>Total Duration:</strong> ${validated.metrics.totalDurationMs}ms</li>
          <li><strong>Average Duration:</strong> ${validated.metrics.averageDurationMs}ms</li>
          <li><strong>Total Steps Executed:</strong> ${validated.metrics.totalSteps}</li>
          <li><strong>Total Assertions:</strong> ${validated.metrics.totalAssertions}</li>
        </ul>
      </div>
      <div class="metric-card">
        <h3>Failure Distribution</h3>
        <ul>
          ${failureDistItems}
        </ul>
      </div>
      <div class="metric-card">
        <h3>Flakiness Breakdown</h3>
        <ul>
          <li><strong>Stable Pass:</strong> ${validated.metrics.flakinessDistribution.stable_pass ?? 0}</li>
          <li><strong>Stable Fail:</strong> ${validated.metrics.flakinessDistribution.stable_fail ?? 0}</li>
          <li><strong>Flaky:</strong> ${validated.metrics.flakinessDistribution.flaky ?? 0}</li>
          <li><strong>Inconclusive:</strong> ${validated.metrics.flakinessDistribution.inconclusive ?? 0}</li>
        </ul>
      </div>
    </div>

    ${experimentSection}

    <footer>
      Report generated by AI Web Test Agent • Standalone HTML Report
    </footer>
  </div>
</body>
</html>`;
  }

  /**
   * Saves the rendered HTML into a standalone file.
   * Default filename: report-<timestamp>.html
   * Returns the absolute path of the created file.
   */
  async save(report: Report, options: HtmlReporterOptions = {}): Promise<string> {
    const outputDir = options.outputDir ?? this.defaultOutputDir;
    const timestamp = new Date(report.finishedAt || Date.now())
      .toISOString()
      .replace(/[:.]/g, '-');
    const filename = options.filename ?? `report-${timestamp}.html`;
    const filePath = path.resolve(outputDir, filename);

    const htmlContent = this.render(report);

    await fs.mkdir(outputDir, { recursive: true });
    await fs.writeFile(filePath, htmlContent, 'utf-8');

    log.info({ event: 'html_report_saved', filePath, reportId: report.reportId }, `HTML report written to: ${filePath}`);
    return filePath;
  }
}
