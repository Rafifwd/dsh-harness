# 9Router provider health — evidence for 2026-11-23

Two probe passes plus one independent cross-family review. Everything below is
reproducible from the files in this directory.

## Files

- `provider-health-2026-11-23.tsv` — merged result, one row per route (62).
  Rows whose route was re-probed in pass 2 carry a `pass2:` detail prefix.
- `provider-health-2026-11-23.pass1.tsv` — pass-1 output exactly as first
  produced, kept so the merge is auditable.
- `provider-health-2026-11-23.pass2.tsv` — pass-2 output for the 38 declared
  routes, with the extracted `content` in the detail column.

## Pass 1 — envelope check, all routes

Command: `nine-api chat <route> "Reply with exactly: PONG"`, `max_tokens=16`,
three in parallel. Verdict came from a well-formed `choices[0]` plus a non-error
body; failures were retried 2–3× to separate transient from permanent.

Result: 43 OK, 17 BAD_REQUEST, 1 FAIL, 1 UNKNOWN_MODEL.

Known limitation: at `max_tokens=16`, reasoning-heavy models spend the whole
budget on reasoning tokens and return `content: ""` with `finish_reason=length`.
That produces a well-formed envelope with no answer. Pass 1 cannot distinguish
"model works" from "model was truncated".

## Pass 2 — content check, declared routes only

Same call with `max_tokens=512`. A row is `OK` only if `content` is non-empty.
Scope: the 38 model ids declared in the live profile's `llm-pi-ai` block.

Result: **38 / 38 OK, all with real content.**

This resolves the one hollow `OK` from pass 1: `zd/gemini-3.1-pro-preview`
returned `content:""` at 16 tokens and `content:'PONG'` at 512. The route is
healthy; the emptiness was the token budget, not the provider.

## Provider verdict

| prefix | routes | alive | note |
|---|---|---|---|
| zd/ | 23 | 23 | fully healthy |
| hive/ | 2 | 2 | healthy; 2 of 8 sequential calls stalled >130 s |
| cx/ | 20 | 10 | 10 dead on account plan, not on DSH |
| oc/ | 8 | 3 | 5 dead |
| ocp/ | 8 | 5 | 3 dead |
| mmf/ | 1 | 0 | bootstrap 404 |

All 38 routes wired into the live DSH profile answer correctly, verified at
content level.

## Why the cx/ failures look inconsistent

Failures are permanent and account-scoped: `model_not_found`, *"The '<model>'
model is not supported when using Codex with a ChatGPT account."*

The model name inside that sentence varies by *when* you ask:

- A fresh call names the model you requested (`cx/gpt-6-astra` -> `'gpt-6-astra'`).
- A call that hits the gateway's cooldown cache reports `'gpt-daybreak-blue-latest'`
  regardless of the request, followed by `(reset after Nm)`. Observed live on
  re-run for `cx/gpt-6-sol`, `cx/gpt-5.6-sol`, `cx/gpt-6.1-sol`, `cx/gpt-6-astra`.

So "the message always names daybreak" is true of the cached response and false
of the first response. The root cause is the same either way.

## Review corrections applied

An independent reviewer (different model family from the author) checked every
claim. Accepted:

- C4 sub-claim — "message always names `gpt-daybreak-blue-latest`" was wrong for
  first-call responses. Corrected above.
- `mmf/mimo-auto` — `MiMo bootstrap failed: 404` is a provider bootstrap
  failure; the pass-1 label `UNKNOWN_MODEL` is a harness heuristic, not a
  diagnosis.
- New defect found: `dsh-routingV2/index.js:114` sets
  `OCP_VISION = 'oc/nemotron-3.5-super-vl-free'`, a route absent from
  `/v1/models` — a wired constant with no catalog entry.

Declined, with reason:

- Reviewer refuted "`ocp/nemotron-3.5-super-vl` answers but is absent from the
  catalog" (C7). The id in the original claim is `oc/nemotron-3.5-super-vl-free`
  (with `-free`), not `ocp/nemotron-3.5-super-vl`. Re-verified: the `-free` id is
  absent from `/v1/models` and still answers `PONG`. The reviewer refuted a
  slightly different id, so the original claim stands.
- Reviewer suggested the true alive count is 42. Pass 2 refutes that: with an
  adequate token budget the disputed route produces real content, so 43 stands.

## Reproduce

```
nine-api models > /tmp/nine-models.json
nine-api chat "<route>" "Reply with exactly: PONG"   # NINE_MAX_TOKENS=512
```
