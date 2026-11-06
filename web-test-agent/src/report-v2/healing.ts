import type { GroundingCandidate } from '../models/schemas';
import type { HealingCandidate } from './model';

// ============================================================
// Healing candidates for the report – src/report-v2/healing.ts
// The grounding engine scores one candidate per (element, strategy), so
// the same input often shows up three times (#email, input[name=email],
// label "Email"). The report lists distinct ELEMENTS: the best-scoring
// locator of each, with the other locators that matched it, and says when
// only one element matched at all.
// ============================================================

/** Identity of the element behind a candidate (not of the locator) */
export function elementKey(c: Pick<GroundingCandidate, 'element' | 'locator'>): string {
  const e = c.element;
  if (!e) return `locator:${c.locator}`;
  if (e.xpath) return `xpath:${e.xpath}`;
  if (e.css_selector) return `css:${e.css_selector}`;
  const box = e.bounding_box ? `${Math.round(e.bounding_box.x)},${Math.round(e.bounding_box.y)},${Math.round(e.bounding_box.width)}x${Math.round(e.bounding_box.height)}` : '';
  return ['attrs', e.tag, e.id ?? '', e.name ?? '', e.type ?? '', e.text ?? '', e.aria_label ?? '', e.placeholder ?? '', box].join('|');
}

export function distinctCandidates(
  candidates: ReadonlyArray<Pick<GroundingCandidate, 'element' | 'locator' | 'strategy' | 'score'>>,
  max = 3
): { top: HealingCandidate[]; distinctElements: number } {
  const groups = new Map<string, HealingCandidate>();
  for (const c of [...candidates].sort((a, b) => b.score - a.score)) {
    const key = elementKey(c);
    const g = groups.get(key);
    if (!g) groups.set(key, { locator: c.locator, strategy: c.strategy, score: Math.round(c.score * 1000) / 1000 });
    else if (c.locator !== g.locator && !(g.alsoMatchedBy ?? []).includes(c.locator)) g.alsoMatchedBy = [...(g.alsoMatchedBy ?? []), c.locator];
  }
  return { top: [...groups.values()].slice(0, max), distinctElements: groups.size };
}

/** Vietnamese note shown next to the candidates, or null when there is nothing to say */
export function candidatesNote(distinctElements: number | undefined, top: HealingCandidate[]): string | null {
  if (distinctElements === undefined) return null;
  if (distinctElements === 0) return 'Không có phần tử nào khớp mô tả.';
  if (distinctElements === 1) {
    const ways = 1 + (top[0]?.alsoMatchedBy?.length ?? 0);
    return ways > 1
      ? `Chỉ có 1 phần tử khớp mô tả (tìm thấy qua ${ways} locator khác nhau); không có phần tử thay thế nào để so sánh.`
      : 'Chỉ có 1 phần tử khớp mô tả; không có phần tử thay thế nào để so sánh.';
  }
  return null;
}
