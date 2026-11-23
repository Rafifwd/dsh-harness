# ADR-0001: Single `tools.guard` Chain, Structural Review Classification, and Cache-Safe Routing

- **Status:** Accepted (`2026-11-23`)
- **Context:** Across `dsh-routingV2`, `dst-routing-v3`, and `dst-4`, three classes of orchestration failures occurred repeatedly: split-brain edits between workspace and installed plugin, false-positive review rejections based on prompt prose words, and prompt-cache breaks from mid-session system prompt mutations.

## Decisions

1. **Single Unified Package & Single `tools.guard` Owner**
   - `v3/plugin/index.js` is the canonical entry point exported directly by `dsh-harness`.
   - `v3/plugin/controller.mjs` owns the single `tools.guard` hook; other modules (`protocol-router.mjs`, `repeat-guard.mjs`) expose pure check/record methods called inside that chain.
2. **No Body-Word Classification for Reviews (`G2`)**
   - `review-gate.mjs` classifies review dispatches strictly by task `description` verbs and refuses `subagent_fork` self-review (`FORK_SELF_REVIEW`). Historical rule 4 (body keyword scan) rejected 5 valid work packets that cited `ship-protocol` rules.
3. **Suffix-Only `agent/pre-step` Directives**
   - `protocol-router.mjs` never mutates `systemPrompt` per turn or prepends messages; it appends a bounded trailing directive only when intent classification requires one, leaving the prefix cache untouched (`0%` cache break for `TRIVIAL_QA`).
4. **Foreground Child Settlement & Explicit Root Ownership**
   - Because DSH runs `subagent` in foreground (`one-shot`) mode returning `{ kind: 'foreground' }` without a `subagentId`, `controller.mjs` tracks `ownedRoots` and settles slots/review cycles on `tools/result` completion, while `persistence.mjs` splits reservation keys (`root|seq`) on `/[|#]/` and strips transient `roots` before flush.

## Consequences

- Fresh clones run `plugin-tests`, `test/*.mjs`, bridge unit tests, and mutation harnesses without needing sibling `../dsh-routingV2` checkouts.
- `agy acp` integration (`dst-4/ANTIGRAVITY-DI-DSH.md`) remains decoupled in `src/bridge/acp-agy/` as probe tooling until host wiring is scheduled in a subsequent release.
