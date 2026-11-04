/**
 * Test helper: a unique output folder under os.tmpdir() for one test file.
 * The folder is NOT created, so tests that check "creates directories"
 * still exercise that. Each test removes only its own folder, so parallel
 * jest workers or overlapping `npm test` runs never delete each other's files.
 */

import * as os from 'os';
import * as path from 'path';

export function uniqueTempDir(label: string): string {
  const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return path.join(os.tmpdir(), 'wta-test-out', `${label}-${suffix}`);
}
