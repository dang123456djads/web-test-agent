# System Prompt Registry (Thesis RQ1 Slice 1)

This registry records all system prompt versions used in the requirement-based scenario generator (`src/generator/requirement-generator.ts`), their exact text, SHA-256 digests, and provenance.

## Prompt Versions

| Version | File | SHA-256 Digest | Provenance / Source |
|---|---|---|---|
| **rq1-slice1-v1.2** | `rq1-slice1-v1.2.txt` | `d305a0377c418fe9b6a622948185e23aa5c2916c9ac54e28ae520bbd6fe7742d` | Initial slice 1 implementation (task log line 390 in conversation `c9b491a6-8a82-46ae-9f28-796b2311e3d6`) |
| **rq1-slice1-v1.3** | `rq1-slice1-v1.3.txt` | `a16c0cd8f3641b02a8fa51ca052ee524e5ed37018f2e77c87755bb9e349379eb` | Added positive scenario oracle rule for unobservable outcomes (task log lines 429–434 in `c9b491a6-8a82-46ae-9f28-796b2311e3d6`) |
| **rq1-slice1-v1.4** | `rq1-slice1-v1.4.txt` | `a954e244c5054331c7eb92f0c67b6f9351407319dfed4a1ebd201101edc0b057` | Added negative scenario empty-value and click-only rules (active codebase in `src/generator/requirement-generator.ts`; task log lines 922–945) |

## Hash Verification

All computed SHA-256 digests match the reported digests verbatim:
- v1.2: `d305a0377c418fe9b6a622948185e23aa5c2916c9ac54e28ae520bbd6fe7742d` (Matches earlier reported hash)
- v1.3: `a16c0cd8f3641b02a8fa51ca052ee524e5ed37018f2e77c87755bb9e349379eb` (Matches earlier reported hash)
- v1.4: `a954e244c5054331c7eb92f0c67b6f9351407319dfed4a1ebd201101edc0b057` (Matches earlier reported hash)
