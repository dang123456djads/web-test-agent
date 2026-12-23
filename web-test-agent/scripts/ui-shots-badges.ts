// ============================================================
// UI screenshots, phase "badges" – scripts/ui-shots-badges.ts
//   npm run web:build && npx ts-node scripts/ui-screenshots.ts badges
// Run history shows where each run's tests came from. Three runs are
// recorded in the temporary DB with the source the API sets for each test
// source (library / heuristic job -> "heuristic" / AI job -> "generate");
// nothing is executed and no LLM is called. Prints the badge texts.
// ============================================================

import { registerPhase, Ctx } from './ui-screenshots';

registerPhase('badges', async (ctx: Ctx) => {
  const { createRun, setRunPlan, updateRun } = require('../src/server/runs-store');
  const runs: Array<[string, string, string]> = [
    ['ui-badge-1-library', 'Kiểm thử trang Login', 'library'],
    ['ui-badge-2-heuristic', 'Tự sinh (heuristic): 4 ca kiểm thử', 'heuristic'],
    ['ui-badge-3-ai', 'AI sinh nâng cao: 3 ca kiểm thử', 'generate'],
  ];
  for (const [id, objective, source] of runs) {
    createRun({ id, url: 'http://localhost:5173/', objective, startedAt: Date.now(), mode: source === 'generate' ? 'generate' : 'library' });
    setRunPlan(id, { source, partial: false, uncoveredTerms: [] });
    updateRun(id, { status: 'completed', finishedAt: Date.now(), reportPath: null });
  }
  const p = await ctx.page(1280, 'light');
  await p.goto(ctx.base + '/#history');
  for (const [, objective] of runs) {
    const row = p.locator('li, tr', { hasText: objective }).first();
    await row.waitFor();
    console.log(`${objective} -> badge "${await row.locator('.source-badge').first().innerText()}"`);
  }
  await ctx.shot(p, 'run-source-badges', { element: '.past-runs-panel' });
  await p.close();
});
