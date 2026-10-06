/**
 * scratch/run-experiment-step-a.ts
 * Step 3a smoke test: run 1 scenario (login-valid-001) under all 3 configs,
 * print raw ExperimentResult objects, then exit.
 */
import { ExperimentRunner } from '../src/experiment/experiment-runner';
import { ScenarioLoader } from '../src/experiment/scenario-loader';
import * as path from 'path';

async function main() {
  const runner = new ExperimentRunner({ headless: true, timeoutMs: 15_000, stepDelayMs: 100 });
  const scenarios = ScenarioLoader.loadFromPath(
    path.resolve(__dirname, '../experiments/scenarios/login.json')
  );

  // Pick just the first scenario (login-valid-001)
  const scenario = scenarios[0];
  if (!scenario) {
    console.error('No scenario found in login.json');
    process.exit(1);
  }

  console.log('='.repeat(60));
  console.log(`Running scenario: ${scenario.id}`);
  console.log('='.repeat(60));

  const results = await runner.runScenario(scenario);

  for (const r of results) {
    console.log('\n' + '-'.repeat(60));
    console.log(`CONFIG: ${r.configuration}`);
    console.log('-'.repeat(60));
    console.log(JSON.stringify(r, null, 2));
  }

  console.log('\nDone. 3 results produced.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
