/**
 * Unit Tests – overridable grounding constants (sensitivity analysis)
 * Defaults must stay exactly as before; overrides must reach the engines.
 */

import {
  DEFAULT_GROUNDING_CONSTANTS,
  describeConstants,
  effectiveConstants,
  groundingConfigFrom,
  healingConfigFrom,
  overridesFromEnv,
  parseConstant,
  stabilityWeightFor,
} from '../../src/experiment/grounding-constants';
import { CandidateRanker } from '../../src/grounding/ranking';
import { GroundingEngine } from '../../src/grounding/grounding-engine';
import { HealingStrategyResolver } from '../../src/healing/healing-strategy';
import { HealingValidator } from '../../src/healing/healing-validator';
import { HealingMemory } from '../../src/healing/healing-memory';
import { SelfHealingEngine } from '../../src/healing/self-healing-engine';
import { parseMutationArgs } from '../../src/mutations/cli';
import { buildMutationMarkdown } from '../../src/mutations/mutation-report';
import { GroundingCandidateWithEvidence } from '../../src/grounding/types';

const candidate = (strategy: GroundingCandidateWithEvidence['strategy'], score: number, locator: string) =>
  ({ strategy, score, locator, evidence: [] }) as unknown as GroundingCandidateWithEvidence;

describe('defaults are unchanged', () => {
  it('restates the engines\' own constants', () => {
    expect(DEFAULT_GROUNDING_CONSTANTS).toEqual({
      confidenceThreshold: 0.75,
      ambiguityGap: 0.15,
      uniqueBonusGrounding: 0.05,
      uniqueBonusHealing: 0.1,
      matchWeight: 0.7,
    });
  });

  it('passes nothing to the engines when there are no overrides', () => {
    expect(groundingConfigFrom({})).toEqual({});
    expect(healingConfigFrom({})).toEqual({});
    expect(groundingConfigFrom()).toEqual({});
    expect(overridesFromEnv({})).toEqual({});
  });

  it('ranks with exactly the old formula: score * 0.7 + stability * 0.3', () => {
    const inputs = [candidate('id', 0.55, '#a'), candidate('text', 0.83, '#b'), candidate('css', 0.4, '#c')];
    const ranked = new CandidateRanker().rankCandidates(inputs.map((c) => ({ ...c }))).ranked;
    const stability: Record<string, number> = { id: 1.0, text: 0.75, css: 0.65 };
    const expected = inputs.map((c) => ({
      locator: c.locator,
      score: Math.round(Math.min(1.0, c.score * 0.7 + stability[c.strategy] * 0.3) * 1000) / 1000,
    }));
    for (const e of expected) {
      expect(ranked.find((r) => r.locator === e.locator)!.score).toBe(e.score);
    }
  });

  it('keeps the engine defaults: grounding 0.75 / 0.15 / +0.05, healing 0.75 / 0.15 / +0.10, weights 0.7 / 0.3', () => {
    const grounding = (new GroundingEngine() as any).config;
    expect(grounding).toMatchObject({
      confidenceThreshold: 0.75,
      ambiguityThreshold: 0.15,
      uniqueBonus: 0.05,
      matchWeight: 0.7,
      stabilityWeight: 0.3,
    });
    const healing = (new HealingStrategyResolver(new HealingValidator(), new HealingMemory()) as any).config;
    expect(healing).toMatchObject({
      confidenceThreshold: 0.75,
      ambiguityThreshold: 0.15,
      uniqueBonus: 0.1,
      matchWeight: 0.7,
      stabilityWeight: 0.3,
    });
    const engine = (new SelfHealingEngine() as any).config;
    expect(engine).toMatchObject({ confidenceThreshold: 0.75, ambiguityThreshold: 0.15, uniqueBonus: 0.1 });
  });

  it('a match weight of 0.7 maps back to a stability weight of exactly 0.3', () => {
    expect(1 - 0.7).not.toBe(0.3); // why stabilityWeightFor rounds
    expect(stabilityWeightFor(0.7)).toBe(0.3);
    expect(stabilityWeightFor(0.6)).toBe(0.4);
  });
});

describe('overrides take effect', () => {
  it('maps every constant onto the grounding and healing configs', () => {
    const o = { confidenceThreshold: 0.8, ambiguityGap: 0.05, uniqueBonusGrounding: 0, uniqueBonusHealing: 0.2, matchWeight: 0.5 };
    expect(groundingConfigFrom(o)).toEqual({
      confidenceThreshold: 0.8,
      ambiguityThreshold: 0.05,
      uniqueBonus: 0,
      matchWeight: 0.5,
      stabilityWeight: 0.5,
    });
    expect(healingConfigFrom(o)).toEqual({
      confidenceThreshold: 0.8,
      ambiguityThreshold: 0.05,
      uniqueBonus: 0.2,
      matchWeight: 0.5,
      stabilityWeight: 0.5,
    });
  });

  it('reaches the engines and the ranking score', () => {
    expect((new GroundingEngine(groundingConfigFrom({ uniqueBonusGrounding: 0.1 })) as any).config.uniqueBonus).toBe(0.1);
    const resolver = new HealingStrategyResolver(
      new HealingValidator(),
      new HealingMemory(),
      healingConfigFrom({ uniqueBonusHealing: 0, confidenceThreshold: 0.65 })
    );
    expect((resolver as any).config).toMatchObject({ uniqueBonus: 0, confidenceThreshold: 0.65 });

    const ranker = new CandidateRanker(groundingConfigFrom({ matchWeight: 0.5 }));
    const [top] = ranker.rankCandidates([candidate('id', 0.6, '#x')]).ranked;
    expect(top.score).toBe(Math.round((0.6 * 0.5 + 1.0 * 0.5) * 1000) / 1000);
  });

  it('a smaller ambiguity gap stops flagging two close candidates', () => {
    const close = () => [candidate('id', 0.8, '#a'), candidate('id', 0.7, '#b')];
    expect(new CandidateRanker().rankCandidates(close(), false).ambiguous).toBe(true);
    expect(new CandidateRanker(groundingConfigFrom({ ambiguityGap: 0.05 })).rankCandidates(close(), false).ambiguous).toBe(false);
  });

  it('reads WTA_* variables (and nothing else from the environment) and CLI flags', () => {
    expect(
      overridesFromEnv({ WTA_GROUNDING_THRESHOLD: '0.8', WTA_WEIGHT_MATCH: '0.6', WTA_UNRELATED: 'x', GEMINI_API_KEY: 'ignored' })
    ).toEqual({ confidenceThreshold: 0.8, matchWeight: 0.6 });
    const args = parseMutationArgs(['--config', 'full-agent', '--no-llm', '--threshold', '0.85', '--unique-bonus-healing', '0.2']);
    expect(args.groundingOverrides).toEqual({ confidenceThreshold: 0.85, uniqueBonusHealing: 0.2 });
    expect(parseMutationArgs(['--config', 'full-agent']).groundingOverrides).toEqual({});
  });

  it('rejects values outside [0, 1]', () => {
    expect(() => parseConstant('1.5', '--threshold')).toThrow('--threshold must be a number between 0 and 1, got "1.5"');
    expect(() => parseMutationArgs(['--match-weight', 'abc'])).toThrow(/--match-weight must be a number between 0 and 1/);
    expect(() => overridesFromEnv({ WTA_AMBIGUITY_GAP: '-0.1' })).toThrow(/WTA_AMBIGUITY_GAP/);
  });

  it('states the constants of every run in the report header', () => {
    expect(describeConstants({})).toBe(
      'threshold 0.75, ambiguity gap 0.15, unique bonus grounding 0.05 / healing 0.1, weights match 0.7 / stability 0.3 (all defaults)'
    );
    const md = buildMutationMarkdown({
      generatedAt: '2026-11-04T00:00:00.000Z',
      scenariosPath: 'x.json',
      repeat: 1,
      llmModel: null,
      groundingConstants: { effective: effectiveConstants({ matchWeight: 0.6 }), overridden: ['matchWeight'] },
      catalog: [],
      records: [],
      metrics: [],
    });
    expect(md).toContain('- Grounding constants: threshold 0.75, ambiguity gap 0.15, unique bonus grounding 0.05 / healing 0.1, weights match 0.6 / stability 0.4 (overridden: matchWeight)');
  });
});
