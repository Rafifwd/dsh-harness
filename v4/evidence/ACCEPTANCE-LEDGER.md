# Acceptance ledger — DSH v4 masterplan (WP-0 … WP-6)

Status: **COMPLETE AND APPLIED.** The user approved the out-of-workspace write;
all 9 targets are installed and re-verified against the real plugin.

| # | Gate | Status | Evidence |
|---|---|---|---|
| 1 | Research / design record | **complete** | `v4/evidence/wp2-design-notes.md`, `wp3-seam-facts.md`, `wp3-design.md`, `wp4-plan.md` — every seam quoted from the installed `*.d.ts`, not from prose |
| 2 | Architecture | **complete** | 2 new modules (`repeat-guard.mjs`, `protocol-router.mjs`), 4 modified, all wired through one guard chain; ownership unit = root session |
| 3 | Implementation | **complete** | 310 tests, 0 fail, 0 skipped on BOTH the workspace shim and a freshly `--apply`-installed copy |
| 4 | Behaviour verification | **complete** | Mutation harness 6/6 killed; independent parent probes (27 repeat/hint checks, 4 persistence checks, 15 intent + 8 path + 4 gate + 4 decoy checks) |
| 5 | Independent review | **complete** | WP-2 GLM (PASS-WITH-CONCERNS, 3 defects fixed), WP-4 Claude (PASS-WITH-CONCERNS, 12 findings fixed) |
| 6 | UI verification | **not-applicable** | This work packet ships guard code and skill text; it builds no user interface. `ui-craft`'s browser laws are verified by executing its CLI, not by rendering a page of our own. |

## Real defects found by the gates, and fixed

The gates were not ceremonial. Each of these would have shipped:

1. **Installer wrapper dropped every new option.** `repeatTracker` reached the
   controller and never reached the guard, so the P0 repeat guard was **inert in
   the only place it runs** — while 16 tests passed against the workspace module.
2. **`repeat-guard.mjs` missing from the copy list.** A fresh install threw
   `ERR_MODULE_NOT_FOUND` at load; every guard absent, copy step reporting success.
3. **The wrapper fix was not idempotent** (comment block outside the compared
   slice), so the installer rewrote the file on every run and never said "current".
4. **2C over-narrowing** (GLM): `"Launch a security scan … report findings"` was
   classified as production work. Real reviews skipped the cross-family gate.
5. **Rule-2 leftmost defect** (pre-existing, surfaced by GLM): `"Inspect the
   migration SQL"` read as production because `migration` matches stem `migrat`.
6. **2D active-root hole** (GLM): a >24 h restart dropped a live counter, letting
   a session's own output be reviewed by its own family.
7. **Dedup coverage gap** (found by my own mutation harness): nothing proved a
   merge collapses a bloated legacy file — the mechanism that shrinks the real
   73 k-row state file.
8. **WP-4 false completeness claim** (Claude): the replacement `AGENTS.md` said
   "every rule kept" while eleven safety rules had been dropped. All restored.
9. **Installer ran on import**, so its own test file ran zero tests and reported
   one pass. Found because the suite said `# tests 1`.

## Measured before → after

| Defect | Before (measured) | After |
|---|---|---|
| Bare model ids dispatched | 4 / 79 dispatches in 7 days | refused at preflight with the exact repaired pair |
| Identical failures repeated | `subagent` 32.9 % fail rate; `update_goal` loop in `b8ab8a8e` | 4th identical `(session, tool, signature)` blocked |
| Guard state size | 5.8 MB, 73 213 `writes` + 7 970 `reviews` rows | dedup on prune AND merge; `--apply` compacts to one row per root |
| Lost update between processes | last-writer-wins | SHA-256 compare + bounded re-merge + atomic rename |
| Review gate false positive | `"Run test suite and report exit code"` forced a reviewer | mechanical-runner exemption, rules 1/2/4 intact |
| Context rot | 16 / 84 sessions > 150 k peak tokens | `dream-audit.py` reports it in 1.7 s |

## Suite counts

```
workspace shim      : 310 pass, 0 fail, 0 skipped   (baseline was 170)
installed copy      : 310 pass, 0 fail, 0 skipped
mutation            : 6/6 killed
baseline-intact     : 170/172, 2 failures named + explained (pre-install staleness)
```

## What remains for you

`node v4/install-v4-configs.mjs` (dry-run) lists 9 changes across the plugin,
`~/.agents/skills/`, `~/.dsh/AGENTS.md`, the profile patch, and the state file.
Nothing has been written. The plan, its blast radius, and the exact diff are
shown before the confirmation request.


---

## POST-APPLY verification (against the real installation, not a copy)

```
ROUTING_PLUGIN=~/Projects/dsh-routingV2/index.js node plugin-tests/run.mjs
# tests 310  # pass 310  # fail 0  # skipped 0
```

Live state, read back from the installed artifacts:

| Check | Result |
|---|---|
| `ROSTER.architect / product_gate / svg_author` | present, correct ids; `last_resort` still last; **no role on `ocp/*`** |
| `family('oc/union-alpha')` | `union` (was `unknown`) |
| `evaluateToolContractHints` | exported, function |
| `REPEAT_GUARDED_TOOLS` | 7 tools |
| `protocolRouter` / `classifyIntent` / `MAX_STEERS_PER_TURN` | exported, `MAX_STEERS_PER_TURN = 2` |
| `MECHANICAL_RUNNER_VERBS` / `MECHANICAL_OBJECT_STEMS` | exported, 5 verbs / 35 objects |
| profile `models` block | **26 entries**, exactly one `reasoningEfforts` (deepseek-1017) |
| profile `allowedModels` | **26 entries**, all `provider: nine-router` |
| allowed-but-not-declared ids | none |
| `!!js` expressions in profile | 7 before, 7 after — the YAML round-trip hazard avoided |
| guard state | **8,879,828 B -> 441,050 B**; 109,257 writes -> 100, 15,856 reviews -> 22 |
| skills installed | `~/.agents/skills/ship-protocol`, `~/.agents/skills/ui-craft` |
| backups written | 6 (every replaced file, timestamped `*.bak-v4-*` / `*.bak-v3-*`) |
| installer re-run | `nothing to do — installation is current` (idempotent) |

## Three more defects found by testing the INSTALLATION rather than the workspace

These were invisible until the suite ran against the real plugin — the same class
as `HANDOFF.md` §6's "hijau di workspace, merah di instalasi":

1. **Three installer tests asserted a pre-install precondition** (`architect must
   not exist`, `the copy must not already have the wiring`). They passed only
   BEFORE the product was installed, then failed with a message that reads like
   an installer bug. Fixed by CONSTRUCTING the pre-state and `node --check`-ing
   it, so the anchor is exercised identically before and after installation.
2. **Two installer steps asserted only the `ok` output line.** Post-install the
   same steps correctly print `-- ... (already done)`, so idempotency looked like
   failure. Both now accept either outcome — which is what "idempotent" means.
3. **The `protocolRouter` re-export block was never added by the installer.** The
   shim had it, the real plugin did not, so `classifyIntent` and the readiness
   gate were unreachable from the plugin surface while the feature itself worked.
   Found by diffing the two export surfaces instead of trusting the worker report.

## Post-apply correction: the installer planned work that did not exist

After applying, the dry-run still reported **3 planned changes**. Two were lies:

- the plugin step proposed a `apply-v3.mjs --apply` that exits 2 (`nothing to do`);
- the profile step proposed a rewrite and then returned `already current` at
  write time.

A plan that always lists work cannot be used to decide whether to apply, which
is the whole reason the dry-run exists. Both steps now decide by PROBING first
(`apply-v3.mjs` exit code; a pure render compared to the bytes on disk), so the
plan is only what would actually change:

```
1 change(s) planned:
  - ~/.dsh/routing-guard-state.json
      compact guard state (2,850 writes + 627 reviews -> one row per root)
```

The state file legitimately reappears: live DSH sessions keep appending rows, so
re-running the installer after a long session is expected, not a bug.
