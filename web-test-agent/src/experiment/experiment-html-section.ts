import { ExperimentMetrics } from './metrics';
import { ExperimentResult } from './types';
import { escapeHtml } from '../reporter/html-reporter';

// ============================================================
// Experiment HTML Section – src/experiment/experiment-html-section.ts
// Generates HTML sections for experiment data that are injected
// into the existing TestReporter HTML report via metadata.
// Renders: per-configuration comparison table + mutation-robustness table.
// ============================================================

export function buildExperimentHtmlSection(
  metrics: ExperimentMetrics,
  results: ExperimentResult[]
): string {
  return `
${buildConfigComparisonTable(metrics)}
${buildRobustnessTable(metrics)}
${buildHealingSection(metrics)}
${buildEvalReliabilitySection(metrics)}
`;
}

function buildConfigComparisonTable(metrics: ExperimentMetrics): string {
  const configs = ['baseline', 'grounding-only', 'full-agent'];

  // Per-config summary
  const rows = configs
    .map((config) => {
      const rel = metrics.evaluationReliability.find((e) => e.configuration === config);
      const groundingData =
        config === 'grounding-only'
          ? metrics.groundingAccuracy.groundingOnly
          : config === 'full-agent'
          ? metrics.groundingAccuracy.fullAgent
          : null;

      const healingData = config === 'full-agent' ? metrics.healing : null;

      const pass = rel?.pass ?? 0;
      const fail = rel?.fail ?? 0;
      const total = rel?.total ?? 0;
      const passRate = rel ? (rel.passRate * 100).toFixed(1) : '0.0';
      const passColor = rel && rel.passRate >= 0.6 ? '#10b981' : '#ef4444';

      const groundingCell = groundingData
        ? `${(groundingData.top1AccuracyRate * 100).toFixed(1)}% top-1`
        : `<span style="color:#94a3b8">n/a</span>`;

      const healingCell = healingData
        ? `${healingData.healed}/${healingData.attempted} (${(healingData.successRate * 100).toFixed(0)}%)`
        : `<span style="color:#94a3b8">n/a</span>`;

      const configLabel = config === 'grounding-only' ? 'grounding-only (heuristic, no LLM)' : config;

      return `
      <tr>
        <td><strong>${escapeHtml(configLabel)}</strong></td>
        <td>${total}</td>
        <td style="color:${passColor}"><strong>${passRate}%</strong></td>
        <td>${pass}</td>
        <td>${fail}</td>
        <td>${groundingCell}</td>
        <td>${healingCell}</td>
      </tr>`;
    })
    .join('\n');

  return `
<h2 class="section-title">🧪 M10 Experiment — Configuration Comparison</h2>
<table class="styled-table">
  <thead>
    <tr>
      <th>Configuration</th>
      <th>Total Runs</th>
      <th>Pass Rate</th>
      <th>PASS</th>
      <th>FAIL</th>
      <th>Grounding Accuracy</th>
      <th>Healing Success</th>
    </tr>
  </thead>
  <tbody>
    ${rows}
  </tbody>
</table>`;
}

function buildRobustnessTable(metrics: ExperimentMetrics): string {
  // Get unique mutation types in a consistent order
  const mutTypes = [...new Set(metrics.robustness.map((r) => r.mutationType))].sort();
  const configs = ['baseline', 'grounding-only', 'full-agent'];

  const headerCells = configs.map((c) => {
    const configLabel = c === 'grounding-only' ? 'grounding-only (heuristic, no LLM)' : c;
    return `<th>${escapeHtml(configLabel)}</th>`;
  }).join('');

  const rows = mutTypes
    .map((mut) => {
      const cells = configs
        .map((config) => {
          const cell = metrics.robustness.find(
            (r) => r.mutationType === mut && r.configuration === config
          );
          if (!cell) return `<td style="color:#94a3b8">—</td>`;
          const pct = (cell.successRate * 100).toFixed(0);
          const color =
            cell.successRate === 1
              ? '#10b981'
              : cell.successRate >= 0.5
              ? '#eab308'
              : '#ef4444';
          return `<td style="color:${color}"><strong>${pct}%</strong> (${cell.passedRuns}/${cell.totalRuns})</td>`;
        })
        .join('');

      const mutLabel = mut === 'none' ? '✅ no mutation' : `🔀 ${mut}`;
      return `<tr><td><code>${escapeHtml(mutLabel)}</code></td>${cells}</tr>`;
    })
    .join('\n');

  return `
<h2 class="section-title">🔀 Locator Robustness by Mutation Type × Configuration</h2>
<table class="styled-table">
  <thead>
    <tr>
      <th>Mutation Type</th>
      ${headerCells}
    </tr>
  </thead>
  <tbody>
    ${rows}
  </tbody>
</table>`;
}

function buildHealingSection(metrics: ExperimentMetrics): string {
  const h = metrics.healing;
  if (h.attempted === 0) {
    return `<h2 class="section-title">🩹 M10 Healing Metrics (full-agent)</h2>
    <div class="empty-state">No healing attempts recorded.</div>`;
  }

  const strategyRows = Object.entries(h.strategyBreakdown)
    .sort((a, b) => b[1] - a[1])
    .map(([s, cnt]) => `<tr><td>${escapeHtml(s)}</td><td>${cnt}</td></tr>`)
    .join('');

  return `
<h2 class="section-title">🩹 M10 Healing Metrics (full-agent only)</h2>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px;margin-bottom:16px;">
  <div class="stat-card">
    <div class="stat-val">${h.attempted}</div>
    <div class="stat-lbl">Healing Attempts</div>
  </div>
  <div class="stat-card">
    <div class="stat-val val-pass">${h.healed}</div>
    <div class="stat-lbl">Healed</div>
  </div>
  <div class="stat-card">
    <div class="stat-val val-fail">${h.notHealed}</div>
    <div class="stat-lbl">Not Healed</div>
  </div>
  <div class="stat-card">
    <div class="stat-val val-skip">${h.rejected}</div>
    <div class="stat-lbl">Rejected</div>
  </div>
  <div class="stat-card">
    <div class="stat-val val-pass">${(h.successRate * 100).toFixed(1)}%</div>
    <div class="stat-lbl">Success Rate</div>
  </div>
  <div class="stat-card">
    <div class="stat-val val-pass">${(h.precision * 100).toFixed(1)}%</div>
    <div class="stat-lbl">Precision</div>
  </div>
  <div class="stat-card">
    <div class="stat-val">${h.avgHealingDurationMs}ms</div>
    <div class="stat-lbl">Avg Heal Duration</div>
  </div>
</div>
<table class="styled-table" style="max-width:400px;">
  <thead><tr><th>Strategy</th><th>Count</th></tr></thead>
  <tbody>${strategyRows}</tbody>
</table>`;
}

function buildEvalReliabilitySection(metrics: ExperimentMetrics): string {
  const rows = metrics.evaluationReliability
    .map((e) => {
      const passColor = e.passRate >= 0.6 ? '#10b981' : '#ef4444';
      return `
    <tr>
      <td><strong>${escapeHtml(e.configuration === 'grounding-only' ? 'grounding-only (heuristic, no LLM)' : e.configuration)}</strong></td>
      <td>${e.total}</td>
      <td style="color:#10b981">${e.pass}</td>
      <td style="color:#ef4444">${e.fail}</td>
      <td style="color:#94a3b8">${e.unknown}</td>
      <td style="color:${passColor}"><strong>${(e.passRate * 100).toFixed(1)}%</strong></td>
    </tr>`;
    })
    .join('');

  return `
<h2 class="section-title">📊 Evaluation Reliability per Configuration</h2>
<table class="styled-table">
  <thead>
    <tr>
      <th>Configuration</th>
      <th>Total</th>
      <th>PASS</th>
      <th>FAIL</th>
      <th>UNKNOWN</th>
      <th>Pass Rate</th>
    </tr>
  </thead>
  <tbody>
    ${rows}
  </tbody>
</table>`;
}
