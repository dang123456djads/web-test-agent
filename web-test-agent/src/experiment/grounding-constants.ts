import type { GroundingConfig } from '../grounding/types';
import type { SelfHealingConfig } from '../healing/types';

// ============================================================
// Grounding constants – web-test-agent / src/experiment/grounding-constants.ts
// The hand-chosen constants behind RQ2, gathered so a sensitivity run
// can override them. Only the mutation CLI reads overrides (flags or
// WTA_* environment variables); with none, the engines get no extra
// config and behave exactly as before. The defaults below restate the
// engines' own defaults; they are not read by the engines.
// ============================================================

export interface GroundingConstants {
  /** Minimum score to accept a candidate (grounding and healing) */
  confidenceThreshold: number;
  /** Two different elements closer than this are ambiguous (grounding and healing) */
  ambiguityGap: number;
  /** Added to a grounding candidate whose locator matches exactly one element */
  uniqueBonusGrounding: number;
  /** Added to a healing candidate whose locator matches exactly one element */
  uniqueBonusHealing: number;
  /** Weight of the description match in the ranking score; stability weight = 1 - matchWeight */
  matchWeight: number;
}

export type GroundingOverrides = Partial<GroundingConstants>;

export const DEFAULT_GROUNDING_CONSTANTS: Readonly<GroundingConstants> = {
  confidenceThreshold: 0.75,
  ambiguityGap: 0.15,
  uniqueBonusGrounding: 0.05,
  uniqueBonusHealing: 0.1,
  matchWeight: 0.7,
};

export const GROUNDING_OVERRIDE_ENV: Readonly<Record<keyof GroundingConstants, string>> = {
  confidenceThreshold: 'WTA_GROUNDING_THRESHOLD',
  ambiguityGap: 'WTA_AMBIGUITY_GAP',
  uniqueBonusGrounding: 'WTA_UNIQUE_BONUS_GROUNDING',
  uniqueBonusHealing: 'WTA_UNIQUE_BONUS_HEALING',
  matchWeight: 'WTA_WEIGHT_MATCH',
};

export const GROUNDING_OVERRIDE_FLAGS: Readonly<Record<string, keyof GroundingConstants>> = {
  '--threshold': 'confidenceThreshold',
  '--ambiguity-gap': 'ambiguityGap',
  '--unique-bonus-grounding': 'uniqueBonusGrounding',
  '--unique-bonus-healing': 'uniqueBonusHealing',
  '--match-weight': 'matchWeight',
};

/** A constant value in [0, 1]; throws with the source name otherwise */
export function parseConstant(raw: string, source: string): number {
  const value = Number(raw);
  if (raw.trim() === '' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`${source} must be a number between 0 and 1, got "${raw}"`);
  }
  return value;
}

/** Overrides from WTA_* variables; only those that are set */
export function overridesFromEnv(env: Record<string, string | undefined>): GroundingOverrides {
  const out: GroundingOverrides = {};
  for (const [key, name] of Object.entries(GROUNDING_OVERRIDE_ENV) as Array<[keyof GroundingConstants, string]>) {
    const raw = env[name];
    if (raw !== undefined && raw !== '') out[key] = parseConstant(raw, name);
  }
  return out;
}

export function effectiveConstants(overrides: GroundingOverrides = {}): GroundingConstants {
  return { ...DEFAULT_GROUNDING_CONSTANTS, ...overrides };
}

/** Stability weight for a match weight, without float noise (1 - 0.7 = 0.30000000000000004) */
export function stabilityWeightFor(matchWeight: number): number {
  return Number((1 - matchWeight).toFixed(10));
}

/** GroundingEngine config fields for the overrides; empty when there are none */
export function groundingConfigFrom(overrides: GroundingOverrides = {}): Partial<GroundingConfig> {
  const out: Partial<GroundingConfig> = {};
  if (overrides.confidenceThreshold !== undefined) out.confidenceThreshold = overrides.confidenceThreshold;
  if (overrides.ambiguityGap !== undefined) out.ambiguityThreshold = overrides.ambiguityGap;
  if (overrides.uniqueBonusGrounding !== undefined) out.uniqueBonus = overrides.uniqueBonusGrounding;
  if (overrides.matchWeight !== undefined) {
    out.matchWeight = overrides.matchWeight;
    out.stabilityWeight = stabilityWeightFor(overrides.matchWeight);
  }
  return out;
}

/** SelfHealingEngine config fields for the overrides; empty when there are none */
export function healingConfigFrom(overrides: GroundingOverrides = {}): Partial<SelfHealingConfig> {
  const out: Partial<SelfHealingConfig> = {};
  if (overrides.confidenceThreshold !== undefined) out.confidenceThreshold = overrides.confidenceThreshold;
  if (overrides.ambiguityGap !== undefined) out.ambiguityThreshold = overrides.ambiguityGap;
  if (overrides.uniqueBonusHealing !== undefined) out.uniqueBonus = overrides.uniqueBonusHealing;
  if (overrides.matchWeight !== undefined) {
    out.matchWeight = overrides.matchWeight;
    out.stabilityWeight = stabilityWeightFor(overrides.matchWeight);
  }
  return out;
}

/** One line naming every constant, e.g. for report headers */
export function describeConstants(overrides: GroundingOverrides = {}): string {
  const c = effectiveConstants(overrides);
  const changed = Object.keys(overrides);
  return (
    `threshold ${c.confidenceThreshold}, ambiguity gap ${c.ambiguityGap}, ` +
    `unique bonus grounding ${c.uniqueBonusGrounding} / healing ${c.uniqueBonusHealing}, ` +
    `weights match ${c.matchWeight} / stability ${stabilityWeightFor(c.matchWeight)}` +
    (changed.length > 0 ? ` (overridden: ${changed.join(', ')})` : ' (all defaults)')
  );
}
