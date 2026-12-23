/**
 * Plan addendum v1.8: which elements the content observer adds, and the registered
 * decision rule. Local Chromium on inline HTML; no LLM, no files.
 */
import { Browser, chromium } from 'playwright';
import { DomObserver } from '../../src/observer/dom-observer';
import { ContentDomObserver, isContentSignal } from '../../src/rq3/content-observer';
import { Arm, compareSet, mechanism, TARGET_DEFECTS } from '../../src/rq3/observation-compare';

describe('ContentDomObserver', () => {
  let browser: Browser;
  beforeAll(async () => { browser = await chromium.launch(); });
  afterAll(async () => { await browser.close(); });

  test('adds only visible display elements with a unique id and text of their own', async () => {
    const page = await browser.newPage();
    await page.setContent(`
      <h1 id="title">Shop</h1><h2>Cart <span id="in-heading">x</span></h2>
      <p id="total">Total: <b id="amount">12</b></p>
      <span>no id</span>
      <div id="wrapper"><span>text only in a child</span></div>
      <span id="hidden" style="display:none">h</span><span id="empty"> </span>
      <span id="twice">a</span><span id="twice">b</span>
      <button id="buy">Buy <i id="in-button">now</i></button><label id="lbl">Name</label>
      <div id="error-box">bad</div><div role="status" id="state">ok</div>`);
    const standard = await new DomObserver().observeCompact(page);
    const extended = await new ContentDomObserver().observeCompact(page);
    const added = extended.pageSignals.filter(isContentSignal);
    expect(added.map((s) => [s.selector, s.text])).toEqual([['#total', 'Total: 12'], ['#amount', '12']]);
    expect(extended.pageSignals.filter((s) => !isContentSignal(s))).toEqual(standard.pageSignals);
    expect(extended.elements).toEqual(standard.elements);
    await page.close();
  });
});

describe('registered decision rule', () => {
  const [a, b, c, d] = TARGET_DEFECTS;
  /** kills: defect -> generations that detect it */
  const arm = (kills: Record<string, number[]>): Arm => ({
    scenarios: [1, 2, 3].map((repeat) => ({ id: `s${repeat}`, specId: 'counter', repeat, checksContent: repeat === 1, outcomeUnobservable: false })),
    validIds: ['s1', 's2'],
    cells: Object.fromEntries([a, b, c, d, 'other'].map((x) => [x, Object.fromEntries([1, 2, 3].map((g) => [`s${g}`, kills[x]?.includes(g) ? 'killed' : 'survived']))])),
  });
  const none = arm({});

  test('two targets in two generations support the hypothesis; less is partial; none is not', () => {
    expect(compareSet(arm({ [a]: [1, 2], [b]: [1, 2] }), none, none).verdict).toBe('supported');
    expect(compareSet(arm({ [a]: [1, 2, 3] }), none, none).verdict).toBe('partial');
    expect(compareSet(arm({ [a]: [1], [b]: [2], [c]: [3] }), none, none).verdict).toBe('partial');
    expect(compareSet(arm({ other: [1, 2, 3] }), none, none).verdict).toBe('not_supported');
  });

  test('a target the concurrent control also detects earns no credit and is reported as drift', () => {
    const r = compareSet(arm({ [a]: [1, 2, 3], [b]: [1, 2, 3] }), none, arm({ [a]: [2] }));
    expect(r.verdict).toBe('partial');
    expect(r.creditedTargets[1]).toEqual([b]);
    expect(r.drift).toEqual([a]);
  });

  test('gains and losses over all defects are both reported', () => {
    const r = compareSet(arm({ [a]: [1] }), arm({ other: [1, 2, 3] }), none);
    expect([r.gained, r.lost]).toEqual([[a], ['other']]);
    expect(r.ddr).toEqual({ treatment: 1, historical: 1, total: 5, treatmentPerGeneration: [1, 0, 0], historicalPerGeneration: [1, 1, 1] });
  });

  test('mechanism counts only the given specs', () => {
    expect(mechanism(none, ['counter'])).toEqual({ accepted: 3, valid: 2, checksContent: 1, validChecksContent: 1, outcomeUnobservable: 0 });
    expect(mechanism(none, ['login']).accepted).toBe(0);
  });
});
