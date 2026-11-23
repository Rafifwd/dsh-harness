<div align="center">

# dsh-harness

### Unified control plane, native runtime guards, protocol router, and telemetry CLI for DeepSeek Harness (DSH)

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.0.0-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Python](https://img.shields.io/badge/Python-%3E%3D3.11-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![Status](https://img.shields.io/badge/status-beta-orange)](#development-status)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**[Architecture](docs/ARCHITECTURE.md)** · **[Evolution](docs/EVOLUTION.md)** · **[Research Index](docs/RESEARCH-INDEX.md)** · **[Changelog](CHANGELOG.md)**

</div>

---

> A note on scope before you read further: this repository documents a working control-plane plugin, runtime guard chain, bridge suite, and diagnostic CLI built for [DeepSeek Harness (DSH)](package.json), **not** a hosted SaaS service or live-cutover monorepo (your local `~/.dsh/profiles/dsh-tui/package.json` remains isolated until explicitly switched). Every section below separates what is implemented and verified today from what remains partial or planned. See [Development Status](#development-status) for the full breakdown.

---

## Table of Contents

1. [What dsh-harness Does](#what-dsh-harness-does)
2. [System Architecture](#system-architecture)
3. [Quick Start](#quick-start)
4. [CLI & Command Reference](#cli--command-reference)
5. [Testing & Quality](#testing--quality)
6. [Tech Stack](#tech-stack)
7. [Repository Navigation](#repository-navigation)
8. [Roadmap & Development Status](#development-status)
9. [Contributing, License & Contact](#contributing-license--contact)

---

## What dsh-harness Does

Empirical audits across **1,188 DSH sessions** and **62 local gateway routes** showed three recurring failure modes in multi-model agent orchestration: prompt-only policies ignored under load (`360k` average prompt tokens/call when context wasn't bounded), same-family self-review loops and foreground child slot leaks locking sessions for 120 minutes, and mid-session prompt mutations breaking upstream KV caches (`45.6%` idle-gap cache sensitivity).

`dsh-harness` replaces scattered split-repo scripts with **code-enforced preflight guards**, cache-preserving turn directives, cross-process JSON persistence, and zero-token local session telemetry under one repository.

### Core features (implemented)

- **Enforce an 8-stage `tools.guard` pipeline** — validates bare model IDs and goal payloads (`S4b`), shell/path workspace boundaries (`G4`), Stage-0 `src/`/`app/` readiness (`WP-3`), repeat-error loops (`P0`, blocks 4th identical failing attempt), cross-family review independence + anti-fork self-review (`G0/G2`), `@workspace:` + `reasoning_effort` dispatch contracts (`G1`), root write tracking, and `SlotBook` concurrency caps (`2`) with foreground child settlement.
- **Preserve prefix caches via suffix-only directives** — classifies human intent at `agent/pre-step` (`protocol-router.mjs`) and appends trailing instructions only for non-trivial intents (`TRIVIAL_QA` injects 0 bytes), paired with bounded turn-stop steering (`MAX_STEERS_PER_TURN = 2`) and `/grill`, `/spec`, `/ship` commands.
- **Manage runtime policy via `/routing`** — inspect `ROSTER`, toggle pools (`opencode-free`, `biasa`), toggle strict `delegation on|off`, and probe bridges from inside DSH.
- **Run zero-token operational maintenance (`bin/dsh-harness.mjs`)** — check 9Router/bridge/profile/state health (`doctor`), detect `/v1/models` parameter drift (`drift`), surgically patch `cordis.patch.yml` without breaking `!!js` tags (`patch-profile`), deduplicate state safely via SHA-256 verification (`compact`), dry-run host syncs (`install`), and audit `.dsh/sessions` (`audit`).

### Features designed and partially built (see [Development Status](#development-status))

- **Legal Antigravity ACP subagent integration (`src/bridge/acp-agy/`)** — probe scripts (`acp-probe.mjs`, `acp-model-probe.mjs`, `acp-settings-probe.mjs`) and design spec exist (`docs/incidents/2026-11-21-antigravity-acp-design.md`), while automatic DSH `ROSTER` wiring is planned.
- **`opencode serve` HTTP bridge (`v3/bridge/ocp_server_bridge.py`)** — passes 44 Python unit tests as a fail-closed prototype alternative to `src/bridge/ocp-agent/opencode_agent_bridge.py` (`:8879`), pending live systemd cutover decision.

### Value proposition

| Audience | What you can do now |
|---|---|
| **DSH operators** | Load one standalone plugin with Nov 23 foreground slot-leak and reservation deduplication fixes baked in, without running anchor-based cross-repo patchers. |
| **Harness engineers** | Import pure zero-dependency guard & classifier functions via `dsh-harness/core` (`src/core/index.mjs`) with mutation-pinned test suites. |
| **Platform maintainers** | Audit cost, KV-cache breaks, gateway drift, and guard ledger decisions offline with zero LLM API spend. |

---

## System Architecture

`dsh-harness` consolidates the host adapter, nine ESM guard modules, Python sandboxed bridges, and operator CLI into a single package exporting both the full Cordis plugin (`.`) and the pure guard surface (`./core`). Accepting a single repository and JSON SHA-256 compare-and-merge state storage (`StateStore`) over a split patcher or external SQLite daemon eliminates split-brain installs while keeping zero runtime npm dependencies.

```mermaid
flowchart TB
    Host["DeepSeek Harness (Cordis Host)"] --> Router["Layer 1: Protocol Router\n(agent/pre-step, agent/turn-stopping,\n/grill /spec /ship)"]
    Router --> Entry["Layer 2: Unified Entry\n(v3/plugin/index.js: apply, ROSTER, /routing)"]
    Entry --> Controller["Layer 3: Single tools.guard Chain\n(hints -> path -> readiness -> repeat ->\nreview -> contract -> writes -> cap=2)"]
    Controller --> State["SHA-256 StateStore & JSONL Ledger"]
    Controller --> Bridges["Layer 4: Gateways & Bridges\n(9Router :20128 | ocp-agent :8879 | acp-agy)"]
```

### Services & Modules

| Component | Technology | Scope / Role | Source |
|---|---|---|---|
| **Pure guard & intent core** | Node ESM (zero deps) | Family classification, review gate, repeat tracker, path/shell parser, S4b hints, intent classifier | [src/core/index.mjs](src/core/index.mjs) |
| **DSH host adapter** | Node ESM / Cordis hook | `apply()`, `ROSTER`, `/routing`, single `tools.guard` owner, SHA-256 persistence | [v3/plugin/index.js](v3/plugin/index.js) |
| **Unified CLI** | Node ESM + Python 3 stdlib | `doctor`, `drift`, `patch-profile`, `compact`, `install`, `audit` | [bin/dsh-harness.mjs](bin/dsh-harness.mjs) |
| **OpenCode bridges** | Python 3 stdlib (`bwrap`) | `:8879` active sandboxed agent bridge + `ocp_server_bridge.py` prototype | [v3/bridge/ocp_server_bridge.py](v3/bridge/ocp_server_bridge.py) |
| **Skills & config patches** | Markdown + surgical YAML | Synchronized `ship-protocol`, `ui-craft`, global policy, and `cordis-patch.mjs` | [v4/lib/cordis-patch.mjs](v4/lib/cordis-patch.mjs) |

---

## Quick Start

### Prerequisites

| Tool | Version | Required for |
|---|---|---|
| **Node.js** | `>= 22.0.0` (verified on `v22.23.1`) | Plugin runtime, `node --test` suites, mutation checks, CLI |
| **Python 3** | `>= 3.11` | `ocp-agent` / `ocp-server` bridge unit tests, SVG validator, telemetry scripts |
| **Git** | `>= 2.x` | Cloning and running worktree checks |
| **DSH + 9Router** | Optional (runtime only) | Live gateway health checks (`http://127.0.0.1:20128`) and active TUI mounting |

### Option A — Clone & run standalone verification (recommended)

```bash
git clone https://github.com/Rafifwd/dsh-harness.git
cd dsh-harness

cp .env.example .env
# Optional: edit .env if your DSH_HOME or NINE_ROUTER_URL differs from defaults

npm test
```

### Option B — CLI inspection & dry-run host checks

```bash
node bin/dsh-harness.mjs --help
node bin/dsh-harness.mjs doctor
node bin/dsh-harness.mjs install --json
```

### Verifying the setup

```bash
node bin/dsh-harness.mjs version
# Expect: 0.1.0

npm run test:bridge
# Expect: Ran 44 tests ... OK
```

---

## CLI & Command Reference

### `dsh-harness` CLI (`bin/dsh-harness.mjs`)

| Command | Mode | Description |
|---|---|---|
| `doctor [--json]` | Read-only | Inspect 9Router `/v1/models`, bridges (`:8879`/`:8880`), `cordis.patch.yml`, `ROSTER` drift, and guard state |
| `drift` | Read-only | Compare declared profile `contextWindow` / `maxTokens` / `reasoningEfforts` against gateway catalog |
| `patch-profile` | Read-only preview | Render updated `models:` / `allowedModels:` YAML block using verified gateway evidence |
| `compact [--apply]` | Guarded | Deduplicate stale counter rows in `routing-guard-state.json` after SHA-256 settle verification |
| `install [--apply --yes]` | Dry-run default | Sync DSH skills, `AGENTS.md`, and `cordis.patch.yml` with automatic timestamped backups |
| `audit [--self-test \| --json]` | Read-only / explicit `--out` | Run zero-token session & compliance audit (`dream-audit.py`) |

### DSH In-Session Commands

| Command | Handler | Purpose |
|---|---|---|
| `/routing [status\|pools\|pool ...\|delegation on\|off\|bridge\|cost]` | `v3/plugin/index.js` | View active `ROSTER`, toggle runtime pools, enforce parent delegation-only, or inspect bridge/cost |
| `/grill` · `/spec` · `/ship` | `v3/plugin/protocol-router.mjs` | Structured clarification, `ACTIVE-SPEC.md` gating, and pre-ship validation workflow |

---

## Testing & Quality

Zero third-party test frameworks are required; all suites run directly via Node's built-in test runner and Python `unittest` with `statePath: null` / temp-directory isolation.

### What exists today

| Layer | Command | Latest Observed Result |
|---|---|---|
| **Plugin & integration suite** | `node plugin-tests/run.mjs` | **404 / 404 PASS** (`0` fail, `0` skip) |
| **V2 regression, foreground slot-leak & CLI tests** | `node --test test/*.mjs` | **82 / 82 PASS** (`0` fail, `0` skip) |
| **Bridge Python suite (`v3/bridge`)** | `python3 -m unittest discover -s v3/bridge -p 'test_*.py' -v` | **44 / 44 OK** |
| **SVG validation suite** | `python3 test/test-svg-asset.py` | **16 / 16 OK** |
| **Guard mutation suite** | `node v4/evidence/mutation-check.mjs` | **6 / 6 mutants killed** (75/75 baseline green) |
| **X5 intent-frame mutation suite** | `node v4/evidence/x5-mutate-intent-frame.mjs` | **23 / 23 mutants killed** |
| **Baseline intact gate** | `node v4/evidence/check-baseline-intact.mjs` | **173 / 173 PASS** |
| **Telemetry self-test** | `python3 src/cli/telemetry/dream-audit.py --self-test` | **SELFTEST OK** (`exit 0`) |
| **Legacy `ocp-agent` bridge suite** | `python3 -m unittest discover -s src/bridge/ocp-agent -p 'test_*.py'` | **124 / 125 OK** (`1` skipped, `0` fail) |

---

## Tech Stack

### Runtime & Libraries

| Category | Technology |
|---|---|
| **Plugin & Core Guards** | JavaScript ESM on Node.js (`>=22.0.0`, zero npm runtime dependencies) |
| **Host Surface** | Cordis 4.x (`tools.guard`, `ctx.on`, `ctx.commands`, `ctx.systemPrompt`, `ctx.tuiCommandTrees`) |
| **Bridges & Telemetry** | Python 3 stdlib (`http.server`, `sqlite3` read-only URI, `subprocess` + `bwrap`) |
| **Persistence** | Atomic JSON (`StateStore` SHA-256 compare-and-merge) + rotating JSONL (`LedgerStore`) |

---

## Repository Navigation

```text
dsh-harness/
├── index.js                         # Package entry re-exporting unified v3/plugin/index.js
├── bin/dsh-harness.mjs              # Unified operational CLI
├── src/
│   ├── core/index.mjs               # Zero-dependency barrel export for pure guards & classifiers
│   ├── cli/                         # doctor.mjs & parameterized telemetry/*.py scripts
│   └── bridge/                      # Active ocp-agent (:8879) bridge + acp-agy probe scripts
├── v3/
│   ├── plugin/                      # Unified DSH plugin & 9 guard/router modules (incl. Nov 23 fixes)
│   ├── bridge/                      # ocp_server_bridge.py prototype + 44 unit tests
│   └── install/                     # Legacy anchor installer + INSTALL.md
├── v4/
│   ├── lib/                         # Surgical cordis-patch.mjs, render-cordis-patch.mjs, state-compact.mjs
│   ├── skills/                      # Synchronized ship-protocol & ui-craft skills
│   ├── evidence/                    # Acceptance ledgers & 29-mutant mutation harnesses
│   └── install-v4-configs.mjs       # Multi-target dry-run-default config installer
├── config-patches/                  # Global agent policy, model definitions, & secret rules
├── templates/                       # v2-cordis.patch.yml legacy reference template
├── scripts/                         # check-route-drift.mjs, cost-report.py, svg-asset.py, probes/
├── plugin-tests/ & test/            # 404 + 82 JS tests & 16 SVG tests
├── docs/                            # ARCHITECTURE.md, EVOLUTION.md, RESEARCH-INDEX.md, ADRS/, incidents/, spec/
└── research/agentic-deepdive/       # Curated research synthesis, comparison packs, & Graphify output
```

---

## Roadmap

- [x] Eliminate `dst-routing-v3` ↔ `dsh-routingV2` split-brain into standalone repo
- [x] Merge Nov 23 foreground child slot-leak & reservation ownership fixes
- [x] Restore `ROUTING_GUARD_LEDGER` test override without losing `NODE_TEST_CONTEXT` isolation
- [ ] Switch live `~/.dsh/profiles/dsh-tui/package.json` symlink after operator approval
- [ ] Wire `acp-agy` (`@deepseek-ai/dsh-subagent-acp`) as an automated `ROSTER` provider lane

---

## Development Status

| Area | Status | Notes |
|---|---|---|
| **Runtime Guards (`G0`–`G5`, `P0`, `S4b`) & Protocol Router (`WP-3`, `X5`)** | Implemented | 404/404 `plugin-tests`, 82/82 V2/regression tests, and 29/29 mutation checks passing standalone |
| **CLI (`doctor`, `drift`, `patch-profile`, `compact`, `install`, `audit`)** | Implemented | Runs without live gateway (degrades cleanly when offline); `--apply` guarded behind `--yes` |
| **`ocp-agent` Bridge (`:8879`) & `ocp-server` Prototype** | Partial | Production service still points to `dsh-routingV2`; `ocp-server` passes unit tests as prototype |
| **Antigravity ACP Lane (`acp-agy`)** | Partial | Probe scripts (`src/bridge/acp-agy/`) and architecture design ready; automatic DSH routing pending |
| **Live `~/.dsh` Host Cutover** | Planned | Kept intentionally decoupled from `~/.dsh/profiles/dsh-tui/package.json` until explicit approval |

### Known Limitations

- `OCP_VISION = 'oc/nemotron-3.5-super-vl-free'` remains exported for symbol parity despite absence from `/v1/models` on `2026-11-23`; `ROSTER.multimodal` actively routes via `zd/gemini-4-argon`.
- `hive/deepseek-ai/deepseek-v4.1-flash-1017` should stay capped at `high` reasoning effort (`xhigh`/`max` triggered upstream SSE `request deadline exceeded` aborts in Nov 18–21 logs).
- `dsh-harness install --apply` still checks legacy default `PLUGIN_DIR` unless `ROUTING_PLUGIN_DIR` is passed when migrating hosts.

---

## Contributing, License & Contact

Distributed under the [MIT License](LICENSE). See [CHANGELOG.md](CHANGELOG.md) for release notes and [AGENTS.md](AGENTS.md) for local invariants.

| Maintainer | GitHub |
|---|---|
| **Rafifwd** | [github.com/Rafifwd](https://github.com/Rafifwd) |

---

<div align="center">

Built for deterministic, cache-safe, cross-family agent orchestration in DeepSeek Harness.

</div>
