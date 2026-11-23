# Changelog

All notable changes to `dsh-harness` will be documented in this file.

The format is based on [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-11-23

### Added
- Unified control-plane repository consolidating `dst-routing-v3`, `dsh-routingV2` live guard runtime, and `dst-4` incident/health artifacts without cross-repo shims (`index.js`, `v3/plugin/index.js`, `src/core/index.mjs`).
- Unified CLI entry point `bin/dsh-harness.mjs` (`doctor`, `drift`, `patch-profile`, `compact`, `install`, `audit`, `help`, `version`) and read-only gateway/bridge health inspector `src/cli/doctor.mjs`.
- Curated research corpus (`research/agentic-deepdive/{new,packs,graphify-out}`), incident postmortems (`docs/incidents/`), architecture & evolution docs (`docs/ARCHITECTURE.md`, `docs/EVOLUTION.md`, `docs/RESEARCH-INDEX.md`, `docs/ADRS/0001-control-plane-and-guards.md`), and MIT `LICENSE`.
- Combined V3/V4 (`plugin-tests/`), V2 regression & foreground slot-leak (`test/`), Python bridge (`v3/bridge/` & `src/bridge/ocp-agent/`), and mutation test suites (`v4/evidence/mutation-check.mjs`, `v4/evidence/x5-mutate-intent-frame.mjs`).

### Fixed
- Merged Nov 23 foreground (`result.kind === 'foreground'`) slot settlement and `ownedRoots` merge-ownership tracking in `v3/plugin/controller.mjs` and `dedupeReservations` + `/[|#]/` `rootOf` parsing in `v3/plugin/persistence.mjs`.
- Restored `ROUTING_GUARD_LEDGER` and `ROUTING_GUARD_STATE` env overrides ahead of `NODE_TEST_CONTEXT` in `v3/plugin/index.js` so `g9-ledger.test.mjs` passes alongside default test isolation.
- Exported `dedupeReservations` in both `v3/plugin/index.js` and `v3/install/apply-v3.mjs` for export parity.
- Replaced stale `ag/*`, `:20129` (`nine-router-nonpro`), and hardcoded `/home/rafif/.agents/...` paths in `v4/skills/{ship-protocol,ui-craft}/SKILL.md` and `config-patches/02-global-agents-v4.md` while preserving all byte budgets and `[restored]` markers.
- Fixed dynamic `packet-cache` prefix matching in `src/bridge/ocp-agent/test_agent_bridge.py` and workspace-relative paths in telemetry scripts & mutation harnesses.
