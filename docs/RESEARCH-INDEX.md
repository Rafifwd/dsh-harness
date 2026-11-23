# Research & Benchmark Index

`dsh-harness` retains the curated synthesis documents, comparison packs, and knowledge-graph exports from `research/agentic-deepdive/`, omitting ~23 MB of raw web captures and session JSONL dumps.

## 1. Agentic Deep-Dive Corpus (`research/agentic-deepdive/`)

| Path | Contents |
|---|---|
| [research/agentic-deepdive/HANDOFF.md](../research/agentic-deepdive/HANDOFF.md) | Methodology, verification tags (`[READ]`, `[COMPUTED]`, `[INFERRED]`), and synthesis index |
| `research/agentic-deepdive/new/` | Core research notes (`H1-definisi-harness-bagus.md`, `SINTESIS.md`, loop engineering, verification, caching, multi-agent tradeoffs) |
| `research/agentic-deepdive/packs/` | Architecture & harness comparison packs |
| `research/agentic-deepdive/graphify-out/` | Local Tree-sitter & semantic knowledge-graph outputs |
| `research/agentic-deepdive/raw/measure/` | Pure Python stdlib measurement scripts (`dream-audit.py`, `hitung-biaya.py`, `nilai-tool.py`, `ukur-cache.py`) |

## 2. Empirical Model & Route Benchmarks

### DeepSeek V4.1 Flash vs. GLM-5.3 (`quality-bench-oc-vs-hive`)

13 task packets executed over local 9Router (`max_tokens=32768`, zero system prompt, zero tools) with hidden unit checkers and blind cross-family judges:

| Tag | Route | Objective | Subjective | Composite | Observed Notes |
|---|---|---:|---:|---:|---|
| `oc_ds` | `oc/deepseek-v4.1-flash-free` | `147/147` | `88.0%` | `96.4` | Matches Hive DeepSeek quality; free-tier quota exhausted during repeat phase |
| `hive_ds` | `hive/deepseek-ai/deepseek-v4.1-flash-1017` | `147/147` | `88.0%` | `96.4` | Default worker & orchestrator |
| `oc_glm` | `oc/glm-5.3-flash-free` | `123/147` | `84.0%` | `83.77` | Free-tier review gate |
| `hive_glm` | `hive/zai-org/glm-5.3-flash` | `121/147` *(retry P11: `146/147`)* | `90.0%` | `84.62` *(sensitivity `96.52`)* | Primary cross-family reviewer & long-context writer |

### Gateway Route Health (2026-11-23 Multi-Pass Probe)

Full evidence tables live in [docs/incidents/2026-11-23-provider-health.md](incidents/2026-11-23-provider-health.md):

- **Pass 1 (`max_tokens=16`, 62 routes):** 43 OK, 17 `BAD_REQUEST`, 1 FAIL, 1 `UNKNOWN_MODEL` (reasoning models can truncate `content` at 16 tokens).
- **Pass 2 (`max_tokens=512`, 38 declared profile routes):** **38 / 38 OK** with non-empty content (`zd/*` 23/23, `hive/*` 2/2 with 2 slow calls >130s, `cx/*` 10/20, `oc/*` 3/8, `ocp/*` 5/8, `mmf/*` 0/1).
- **Tracked discrepancy:** `OCP_VISION = 'oc/nemotron-3.5-super-vl-free'` is absent from `/v1/models` catalog (kept for constant backwards-compatibility; `ROSTER.multimodal` uses `zd/gemini-4-argon`).
