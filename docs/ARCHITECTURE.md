# Architecture — `dsh-harness`

## 1. Design Goal & Tradeoffs

`dsh-harness` merges the DeepSeek Harness (DSH) routing plugin host adapter, nine pure guard and protocol-router modules, bridge adapters, and operational CLI tools into **one self-contained ESM package**.

Key architectural tradeoffs:

- **Single unified plugin (`v3/plugin/index.js`) over split-repo string patching:** Earlier versions split runtime logic between `~/Projects/dsh-routingV2` and `dst-routing-v3`, requiring a 1,073-line anchor-based patcher (`v3/install/apply-v3.mjs`) plus a re-export shim. Unifying both in one package removes sibling-directory runtime dependencies while keeping `apply-v3.mjs` as a tested legacy compatibility target.
- **Single `tools.guard` owner (`v3/plugin/controller.mjs`):** All runtime checks (`evaluateToolContractHints`, `pathGuard`, `protocolRouter.checkWrite`, `repeatGuard`, `evaluateReviewDispatch`, `evaluateDispatchShape`, parent write tracking, and `SlotBook` concurrency caps) execute in one deterministic order registered by `controller.mjs`. Registering multiple independent `tools.guard` hooks risks silent short-circuiting or ordering bugs.
- **SHA-256 compare-and-merge JSON persistence over an external DB daemon:** `StateStore` (`v3/plugin/persistence.mjs`) persists slots, reservations, write/review counters, and active children in JSON using atomic compare-and-swap retries with transient `roots` ownership tracking (`dedupeReservations`, `dedupeCounters`), keeping the plugin zero-dependency across concurrent DSH worker processes.

## 2. Four-Layer System Overview

```mermaid
flowchart TB
    User["DSH Session (Cordis Host)"] --> Router["Layer 1: Protocol Router\n(agent/pre-step, agent/turn-stopping,\n/grill /spec /ship)"]
    Router --> Entry["Layer 2: Unified Entry\n(v3/plugin/index.js: apply, ROSTER, /routing)"]
    Entry --> Controller["Layer 3: Single tools.guard Chain\n(hints -> path -> readiness -> repeat ->\nreview -> contract -> writes -> cap=2)"]
    Controller --> State["Persistence & Ledger\n(SHA-256 StateStore + JSONL LedgerStore)"]
    Controller --> Bridges["Layer 4: Providers & Bridges\n(9Router :20128 | ocp-agent :8879 | acp-agy probes)"]
```

## 3. Single `tools.guard` Chain Order

For every tool invocation intercepted by `tools.guard` in `v3/plugin/controller.mjs`:

1. **Delegation & Descendant Ownership** — When `delegation` mode is active for a root session, parent direct work tools are blocked; descendants cannot recursively launch subagents/workflows.
2. **S4b Tool Contract Hints** (`dispatch-guard.mjs`) — Rejects bare un-prefixed model IDs (`claude-sonnet-5-5`, etc.), `update_goal` edit-only field mixups, and child `create_goal` calls with explicit corrective instructions.
3. **G4 Path & Shell Boundary** (`path-guard.mjs`, `shell-parse.mjs`) — Quote/escape-aware bash tokenization and `realpath` boundary checks against workspace root + read allowlists (defaults to `warn` via `ROUTING_PATH_ENFORCE`).
4. **WP-3 Stage-0 Readiness Gate** (`protocol-router.mjs`) — Gates writes into application paths (`src/`, `app/`) until Stage-0 requirements (`ACTIVE-SPEC.md` or user clarification) are satisfied.
5. **P0 Repeat-Failure Loop Blocker** (`repeat-guard.mjs`) — Tracks normalized error signatures from `tools/result` per `(sessionId, tool, errorSignature)` (LRU 200) and blocks the 4th identical failing attempt while leaving observation tools (`read`, `bash`, `grep`, `glob`, `web_fetch`) unblocked.
6. **G0/G2 Cross-Family Review Gate** (`family.mjs`, `review-gate.mjs`) — Requires reviewers to belong to a different model family than the parent/author (`deepseek`, `glm`, `gemini`, `claude`, `mimo`, `muse`, `nemotron`, `union`), refuses `subagent_fork` self-review (`FORK_SELF_REVIEW`), and exempts strict mechanical runners.
7. **G1 Dispatch Shape & Timeouts** (`dispatch-guard.mjs`) — Enforces `@workspace:<name>` directives on `ocp/*` bridge calls and restricts `reasoning_effort` to effort-capable models (`hive/deepseek-ai/deepseek-v4.1-flash-1017`).
8. **Writes & SlotBook Concurrency Cap (2)** (`controller.mjs`, `persistence.mjs`) — Tracks root writes since last cross-family review, bounds parallel child runs to `maxActiveChildren = 2`, handles both continuable (`subagent/start`/`end`) and foreground (`result.kind === 'foreground'`) child settlement, and prevents released slots/reservations from resurrecting on cross-process state merge.

## 4. Operational CLI (`dsh-harness`)

`bin/dsh-harness.mjs` unifies read-only health verification and safe maintenance:

- `doctor` (`src/cli/doctor.mjs`) — Checks 9Router `/v1/models`, local bridge ports (`:8879` / `:8880`), profile file presence, `ROSTER` availability against live gateway models, and guard state dimensions.
- `drift` (`scripts/check-route-drift.mjs`) — Compares `cordis.patch.yml` model specs (`contextWindow`, `maxTokens`, `reasoningEfforts`) against `/v1/models`.
- `patch-profile` (`v4/lib/cordis-patch.mjs`) — Line-surgical YAML updater that replaces only `models:` and `allowedModels:` while preserving `!!js` custom tags and credential blocks byte-for-byte.
- `compact` (`v4/lib/state-compact.mjs`) — Atomically deduplicates state rows only after verifying file SHA-256 stability across a settle window.
- `install` (`v4/install-v4-configs.mjs`) — Dry-run-by-default config & skill sync (`--apply --yes` required to write, automatic timestamped backups).
- `audit` (`src/cli/telemetry/dream-audit.py`) — Zero-token session log analyzer (`~/.dsh/sessions`, guard ledger, guard state).
