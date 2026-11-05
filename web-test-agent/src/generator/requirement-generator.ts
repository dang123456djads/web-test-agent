import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { SchemaType } from '@google/generative-ai';
import { getLogger } from '../logger';
import { LLMClient, LLMRequest } from '../llm/types';
import { CompactElement, PageSignal } from '../observer/types';
import { ExperimentScenario } from '../experiment/types';
import {
  GenerationRunResult,
  GenerationRunRecord,
  GenerationMetadata,
  RawGeneratedScenario,
  ScenarioValidationVerdict,
} from './types';
import { RequirementScenarioValidator, ValidationContext, checkCoverageGaps } from './requirement-validator';

export { GenerationRunRecord } from './types';

declare module './types' {
  interface GenerationRunResult {
    runRecordError?: string | null;
  }
}

// ============================================================
// Requirement-based Test Generator – web-test-agent (Thesis RQ1)
// Generates test scenarios from natural-language requirements
// and observed single-page elements with deterministic validation.
// ============================================================

const log = getLogger('requirement-generator');

export const PROMPT_VERSION = 'rq1-slice1-v1.4';

export interface RequirementGeneratorOptions {
  outputDir?: string;
  saveScenarios?: boolean;
  /** Label in the run record file name (default: "live") */
  label?: string;
  /** Folder of the durable run records (default: <cwd>/data/generation-runs) */
  runsDir?: string;
  /** Output token budget of the LLM call, thinking included (default 4096, unchanged for RQ1) */
  maxTokens?: number;
}

/** Output budget used when no maxTokens option is given (the RQ1 setting) */
export const DEFAULT_GENERATOR_MAX_TOKENS = 4096;


export const GEMINI_SCENARIOS_RESPONSE_SCHEMA = {
  type: SchemaType.OBJECT,
  properties: {
    scenarios: {
      type: SchemaType.ARRAY,
      items: {
        type: SchemaType.OBJECT,
        properties: {
          name: { type: SchemaType.STRING, description: 'Scenario title' },
          description: { type: SchemaType.STRING, description: 'Brief test purpose' },
          category: {
            type: SchemaType.STRING,
            format: 'enum',
            enum: ['positive', 'negative_invalid_input', 'negative_empty', 'boundary', 'other'],
          },
          isPositive: { type: SchemaType.BOOLEAN, description: 'True for positive / happy path test cases' },
          preconditions: {
            type: SchemaType.ARRAY,
            items: { type: SchemaType.STRING },
          },
          steps: {
            type: SchemaType.ARRAY,
            items: {
              type: SchemaType.OBJECT,
              properties: {
                order: { type: SchemaType.INTEGER },
                action: {
                  type: SchemaType.OBJECT,
                  properties: {
                    type: {
                      type: SchemaType.STRING,
                      format: 'enum',
                      enum: ['click', 'fill', 'select', 'press'],
                    },
                    target_description: { type: SchemaType.STRING },
                    value: { type: SchemaType.STRING },
                  },
                  required: ['type', 'target_description'],
                },
                targetDescription: { type: SchemaType.STRING },
              },
              required: ['order', 'action'],
            },
          },
          assertions: {
            type: SchemaType.ARRAY,
            items: {
              type: SchemaType.OBJECT,
              properties: {
                type: {
                  type: SchemaType.STRING,
                  format: 'enum',
                  enum: ['url_contains', 'element_visible', 'element_text', 'no_error'],
                },
                target: { type: SchemaType.STRING },
                expected: { type: SchemaType.STRING },
                description: { type: SchemaType.STRING },
              },
              required: ['type', 'description'],
            },
          },
          oracle_confidence: {
            type: SchemaType.STRING,
            format: 'enum',
            enum: ['high', 'medium', 'low'],
          },
          oracle_confidence_reason: { type: SchemaType.STRING },
          validationFlags: {
            type: SchemaType.ARRAY,
            items: { type: SchemaType.STRING },
          },
        },
        required: [
          'name',
          'description',
          'category',
          'isPositive',
          'steps',
          'assertions',
          'oracle_confidence',
        ],
      },
    },
  },
  required: ['scenarios'],
};

export class RequirementTestGenerator {
  private readonly llmClient: LLMClient;
  private readonly validator: RequirementScenarioValidator;
  private readonly defaultOutputDir: string;

  constructor(llmClient: LLMClient) {
    this.llmClient = llmClient;
    this.validator = new RequirementScenarioValidator();
    this.defaultOutputDir = path.resolve(process.cwd(), 'experiments/generated');
  }

  /**
   * System Prompt defining role, grounding rules, test data rules, and oracle constraints.
   */
  static getSystemPrompt(): string {
    return `You are an expert Web Test Scenario Generator for an autonomous testing agent (Thesis RQ1).
Your task is to generate precise, deterministic, executable test scenarios from a natural-language requirement and observed single-page DOM elements.

GROUNDING & OBSERVATION CONSTRAINTS:
1. You are given a list of INTERACTIVE ELEMENTS and PAGE SIGNALS observed directly from the current page.
2. Every action step's target must strictly refer to an element in the observed list (using its id, name, accessible name, or selector). Never reference elements that do not exist on the observed page.
3. Only standard action types are allowed: 'fill', 'click', 'select', 'press'.

TEST DATA & CREDENTIALS RULES:
1. DO NOT invent valid credentials.
2. For POSITIVE scenarios:
   - You MUST ONLY use the values provided in the TEST DATA section or explicitly stated in the requirement.
   - If no valid credentials are provided in TEST DATA or the requirement, set isPositive: true, but leave value empty or as provided and set validationFlags: ["needs_test_data"].
3. For NEGATIVE scenarios:
   - You may generate representative invalid inputs (e.g. 'invalid_user@example.test', 'wrongpassword') to test error handling.
   - An empty value is allowed only in negative_empty scenarios, and a click-only scenario with no fill steps is also valid for that category.

ORACLE & ASSERTION CONSTRAINTS:
ASSERTION FIELD RULES (strict):
- url_contains: set "expected" to the substring the final URL must contain. Do not use "target".
- element_text: set "target" to an observed selector AND "expected" to the text that must appear. "expected" must either appear in the observed elements/page signals, or be copied verbatim from the requirement or EXPECTED OUTCOMES. Never invent message wording.
- element_visible: set "target" to an observed selector. Nothing else.
- no_error: needs no fields. Do NOT use it in any scenario whose category starts with "negative_", because those scenarios expect a visible error. In other scenarios it is a weak check and must not be the only assertion unless nothing else is observable (then flag it).
Every assertion must have all fields required for its type. An assertion with a missing required field is invalid output.

Expected outcomes not observable before submitting:
- For positive scenarios without EXPECTED OUTCOMES, a success outcome is NOT observable before submitting. Do not assert on a feedback or message container to prove success. Use no_error as the only assertion and add the flag outcome_unobservable.
- For negative test scenarios, assert 'element_visible' on an observed feedback/error container (e.g. from pageSignals), OR
- Use outcomes explicitly provided in the EXPECTED OUTCOMES section or requirement text.
- If no error container exists in pageSignals and no expected outcome is given, assert 'no_error' or set oracle_confidence to "low" and add flag "outcome_unobservable".
- You MUST NEVER invent exact error wording in an 'element_text' assertion.

OUTPUT FORMAT:

Output JSON only adhering strictly to the provided JSON Schema. Do NOT include markdown code fences or explanations outside the JSON.`;
  }

  /**
   * User Prompt Template with neutral placeholders and no answer leakage.
   */
  static getUserPrompt(
    url: string,
    pageTitle: string,
    requirement: string,
    testData: string | undefined,
    expectedOutcomes: string | undefined,
    elements: CompactElement[],
    pageSignals: PageSignal[]
  ): string {
    return `GENERATE TEST SCENARIOS FOR THE FOLLOWING REQUIREMENT:

TARGET URL: ${url}
PAGE TITLE: ${pageTitle}

NATURAL LANGUAGE REQUIREMENT:
"${requirement}"

TEST DATA (Provided by user):
${testData && testData.trim() ? testData.trim() : '(None provided)'}

EXPECTED OUTCOMES (Provided by user):
${expectedOutcomes && expectedOutcomes.trim() ? expectedOutcomes.trim() : '(None provided)'}

OBSERVED INTERACTIVE ELEMENTS (${elements.length} elements):
${JSON.stringify(elements, null, 2)}

PAGE SIGNALS & FEEDBACK CONTAINERS (${pageSignals.length} signals):
${JSON.stringify(pageSignals, null, 2)}

INSTRUCTIONS:
1. Analyze the requirement and break it down into distinct test scenarios covering positive paths, negative paths, empty inputs, or boundary cases as demanded by the requirement.
2. For each scenario:
   - Categorize accurately: "positive", "negative_invalid_input", "negative_empty", "boundary", or "other".
   - Generate ordered steps with valid action types ('fill', 'click', 'select', 'press'). Every step's targetDescription must match an observed element.
   - For positive cases, use credentials from TEST DATA. For negative cases, use representative invalid values. An empty value is allowed only in negative_empty scenarios, and a click-only scenario with no fill steps is also valid for that category.
   - Provide realistic assertions using ONLY 'url_contains', 'element_visible', 'element_text', or 'no_error'.
   - Determine oracle_confidence: "high" if assertions target observed elements/signals or user-specified expected outcomes; "low" if expected outcome is not observable pre-submit (set flag "outcome_unobservable").
   - Do NOT produce duplicate or near-duplicate scenarios.

Respond ONLY with a valid JSON object matching the schema below:
{
  "scenarios": [
    {
      "name": "Concise scenario title",
      "description": "Short explanation of the test objective",
      "category": "positive | negative_invalid_input | negative_empty | boundary | other",
      "isPositive": true,
      "preconditions": ["Page is loaded at target URL"],
      "steps": [
        {
          "order": 1,
          "action": {
            "type": "fill",
            "target_description": "#field-a",
            "value": "user@example.test"
          },
          "targetDescription": "Field A input"
        }
      ],
      "assertions": [
        {
          "type": "element_visible",
          "target": "#container-x",
          "description": "Verify container X is visible"
        }
      ],
      "oracle_confidence": "high",
      "oracle_confidence_reason": "Target container is verified from observed elements or page signals",
      "validationFlags": []
    }
  ]
}`;
  }

  /**
   * Main entry point: generate test scenarios from requirement and compact observation.
   */
  async generateFromRequirement(
    url: string,
    pageTitle: string,
    requirement: string,
    elements: CompactElement[],
    pageSignals: PageSignal[],
    testData?: string,
    expectedOutcomes?: string,
    options: RequirementGeneratorOptions = {}
  ): Promise<GenerationRunResult> {
    const runId = crypto.randomUUID();
    const systemPrompt = RequirementTestGenerator.getSystemPrompt();
    const systemPromptHash = crypto.createHash('sha256').update(systemPrompt).digest('hex');

    const userPrompt = RequirementTestGenerator.getUserPrompt(
      url,
      pageTitle,
      requirement,
      testData,
      expectedOutcomes,
      elements,
      pageSignals
    );

    const request: LLMRequest = {
      systemPrompt,
      userPrompt,
      temperature: 0.0,
      maxTokens: options.maxTokens ?? DEFAULT_GENERATOR_MAX_TOKENS,
      responseSchema: GEMINI_SCENARIOS_RESPONSE_SCHEMA,
    };

    const generatedAt = new Date().toISOString();
    const startTime = Date.now();
    let latencyMs = 0;
    let llmResponse;
    let rawContent = '';

    const effectiveModel =
      request.model ??
      this.llmClient.getEffectiveModel?.() ??
      null;

    // 1. Dedicated try/catch for LLM completion only
    try {
      llmResponse = await this.llmClient.complete(request);
      latencyMs = Date.now() - startTime;
    } catch (err) {
      const errorLatencyMs = Date.now() - startTime;
      // Isolate recordGenerationRun so write failures do not mask original LLM error
      try {
        this.recordGenerationRun({
          requirement,
          testData: testData ?? null,
          expectedOutcomes: expectedOutcomes ?? null,
          url,
          promptVersion: PROMPT_VERSION,
          systemPromptHash,
          requestedModel: effectiveModel,
          servedModelVersion: null,
          generatedAt,
          tokenUsage: null,
          latencyMs: errorLatencyMs,
          rawResponse: null,
          cleanedResponse: null,
          error: (err as any)?.message ?? String(err),
          label: options.label,
        }, options.runsDir);
      } catch (recordErr) {
        console.error('Failed to record error generation run:', (recordErr as any)?.message ?? String(recordErr));
      }
      throw err;
    }

    // Capture verbatim rawResponse and stripped cleanedResponse
    const rawResponse = llmResponse.content;
    rawContent = llmResponse.content
      .replace(/^```json\s*/m, '')
      .replace(/^```\s*/m, '')
      .replace(/\s*```$/m, '')
      .trim();

    // 2. Dedicated try/catch for recording successful run
    let runRecordError: string | null = null;
    try {
      this.recordGenerationRun({
        requirement,
        testData: testData ?? null,
        expectedOutcomes: expectedOutcomes ?? null,
        url,
        promptVersion: PROMPT_VERSION,
        systemPromptHash,
        requestedModel: effectiveModel,
        servedModelVersion: llmResponse.model,
        generatedAt,
        tokenUsage: {
          inputTokens: llmResponse.usage?.inputTokens ?? 0,
          outputTokens: llmResponse.usage?.outputTokens ?? 0,
          thinkingTokens: llmResponse.usage?.thinkingTokens ?? 0,
          totalTokens: llmResponse.usage?.totalTokens ?? 0,
        },
        latencyMs,
        rawResponse,
        cleanedResponse: rawContent,
        error: null,
        label: options.label,
      }, options.runsDir);
    } catch (recordErr) {
      runRecordError = (recordErr as any)?.message ?? String(recordErr);
      console.error('Failed to record successful generation run:', runRecordError);
    }

    let parsedResponse: { scenarios?: RawGeneratedScenario[] } = {};
    try {
      parsedResponse = JSON.parse(rawContent);
    } catch (err) {
      log.error({ event: 'json_parse_error', error: String(err), raw: rawContent }, 'Failed to parse Gemini JSON response');
      throw new Error(`Gemini response is not valid JSON: ${String(err)}`);
    }

    const rawScenarios = Array.isArray(parsedResponse.scenarios) ? parsedResponse.scenarios : [];
    log.info(
      { event: 'scenarios_received', count: rawScenarios.length, model: llmResponse.model },
      `Gemini produced ${rawScenarios.length} scenarios`
    );

    // Context for deterministic validation
    const validationContext: ValidationContext = {
      url,
      requirement,
      testData,
      expectedOutcomes,
      observedElements: elements,
      pageSignals,
    };

    const validatedScenarios: Array<{
      scenario: ExperimentScenario;
      verdict: ScenarioValidationVerdict;
      meta: GenerationMetadata;
    }> = [];

    const existingVerdicts: ScenarioValidationVerdict[] = [];

    let totalGroundedRatio = 0;
    let zodValidCount = 0;
    let weakOracleCount = 0;
    const oracleConfidenceDist = { high: 0, medium: 0, low: 0 };

    for (const raw of rawScenarios) {
      const verdict = this.validator.validate(raw, validationContext, existingVerdicts);
      existingVerdicts.push(verdict);

      totalGroundedRatio += verdict.groundedStepRatio;
      if (verdict.zodValid) zodValidCount++;
      oracleConfidenceDist[verdict.oracleConfidence]++;
      if (verdict.validationFlags.includes('weak_oracle')) {
        weakOracleCount++;
      }

      const meta: GenerationMetadata = {
        model: llmResponse.model,
        modelVersion: llmResponse.model,
        promptVersion: PROMPT_VERSION,
        systemPromptHash,
        prompt: { systemPrompt, userPrompt },
        rawResponse: rawContent,
        tokenUsage: {
          inputTokens: llmResponse.usage?.inputTokens ?? 0,
          outputTokens: llmResponse.usage?.outputTokens ?? 0,
          thinkingTokens: llmResponse.usage?.thinkingTokens ?? 0,
          totalTokens: llmResponse.usage?.totalTokens ?? 0,
        },
        latencyMs,
        groundedStepRatio: verdict.groundedStepRatio,
        validationFlags: verdict.validationFlags,
        oracleConfidence: verdict.oracleConfidence,
        accepted: verdict.accepted,
        generatedAt: new Date().toISOString(),
      };

      // Wrap in ExperimentScenario
      const experimentScenario: ExperimentScenario = {
        id: verdict.scenarioId,
        category: 'generated',
        mutation: null,
        testCase: verdict.testCase ?? ({} as any),
      };

      validatedScenarios.push({
        scenario: experimentScenario,
        verdict,
        meta,
      });
    }

    const generatedCount = rawScenarios.length;
    const acceptedCount = validatedScenarios.filter((s) => s.verdict.accepted).length;
    const verifiedCount = validatedScenarios.filter(
      (s) =>
        s.verdict.accepted &&
        !s.verdict.validationFlags.includes('weak_oracle') &&
        !s.verdict.validationFlags.includes('outcome_unobservable')
    ).length;

    const coverageGaps = checkCoverageGaps(validatedScenarios.map((s) => s.verdict), validationContext);
    for (const s of validatedScenarios) {
      (s.meta as any).coverageGaps = coverageGaps;
    }

    const avgGroundedRatio = generatedCount > 0 ? totalGroundedRatio / generatedCount : 0;
    const zodValidRate = generatedCount > 0 ? zodValidCount / generatedCount : 0;

    const metrics = {
      generatedCount,
      acceptedCount,
      verifiedCount,
      weakOracleCount,
      zodValidRate,
      groundedStepRatio: avgGroundedRatio,
      oracleConfidenceDist,
      llmCalls: 1,
      inputTokens: llmResponse.usage?.inputTokens ?? 0,
      outputTokens: llmResponse.usage?.outputTokens ?? 0,
      thinkingTokens: llmResponse.usage?.thinkingTokens ?? 0,
      totalTokens: llmResponse.usage?.totalTokens ?? 0,
      latencyMs,
    };

    // Save accepted scenarios to experiments/generated/ if requested
    if (options.saveScenarios !== false && acceptedCount > 0) {
      const outDir = options.outputDir ?? this.defaultOutputDir;
      this.saveScenarios(validatedScenarios.filter((s) => s.verdict.accepted), outDir);
    }

    return {
      runId,
      requirement,
      testData,
      expectedOutcomes,
      url,
      metrics,
      model: llmResponse.model,
      scenarios: validatedScenarios,
      rawJson: rawContent,
      runRecordError,
    };
  }

  /**
   * Save accepted scenarios and sidecar metadata to target directory
   */
  private saveScenarios(
    scenarios: Array<{
      scenario: ExperimentScenario;
      verdict: ScenarioValidationVerdict;
      meta: GenerationMetadata;
    }>,
    outDir: string
  ): void {
    if (!fs.existsSync(outDir)) {
      fs.mkdirSync(outDir, { recursive: true });
    }

    for (const item of scenarios) {
      const scenarioPath = path.join(outDir, `${item.verdict.scenarioId}.json`);
      const metaPath = path.join(outDir, `${item.verdict.scenarioId}.meta.json`);

      fs.writeFileSync(scenarioPath, JSON.stringify(item.scenario, null, 2), 'utf-8');
      fs.writeFileSync(metaPath, JSON.stringify(item.meta, null, 2), 'utf-8');

      log.info(
        { event: 'scenario_saved', id: item.verdict.scenarioId, path: scenarioPath },
        `Saved accepted scenario to ${scenarioPath}`
      );
    }
  }

  /**
   * Save durable record of generation run (success or failure) to data/generation-runs/
   */
  private recordGenerationRun(data: GenerationRunRecord, runsDirOverride?: string): void {
    const runsDir = runsDirOverride ? path.resolve(runsDirOverride) : path.resolve(process.cwd(), 'data/generation-runs');
    if (!fs.existsSync(runsDir)) {
      fs.mkdirSync(runsDir, { recursive: true });
    }
    const safeTs = data.generatedAt.replace(/:/g, '-');
    const label = data.label || 'live';
    const filename = `${safeTs}_${data.promptVersion}_${label}.json`;
    const targetFile = path.join(runsDir, filename);
    fs.writeFileSync(targetFile, JSON.stringify(data, null, 2), 'utf-8');
    log.info({ event: 'generation_run_saved', path: targetFile }, `Saved generation run to ${targetFile}`);
  }
}

