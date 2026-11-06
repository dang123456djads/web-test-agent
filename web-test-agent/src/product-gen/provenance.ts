import { execSync } from 'child_process';
import * as path from 'path';

// ============================================================
// Provenance of generated-test records – src/product-gen/provenance.ts
// Every record says which code produced it: the commit, and whether the
// generator's code (src/, prompts) differed from that commit at the time.
// ============================================================

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

export interface Provenance {
  /** git HEAD when the record was written; null outside a git checkout */
  commit: string | null;
  /** true when src/ or docs/prompts had uncommitted changes (the commit alone does not reproduce the record) */
  dirty: boolean | null;
}

let cached: Provenance | undefined;

export function provenance(): Provenance {
  if (cached) return cached;
  const git = (args: string) => execSync(`git ${args}`, { cwd: PROJECT_ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  try {
    const commit = git('rev-parse HEAD') || null;
    let dirty: boolean | null = null;
    try {
      dirty = git('status --porcelain -- src docs/prompts').length > 0;
    } catch {
      dirty = null;
    }
    cached = { commit, dirty };
  } catch {
    cached = { commit: null, dirty: null };
  }
  return cached;
}
