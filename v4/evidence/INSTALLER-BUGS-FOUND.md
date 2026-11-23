# Three installation defects found by testing a REAL installed copy

All three were invisible while the suite ran against `v3/plugin/` and became
obvious the moment the suite ran against a throwaway `--apply` target. They are
recorded because each represents a class, not an incident.

## 1. The wrapper silently dropped every option added after it was written

`~/Projects/dsh-routingV2/index.js` re-declares `delegationController` and
rebuilt its options object field by field, listing five keys. `repeatTracker`
was not among them, so the P0 repeat guard was **inert in the only place it was
supposed to run** — while `p0-repeat` passed 16/16 against the workspace module.

Symptom in the installed copy:
```
not ok 13 - the real guard chain blocks the 4th identical failure
  error: 'the chain must consult the repeat guard'
```
Diagnosis: `controller.repeatTracker === injected` was `false`; the injected
tracker was truthy and valid, and the wrapper simply never forwarded it.

Fix: spread `...options` FIRST, then fill the environment defaults. A new option
now needs no change to the wrapper at all.

## 2. That fix, in turn, was not idempotent

The template for the wrapper begins with `//` comment lines, but the installer
located the block with `indexOf('export function delegationController…')` — the
comment lines sat outside the compared slice, so the text never matched and
every run rewrote the file, reporting `ok delegationController() upgraded`
forever. An installer that never says "nothing to do" cannot be trusted to
report what it changed.

Fix: `commentBlockStart()` walks back over the leading `//` lines and compares
from there. Verified: second run now prints
`nothing to do — installation is current`, exit 2.

## 3. `repeat-guard.mjs` was missing from the module copy list

`controller.mjs` imports `./repeat-guard.mjs`, but the installer's `MODULES`
list did not include it. A freshly installed plugin would therefore throw
`ERR_MODULE_NOT_FOUND` at LOAD time — every guard absent, with the copy step
truthfully reporting success for the files it knew about.

Symptom:
```
error: "Cannot find module '.../v4/.tmp/workdir-19/repeat-guard.mjs'
        imported from .../workdir-19/controller.mjs"
```

Fix: added to `MODULES`, with a comment stating the rule — every module a copied
module IMPORTS must be listed, not just the ones the installer wires.

## Why the throwaway-copy run is now part of acceptance

The learning is the same one in `HANDOFF.md` §6: "hijau di workspace, merah di
instalasi". A suite that only ever imports `v3/plugin/` cannot see the wrapper,
the copy list, or the idempotency of the installer — so `--apply` to a copy and
running the SAME suite against it is the only honest installation gate.

Verified after all three fixes:
```
ROUTING_PLUGIN=<copy>/index.js node plugin-tests/run.mjs
# tests 298  # pass 298  # fail 0  # skipped 0
```
