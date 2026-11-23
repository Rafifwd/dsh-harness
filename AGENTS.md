# AGENTS.md — `dsh-harness`

Unified control plane, native runtime guards, protocol router, bridges, and telemetry CLI for DeepSeek Harness (DSH).

## 1. Repository Map

- `index.js` & `v3/plugin/index.js` — Single unified plugin entry (`apply()`, `ROSTER`, `PROFILES`, `/routing`). No external sibling shim.
- `v3/plugin/*.mjs` — Nine runtime modules: `family.mjs`, `review-gate.mjs`, `dispatch-guard.mjs`, `repeat-guard.mjs`, `path-guard.mjs`, `shell-parse.mjs`, `persistence.mjs`, `controller.mjs`, `protocol-router.mjs`.
- `src/core/index.mjs` — Zero-dependency pure export barrel for external harnesses.
- `bin/dsh-harness.mjs` & `src/cli/` — Unified CLI (`doctor`, `drift`, `patch-profile`, `compact`, `install`, `audit`).
- `v3/bridge/` & `src/bridge/` — Python `ocp_server_bridge.py` (`44` unit tests), `opencode_agent_bridge.py` (`:8879`), and `acp-agy` probes.
- `v4/` & `config-patches/` — Surgical YAML patching (`v4/lib/cordis-patch.mjs`), state compaction, skills, and mutation harnesses.
- `docs/` & `research/` — Architecture chronicle (`docs/EVOLUTION.md`, `docs/ARCHITECTURE.md`), incident reports, and curated deep-dive research.

## 2. Verification Commands

```bash
# Main plugin & integration suite (404 tes)
node plugin-tests/run.mjs

# V2 regression & foreground slot-leak suite (79 tests)
node --test test/*.mjs

# Mutation suites (6/6 + 23/23 mutants killed)
node v4/evidence/mutation-check.mjs
node v4/evidence/x5-mutate-intent-frame.mjs

# Python bridge tests
python3 -m unittest discover -s v3/bridge -p 'test_*.py' -v
python3 -m unittest discover -s src/bridge/ocp-agent -p 'test_*.py' -v
```

## 3. Invariants

1. **Single `tools.guard` owner:** Only `v3/plugin/controller.mjs` calls `tools.guard(...)`.
2. **State isolation in tests:** Tests must pass `statePath: null` or rely on `NODE_TEST_CONTEXT` and never touch `~/.dsh/`.
3. **Surgical YAML updates:** Never `yaml.dump` live `cordis.patch.yml`; use `v4/lib/cordis-patch.mjs` to preserve `!!js` tags and credential blocks.
4. **Legacy template contract:** `templates/v2-cordis.patch.yml` keeps 12 allowedModels for legacy bridge tests; active V4 routes use `v4/lib/render-cordis-patch.mjs`.
- `ocp/*` (verified legacy bridge routes on `:8879`): `deepseek-v4.1-flash`, `mimo-v2.6-flash`, `nemotron-3.5-super-vl`, `nemotron-3.5-lightning`, `big-pickle`, `glm-5.3-flash`.
