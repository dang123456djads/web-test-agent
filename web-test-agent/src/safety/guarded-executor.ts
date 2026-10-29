import { Page } from 'playwright';
import { Executor, ExecutorConfig } from '../executor/executor';
import { ExecutionResult, TestAction } from '../models/schemas';
import { SafetyGuard } from './safety-guard';

// ============================================================
// Guarded Executor – web-test-agent / src/safety/guarded-executor.ts
// Drop-in Executor that asks the SafetyGuard before every action.
// Refused actions never touch the page and come back as status
// "skipped" with the reason, so Agent / BfsExplorer / replay treat
// them as a failed step and the planner sees why.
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
    if (!this.guard.consumeAction()) {
      return refused(action, testCaseId, `Safety budget exhausted (${this.guard.haltReason})`);
    }
    const block = await this.guard.inspect(action, page);
    if (block) {
      return refused(action, testCaseId, `Blocked by safety policy: ${block.detail}`);
    }
    return super.execute(action, page, testCaseId);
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
