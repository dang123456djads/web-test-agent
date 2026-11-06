import { Page } from 'playwright';
import { Executor, ExecutorConfig } from '../executor/executor';
import { ExecutionResult, TestAction } from '../models/schemas';
import { SafetyGuard } from './safety-guard';

// ============================================================
// Guarded Executor – web-test-agent / src/safety/guarded-executor.ts
// Drop-in Executor that asks the SafetyGuard before every action.
// Refused actions never touch the page and come back as status
// "skipped" with the reason, so Agent / BfsExplorer / replay treat
// them as a failed step and the planner sees why. Pages that a
// redirect took outside the allowed origins are never acted on.
// ============================================================

export class GuardedExecutor extends Executor {
  constructor(
    readonly guard: SafetyGuard,
    config: Partial<ExecutorConfig> = {}
  ) {
    super(config);
  }

  override async execute(
    action: TestAction,
    page: Page,
    testCaseId: string = '00000000-0000-0000-0000-000000000000'
  ): Promise<ExecutionResult> {
    // Never act on a page that a redirect (server, meta or JS) took outside the allowed origins
    const away = this.guard.checkLocation(page);
    if (away) {
      return refused(action, testCaseId, `Blocked by safety policy: ${away.detail}`);
    }
    if (!this.guard.consumeAction()) {
      return refused(action, testCaseId, `Safety budget exhausted (${this.guard.haltReason})`);
    }
    const block = await this.guard.inspect(action, page);
    if (block) {
      return refused(action, testCaseId, `Blocked by safety policy: ${block.detail}`);
    }
    const result = await super.execute(action, page, testCaseId);
    // The action itself may have triggered a redirect off-origin: stop the test here
    const after = this.guard.checkLocation(page);
    if (after) {
      return { ...refused(action, testCaseId, `Blocked by safety policy: ${after.detail}`), duration_ms: result.duration_ms };
    }
    return result;
  }
}

function refused(action: TestAction, testCaseId: string, reason: string): ExecutionResult {
  return {
    action_id: action.id,
    test_case_id: testCaseId,
    status: 'skipped',
    locator_used: action.target_description,
    error_message: reason,
    duration_ms: 0,
    executed_at: new Date().toISOString(),
  };
}
