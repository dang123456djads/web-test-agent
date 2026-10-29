# Root Cause Analysis: M10 Grounding-Only Failure

## 1. Discrepancy in `llmFallbackCount`

In the new metrics JSON for the `grounding-only` run, the `llmFallbackCount` is **still 0**. 

The failure is **not** due to a Gemini 503 error. In `src/experiment/experiment-runner.ts`, the `GroundingEngine` for `grounding-only` mode is instantiated *without* an `llmClient`. Because `this.llmFallback` is `null`, it is structurally impossible for it to invoke the LLM. 

When a candidate score falls below the `0.75` confidence threshold in this configuration, it simply fails the step immediately.

## 2. Candidate Scores Comparison

I traced the exact execution of candidate scoring for the target `"Click Login button"` against the mutated element `#login-submit`. 

The base heuristic score for this element is **`0.55`** (Token overlap `0.40` + Action affinity `0.15`).

Here is what happens during the GroundingEngine pipeline:

### a. Current Code (Fixed)
1. **First Rank (Weighted):** `0.55 * 0.7 + 0.9 * 0.3` = **`0.655`**
2. **Live Validation (Unique Element):** `0.655 + 0.05` = **`0.705`**
3. **Second Rank (Unweighted - `applyWeights=false`):** **`0.705`**
4. **Final Result:** `0.705 < 0.75` threshold → **FAIL**.

### b. Reverted Code (Original Bug)
1. **First Rank (Weighted):** `0.55 * 0.7 + 0.9 * 0.3` = **`0.655`**
2. **Live Validation (Unique Element):** `0.655 + 0.05` = **`0.705`**
3. **Second Rank (Double-Weighted):** `0.705 * 0.7 + 0.9 * 0.3` = `0.4935 + 0.27` = **`0.7635`**
4. **Final Result:** `0.7635 >= 0.75` threshold → **PASS**.

## 3. Why My Earlier Conclusion Was Wrong

My previous conclusion was wrong because I assumed the bug only affected minor score gaps. I completely missed that the **double-weighting bug** in `ranking.ts` artificially inflated the score of the `#login-submit` locator by adding the strategy weight (`0.9 * 0.3 = 0.27`) **twice**. 

This double-application mathematically inflated a failing heuristic score of `0.705` into a passing score of `0.7635`, barely pushing it over the `0.75` threshold. This allowed the `grounding-only` configuration to bypass the missing LLM Fallback and register a false "PASS".

## 4. Conclusion: Thesis Validity

**The 100% result from Oct 4 is mathematically invalid and must be discarded.** 

The `grounding-only` heuristic engine is NOT robust enough to handle the ID mutation on its own. The only reason it succeeded previously was a math error in the ranking logic. The current `87.5%` pass rate accurately reflects the true baseline capability of the heuristic engine without LLM assistance. We must re-run M10 and report the new, correct numbers for the thesis.
