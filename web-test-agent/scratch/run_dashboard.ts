import { executeRun } from '../src/server/runner';
import * as path from 'path';

async function main() {
  console.log('--- RUNNING POSITIVE CASE ---');
  try {
    const path1 = await executeRun('positive-run-id', 'https://practicetestautomation.com/practice-test-login/', 'external-practicetest-valid-001');
    console.log(`Report saved to: ${path1}`);
  } catch (err) {
    console.error('Positive run failed:', err);
  }

  console.log('\n--- RUNNING NEGATIVE CASE ---');
  try {
    const path2 = await executeRun('negative-run-id', 'https://practicetestautomation.com/practice-test-login/', 'throwaway-negative-001');
    console.log(`Report saved to: ${path2}`);
  } catch (err) {
    console.error('Negative run failed:', err);
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
