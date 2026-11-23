# Evolution of the DSH Routing & Guard System

This project did not start as a single clean library. It evolved through five distinct generations driven by empirical session failures, log audits, and upstream provider changes.

## Timeline

| Phase | Origin Repo / Dir | Key Change & Empirical Driver |
|---|---|---|
| **V1** | `dsh-routing` & `opencode-routing` | Initial `/routing` profiles (`eco`, `balanced`, `critical`), early pool weights, and structural review experiments (`fix/0-baseline`, `fix/1-structural-review`). Policies were primarily prompt text. |
| **V2** | `dsh-routingV2` (25 commits) | Introduced hardened local OpenCode bridges (`:8879` agent sandbox via bubblewrap, `:8880` text-only spare), native `tools.guard` checks (`G0`–`G5`), `cost-report.py` cache diagnostics, and persistent guard state. |
| **V3** | `dst-routing-v3` (`v3/plugin/`) | Analyzed 1,188 sessions (`out/AUDIT-DSH.md`) and externalized guards into 9 testable ESM modules. Removed prose body-word classification for reviews (`rule 4` removed after replay showed 5 legitimate work packets falsely rejected). |
| **V4 & X5** | `dst-routing-v3` (`v4/`) | Added cache-safe `protocol-router.mjs` (`agent/pre-step` suffix injection with 0% prefix cache break, Stage-0 `src/`/`app/` readiness gate, bounded `/grill`, `/spec`, `/ship`, `MAX_STEERS_PER_TURN = 2`), `P0` repeat-error loop blocker, surgical `cordis-patch.mjs`, and zero-token telemetry (`dream-audit.py`). |
| **Post-AG (Nov 16–19)** | `dst-routing-v3` & `dsh-routingV2` | `ag/*` Antigravity routes stopped being served via 9Router. Default `ROSTER` migrated to `hive/*`, `oc/*`, `cx/*` (Codex Luna), and `zd/*` (Zed), emptying `nine-router-nonpro` (`:20129`). Legal `agy acp` exploration documented in `dst-4/ANTIGRAVITY-DI-DSH.md`. |
| **Nov 23 Audit** | `dst-4` & `dsh-routingV2` live fixes | Fixed upstream Hive SSE `request deadline exceeded` aborts under `effort: max` (clamped to `high`), fixed foreground (`one-shot`) child slot leaks and reservation key (`root\|seq`) merge resurrections in `persistence.mjs`/`controller.mjs`, disabled `:20129` & `:8880`, and ran 2-pass content verification across 62 gateway routes (`38/38` live declared routes OK). |
| **Unified (`v0.1.0`)** | `dsh-harness` (this repo) | Eliminates the `dst-routing-v3` ↔ `dsh-routingV2` split-brain, brings in Nov 23 `persistence.mjs`/`controller.mjs` & `test-slot-leak.mjs` fixes, fixes `ROUTING_GUARD_LEDGER` env override under `NODE_TEST_CONTEXT`, synchronizes `skills/` & `config-patches/`, and exposes everything under one CLI (`dsh-harness`). |

## Legacy Archives

The historical Git repositories from earlier iterations are preserved separately as private read-only archives on GitHub (`Rafifwd/dsh-routing-v2-archive`, `Rafifwd/opencode-routing-archive`) alongside active standalone companions (`Rafifwd/git-workflow-skill`, `Rafifwd/agy-quota-panel`).
