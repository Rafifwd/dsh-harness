# X5 Acceptance Ledger — Optimasi DSH v4.1 (WP-A / WP-B / WP-C)

Status: **COMPLETE AND APPLIED.** Human permission was requested once via
`ask_user_question` and granted; all three live targets were written.

| # | Gate | Status | Evidence |
|---|---|---|---|
| 1 | Research / design record | **complete** | `docs/spec/ACTIVE-SPEC.md` — parameters with concrete numbers (window 40, edge 200, span 320, objective cap 1000, `NINE_MAX_TOKENS` 8192); every claim in the plan re-checked against `/home/rafif/Projects/bandingin-ds-glm/test-{1,2}` |
| 2 | Architecture | **complete** | 5 new pure helpers in `protocol-router.mjs` (`stripNonIntentBlocks`, `stripQuoteBlocks`, `extractIntentFrame`, `hasDbTableSignal`, `goalRoundObjective`); `tools.guard` ownership unchanged (still `controller.mjs` only) |
| 3 | Implementation | **complete** | 333 tests, 0 fail, 0 skipped on BOTH the workspace shim and the `--apply`-installed plugin |
| 4 | Behaviour verification | **complete** | `mutation-check.mjs` 6/6 killed; **new** `x5-mutate-intent-frame.mjs` 23/23 killed; ReDoS timing before/after recorded |
| 5 | Independent cross-family review | **complete** | Reviewer 2 `ag/claude-sonnet-5-5` PASS-WITH-CONCERNS, 8 findings, all 8 fixed. Reviewer 1 `ag/gemini-4-argon` **BLOCK**, 4 findings, all 4 fixed with regression tests. Both cross-family vs the `deepseek` author. |
| 6 | UI verification | **not-applicable** | Ships router logic, skill text, and a CLI patch; no user interface is built. |

## Scope requested by the human vs delivered

| Plan item | Delivered | Note |
|---|---|---|
| WP-A: remove `tabel`/`table` from `BACKEND_TOKENS`, add `DB_TABLE_RE` | yes | Deviation: the plan's literal rule ("no presentation word means backend") kept `tolong rapikan tabel itu` as backend work, so a DDL-verb requirement was used instead. Recorded in the spec. |
| WP-A: `extractIntentFrame` stripping fences + `===` blocks | yes | Plus a dangling-fence rule, length-gated so short bug reports are not swallowed |
| WP-A: `<goal_round>` Round 1 extraction | yes | Implemented as an `indexOf` parser after the regex proved unanchorable (see finding 4 below) |
| WP-A: >= 6 new subtests | **yes, 23** | Includes 5 negative and 8 boundary/concurrency tests |
| WP-B: SKILL.md <= 5.200 B, AGENTS <= 8.000 B | yes | 5.192 B and 7.717 B, measured with `wc -c` |
| WP-B: 11 `[restored]` markers | **NO — 5** | Declared divergence, see below |
| WP-C: patch file + verification for `max_tokens` | yes | `04-nine-api-max-tokens.patch` + 12-check verifier; applied with a timestamped backup |

## Real defects the gates caught (none would have shipped silently)

1. **ReDoS, cubic (blocker).** `QUOTE_BLOCK_RE` = `={3,}[^\n]*={3,}` took 6.4 s on
   a single 1,600-character line of `=`; 400 chars = 100 ms, 800 chars = 803 ms.
   One pasted separator line would have stalled every turn. Replaced with a
   linear line scanner; the same inputs now run in 0.02–0.23 ms.
2. **`table` over-admission, second path.** `create a markdown table` still
   classified as a database task, because the DDL branch allowed two words
   between verb and noun. Fixed with `DB_TABLE_DDL_GAP_VETO`.
3. **Context synthesised across the noun.** Searching `${before} ${after}` made
   `foreign tabel key` match `foreign key`. Sides are now searched separately.
4. **Round 2 goal envelope rescued by quoted text.** `Round: 2/256` followed by
   body text `See Round: 1/256` returned an objective, so a continuation round
   would have been treated as a fresh human instruction.
5. **Self-inflicted: duplicate export.** The installer is append-only, so
   re-listing old symbols produced `SyntaxError: Duplicate export of 'INTENTS'`
   and the plugin refused to load. Caught by the idempotency test.
6. **Self-inflicted: a false mutation report.** The first X5 mutation harness
   mutated a `/tmp` copy while the suite imported by relative path, so it
   reported 17/17 "SURVIVED" — a false "the tests are weak" signal. Corrected to
   mutate in place; that correction is what exposed 6 genuinely unpinned
   behaviours.

## DECLARED DIVERGENCE: `[restored]` is 5, not 11

Required by the brief: 11. Measured at baseline, before any edit:

```
$ grep -c '\[restored\]' config-patches/02-global-agents-v4.md   ->  5
$ grep -o '\[restored\]' ... | wc -l                             ->  5
$ grep -c '\[restored\]' ~/.dsh/AGENTS.md                        ->  5
```

"Eleven" counts restored review FINDINGS in `v4/reviews/WP4-GATE-OUTCOME.md`,
not marker occurrences. Adding 6 markers would mean inventing safety rules that
do not exist on this machine — precisely the false-completeness claim the WP-4
review was created to prevent. The gate therefore asserts `patch == live` (5 = 5)
and reports the brief's 11 as a divergence, not as a pass.

## Post-install verification (live machine)

```
$ ROUTING_PLUGIN=~/Projects/dsh-routingV2/index.js node plugin-tests/run.mjs
# tests 333 | pass 333 | fail 0 | skipped 0                     exit 0
$ node v4/evidence/mutation-check.mjs
6/6 mutations killed                                            exit 0
$ node v4/evidence/x5-adjudicate.mjs
9/11 CONFIRMED, 1 DECLARED divergence, 0 refuted                exit 0
$ diff v3/plugin/protocol-router.mjs ~/Projects/dsh-routingV2/protocol-router.mjs
(identical)
$ ~/.local/bin/nine-api chat "hive/deepseek-ai/deepseek-v4.1-flash-1017" "Reply with exactly: PATCHED-OK"
finish_reason: stop, content: 'PATCHED-OK', reasoning_tokens: 15   exit 0
```

## What could NOT be verified

- The benchmark's `2.6x`/`3.1x` long-context ratios rest on **two** measured
  points (17k and 120k tokens). The 50k–150k range in the docs is extrapolation
  and is labelled as such in `X4`.
- The GLM reviewer route (`hive/zai-org/glm-5.3-flash`) could not be driven as a
  `subagent` on this machine; it answers normally through `nine-api chat`. The
  code-review slot was filled by `ag/gemini-4-argon` instead, which is still
  cross-family. Not equivalent to the letter of the brief.
- Empirical effect on real sessions (false-positive rate of the new classifier
  below 5%) needs 10–20 real sessions; it is a Next Step, not a claim here.
