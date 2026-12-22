# Exploratory: RQ1 generation answered by a Claude Code session (2026-12-22)

**Not Gemini output. Not an official RQ1 result. Do not merge with `experiments/generated-rq3-v1.3/`.**

- Model: `claude-opus-5-6`, answering by hand-off files (`bridge/`) inside one chat session. Author's request in chat, 2026-12-22.
- Reused unchanged: prompt `rq1-slice1-v1.4`, validator, 10 frozen specs, driver `src/rq3/generate-cli.ts`.
- Commands: `npx ts-node scripts/rq1-claude-session.ts generate`, then `... clean` (clean page, 3 repeats, no defects enabled).

Why it cannot replace the registered runs:

1. The registered plan fixes the generator model to Gemini.
2. One repeat per spec: several answers from one session are not independent repeats.
3. The session had seen project files, including information about the seeded defects. These scenarios must not be used for RQ3.
4. The same session answered the detailed specs before the vague ones, so detailed vs vague is not a fair comparison.
5. No temperature control, no enforced response schema; token counts are 0 because they were not measured.
