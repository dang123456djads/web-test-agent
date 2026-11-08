import * as fs from 'fs';
import * as path from 'path';
import { TestAction } from '../models/schemas';
import { TestAssertion, TestStep } from '../generator/types';
import { ExperimentScenario, ExperimentScenarioSchema } from '../experiment/types';
import { FlowStepKey, MutationFlow, UI_MUTATIONS, UiMutation } from './catalog';
import { DEMO_SITE_URL, DEMO_SITE_PLACEHOLDER, demoSiteBaseUrl } from '../experiment/project-paths';

// ============================================================
// Mutation Suite Builder – web-test-agent / src/mutations/suite-builder.ts
// Turns the mutation catalog into ExperimentScenario JSON
// (experiments/mutations/mutation-suite.json) so the M10 harness can
// run it unchanged:  npm run experiment -- --scenarios experiments/mutations
//
// Regenerate after editing the catalog:  npm run mutations:build
// ============================================================

interface StepDef {
  type: TestAction['type'];
  locator: string;
  value?: string;
  description: string;
}

const STEP_DEFS: Record<FlowStepKey, StepDef> = {
  email: { type: 'fill', locator: '#email', value: 'admin@example.com', description: 'Ô nhập Email' },
  password: { type: 'fill', locator: '#password', value: 'password123', description: 'Ô nhập Password' },
  submit: { type: 'click', locator: '#login-btn', description: 'Nút Đăng nhập' },
  increment: { type: 'click', locator: '#increment-btn', description: 'Nút tăng counter (+)' },
  role: { type: 'select', locator: '#role-select', value: 'tester', description: 'Dropdown chọn vai trò' },
  about: { type: 'click', locator: '#about-link', description: 'Link About' },
  logout: { type: 'click', locator: '#logout-btn', description: 'Nút Đăng xuất' },
};

const LOGIN: FlowStepKey[] = ['email', 'password', 'submit'];

const FLOWS: Record<MutationFlow, { steps: FlowStepKey[]; assertions: TestAssertion[] }> = {
  login: {
    steps: LOGIN,
    assertions: [{ type: 'element_visible', target: '#dashboard-page', description: 'Dashboard hiển thị' }],
  },
  counter: {
    steps: [...LOGIN, 'increment'],
    assertions: [{ type: 'element_text', target: '#counter-value', expected: '1', description: 'Counter bằng 1' }],
  },
  role: {
    steps: [...LOGIN, 'role'],
    assertions: [
      { type: 'element_text', target: '#role-message', expected: 'Đã chọn vai trò: tester', description: 'Xác nhận vai trò Tester' },
    ],
  },
  about: {
    steps: [...LOGIN, 'about'],
    assertions: [{ type: 'element_visible', target: '#about-section', description: 'Section About hiển thị' }],
  },
  logout: {
    steps: [...LOGIN, 'logout'],
    assertions: [{ type: 'element_visible', target: '#login-page', description: 'Trang Login hiển thị' }],
  },
};

const pad = (n: number, width: number) => String(n).padStart(width, '0');

export interface BuildOptions {
  /** Use the post-mutation (expected) locators: the "test updated by a human" oracle */
  repaired?: boolean;
}

export function buildMutationScenario(
  mutation: UiMutation,
  index: number,
  startUrl: string,
  options: BuildOptions = {}
): ExperimentScenario {
  const flow = FLOWS[mutation.flow];
  const caseNo = pad(index + 1, 4);
  const expectedSelectors: Record<string, string> = {};

  const steps: TestStep[] = flow.steps.map((key, i) => {
    const def = STEP_DEFS[key];
    const change = mutation.steps[key];
    const locator = change ? (options.repaired ? change.expected : change.original) : def.locator;
    expectedSelectors[String(i + 1)] = change?.expected ?? def.locator;
    const action: TestAction = {
      id: `e7a40000-${caseNo}-4000-8000-${pad(i + 1, 12)}`,
      type: def.type,
      target_description: locator,
      ...(def.value !== undefined ? { value: def.value } : {}),
    };
    return {
      order: i + 1,
      action,
      targetDescription: def.description,
      locator,
      ...(def.value !== undefined ? { value: def.value } : {}),
    };
  });

  return ExperimentScenarioSchema.parse({
    id: `mut-${mutation.id}`,
    category: 'ui_mutation',
    mutation: mutation.id,
    expectedSelectors,
    testCase: {
      id: `e7a40000-${caseNo}-4000-8000-000000000000`,
      name: mutation.title,
      description: `${mutation.change}. Còn lại: ${mutation.remainingSignals}`,
      startUrl,
      preconditions: [],
      steps,
      assertions: flow.assertions,
      metadata: {
        generatedAt: '2026-10-29T00:00:00.000Z',
        agentGoal: mutation.title,
        stepCount: steps.length,
        durationMs: 0,
        tags: ['mutation', mutation.kind, mutation.breakage, mutation.difficulty, mutation.expectation],
      },
    },
  });
}

export function buildMutationSuite(startUrl: string, options: BuildOptions = {}): ExperimentScenario[] {
  return UI_MUTATIONS.map((m, i) => buildMutationScenario(m, i, startUrl, options));
}

export const SUITE_PATH = path.resolve(__dirname, '../../experiments/mutations/mutation-suite.json');
/** Same convention as experiments/scenarios/*.json */
export const DEFAULT_START_URL = DEMO_SITE_URL;

export function renderSuiteJson(): string {
  const json = JSON.stringify(buildMutationSuite(DEFAULT_START_URL), null, 2) + '\n';
  return json.split(demoSiteBaseUrl()).join(DEMO_SITE_PLACEHOLDER);
}

if (require.main === module) {
  fs.mkdirSync(path.dirname(SUITE_PATH), { recursive: true });
  fs.writeFileSync(SUITE_PATH, renderSuiteJson());
  console.log(`Wrote ${UI_MUTATIONS.length} mutation scenarios → ${SUITE_PATH}`);
}
