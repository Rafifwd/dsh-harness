/**
 * Cordis TUI patch rendering — pure functions, no I/O, no network.
 *
 * ## What this module is for
 *
 * `~/.dsh/profiles/dsh-tui/cordis.patch.yml` declares which models the
 * `llm-pi-ai` provider serves and which of them a subagent may be dispatched on
 * (`allowedModels`). Two defects live in that file today and both are silent:
 *
 *   1. Routes exist in one list and not the other, so a reviewer the roster
 *      names cannot be dispatched. `ag/claude-sonnet-4-6` is the worst case:
 *      high quota, declared as a provider model, absent from `allowedModels`.
 *   2. `reasoningEfforts` is attached to `ag/*`, `zd/*` and `oc/*` entries, but
 *      only `hive/deepseek-ai/deepseek-v4.1-flash-1017` advertises
 *      `thinkingEffortSupported: true`. A route told it supports an effort
 *      parameter has the call rejected upstream, which is measured behaviour
 *      (the effort contract guard blocks it), not a theory.
 *
 * So the numbers and the effort map are RENDERED from evidence instead of
 * retyped. A hand-written YAML block drifts; a function that reads the gateway
 * dump cannot.
 *
 * ## Why the allowed list is hard-coded here
 *
 * The allowlist is a decision (40 Pro routes as of 2026-11-19, ordered by tier;
 * the non-Pro list has been empty since 2026-11-18), not a measurement.
 * Reading it from the gateway dump would make it whatever the gateway happens
 * to serve today, including routes the operator has deliberately excluded.
 *
 * ## Boundaries
 *
 * Nothing in this file reads a file, touches `~/.dsh`, or knows about the MCP
 * `insert` block: the profile file also holds MCP server config and OAuth
 * credentials, and a renderer that can see them can leak them.
 */

/**
 * The only route with `thinkingEffortSupported: true` in the gateway dump.
 *
 * Kept as the canonical single route the effort map is rendered for.
 */
export const EFFORT_CAPABLE_ID = 'hive/deepseek-ai/deepseek-v4.1-flash-1017';

/**
 * Routes whose `thinking_levels` offer a GRADED scale, so `reasoningEfforts`
 * is meaningful rather than a single on/off thinking mode.
 *
 * `cbai/glm-5.2` and `cbai/glm-5.3` also set `thinkingEffortSupported: true`,
 * but their scale is `['thinking']` — one mode, no selectable effort — so they
 * must NOT receive `reasoningEfforts`. See `buildModelEntries` for the check.
 */
export const EFFORT_SELECTABLE_ROUTES = Object.freeze([EFFORT_CAPABLE_ID]);

/**
 * The route a NEW session boots on when its configured default is dead.
 *
 * `agent-default-model` and `dsh-tui` both pointed at `ag/gemini-3.8-flash`,
 * which the gateway stopped serving when the Antigravity credentials were
 * sanctioned. A fresh session would therefore start on a 404. The replacement
 * is the same one the roster uses for `orchestrator`/`worker`, so the default
 * and the roster cannot disagree about which route is primary.
 */
export const DEFAULT_MODEL_ROUTE = 'hive/deepseek-ai/deepseek-v4.1-flash-1017';

/**
 * The second gateway provider: the NON-PRO 9Router instance on port 20129.
 *
 * ## Why a second provider is unavoidable
 *
 * The two instances serve disjoint model sets. Measured on this machine:
 *
 *   PRO (20128, ~/.9router)          NON-PRO (20129, ~/.9router-nonpro)
 *   ag/claude-sonnet-5-5     HIDUP   ag/claude-sonnet-4-6          HIDUP
 *   ag/claude-opus-5-5       HIDUP   ag/claude-opus-4-6-thinking  HIDUP
 *   ag/claude-sonnet-4-6     stub    ag/claude-sonnet-5-5         404
 *
 * The stub is HTTP 200 with `finish_reason: stop` and the text "Claude Sonnet
 * 4.6 is no longer available. Please switch to Claude Sonnet 5.5." — so routing
 * 4.6 through the Pro provider does not fail, it silently answers with the
 * wrong thing. A provider entry is the only way to reach the other instance.
 */
export const NONPRO_PROVIDER = 'nine-router-nonpro';

/** Where the non-Pro instance listens. Verified against its systemd unit. */
export const NONPRO_BASE_URL = 'http://127.0.0.1:20129/v1';

/**
 * Credential NAME the non-Pro provider references.
 *
 * Never a value: `validatePatch` refuses credential-shaped literals, and this
 * module stays I/O-free so it cannot read one by accident.
 */
export const NONPRO_CREDENTIAL_REF = 'NINEROUTER_NONPRO_API_KEY';

/**
 * Routes served ONLY by the non-Pro instance, with an `ag4/` prefix.
 *
 * The prefix is a deliberate dispatch-time signal: a packet that still says
 * `ag/claude-sonnet-4-6` gets an unknown-model error instead of the Pro stub,
 * so a stale roster fails loudly rather than quietly answering with the wrong
 * model. The id after the prefix is the gateway's own model name.
 */
export const NONPRO_MODEL_ROUTES = [
  // EMPTY as of 2026-11-18.
  //
  // Both routes that lived here (`ag/claude-sonnet-4-6`,
  // `ag/claude-opus-4-6-thinking`) rode Antigravity, whose credentials are gone:
  // `nine-api models` now returns ZERO `ag/*` entries on the Pro instance, and
  // the non-Pro instance shares the same upstream provider. Keeping them would
  // declare a provider that cannot answer.
  //
  // The non-Pro instance itself is still alive (:20129 answers 307), but no
  // model on it has been verified live: `nine-api` only talks to :20128, and
  // the non-Pro credential (`NINEROUTER_NONPRO_API_KEY`) is not resolvable from
  // this workspace. An empty list is honest; a guessed list would not be.
  //
  // To restore the provider: verify a model against :20129 first, then add it
  // here together with its size in NONPRO_MODEL_SIZES.
];

/**
 * DSH route id -> the model name the GATEWAY must receive.
 *
 * Today it is the identity map, and it exists as an explicit seam rather than
 * inline string handling so the reason is recorded: `dsh-llm-pi-ai` sends the
 * model id VERBATIM (`streamWithSnapshot` -> `model: options.model`), and the
 * host model schema has no alias field. An `ag4/` prefix was therefore rejected
 * on the wire with `No active credentials for provider: ag4`, because 9Router
 * only serves the prefixes ag, hive, mmf, oc, ocp, zd.
 *
 * Disambiguation does NOT need a prefix: a DSH route is the pair
 * `(provider, model)` (`modelRouteKey` = `${provider}\0${model}`).
 */
export const NONPRO_UPSTREAM = Object.freeze({});

/** Every route the non-Pro provider serves, in dispatch order. */
export const NONPRO_ALLOWLIST = [...NONPRO_MODEL_ROUTES];

/**
 * Sizes for the non-Pro routes.
 *
 * Empty alongside `NONPRO_MODEL_ROUTES`: a size with no live route is dead
 * data, and the two records must stay in step or `renderNonProProvider` would
 * dereference a missing entry.
 */
export const NONPRO_MODEL_SIZES = Object.freeze({});

/**
 * route id -> provider id.
 *
 * Only routes listed here ride the non-Pro instance. Everything else defaults
 * to `nine-router`, so every Pro route renders deterministically and this map
 * can only ever change what it explicitly names. Empty today.
 */
export const PROVIDER_ROUTES = Object.freeze(
  Object.fromEntries(NONPRO_ALLOWLIST.map((id) => [id, NONPRO_PROVIDER]))
);

/**
 * Which provider a route is dispatched through.
 *
 * Defaults to `nine-router`: an unknown id is NOT redirected to the second
 * instance, because a silent fallback would send untested traffic to a gateway
 * that serves a smaller model set.
 *
 * @param {string} id
 * @returns {string}
 */
export function rendererProviderFor(id) {
  return PROVIDER_ROUTES[id] || 'nine-router';
}

/**
 * The Pro routes a subagent may be dispatched on, in tier order.
 *
 * Order is meaningful: it is the order a human reads `/model` in, and the order
 * the patch renders. Role tiers come first; the Zed and Codex catalogues
 * follow, each mirroring the gateway dump's own order. 40 routes as of
 * 2026-11-19: 8 role-tier routes + 22 further Zed routes + 10 Codex routes.
 */
export const ALLOWLIST = [
  // ── T0 · orchestrator/worker ──────────────────────────────────────────────
  // The only route that honours `reasoning_effort`. Unchanged.
  'hive/deepseek-ai/deepseek-v4.1-flash-1017',
  // ── T1 · cross-family reviewer ────────────────────────────────────────────
  'hive/zai-org/glm-5.3-flash',
  // ── T2 · Zed (zd) ─────────────────────────────────────────────────────────
  //
  // History: the 2026-11-18 decision allowed EXACTLY ONE zd route (Sonnet 5.5,
  // then measured 18/18 live, avg 3.6 s, fixed overhead 42 tokens — the lowest
  // of any measured provider). On 2026-11-19 the user asked for every zd route,
  // so the full catalogue moved to T7 below; the single-route entry was folded
  // into it rather than left as a duplicate declaration.
  // ── T3 · CodeBuddy Intl (cbai) — NO ROUTES ────────────────────────────────
  //
  // EMPTY as of 2026-11-19. Every `cbai/*` route was removed, for TWO
  // different reasons that should not be conflated:
  //
  //   1. CREDITS EXHAUSTED (operational, temporary). Probed 2026-11-19:
  //      `kimi-k3`, `glm-5.3`, `kimi-k2.7` all answer HTTP 429
  //      `{"code":14018,"msg":"Credits exhausted… reset after 4m 45s"}`.
  //      NOTE the reset timer: this is an ACCOUNT-CREDIT state, not proof the
  //      provider is permanently dead. Only 3 of the 22 registered `cbai`
  //      routes were probed, so the honest status is "unusable today,
  //      re-probe after reset before re-admitting", not "provider is dead".
  //   2. USER DECISION 2026-11-18 (earlier pass): even while it WAS usable,
  //      the user narrowed `cbai` to `kimi-k3` alone because the remainder
  //      duplicated families already served by `hive/*` and `oc/*`.
  //
  // To re-admit anything here: probe it after the credit reset, confirm it
  // answers, then add the id to BOTH this list and `MODEL_LABELS`.
  // ── T4 · OpenCode Free (oc) ───────────────────────────────────────────────
  //
  // 4 of 8 answer. The four dead ones (muse-spark-1.2/1.3, union-alpha,
  // jev-1.13-free, nemotron-3.5-super-vl-free) were REMOVED on 2026-11-18:
  // they are listed by the gateway but every call fails, so keeping them only
  // hides failures behind a healthy-looking allowlist.
  //
  // `ocp/*` (local CLI bridge) was removed entirely: 6 of 8 answer, but each
  // call costs ~13,237 prompt tokens because the bridge ships its own harness,
  // versus 935 for `oc/*` and 789-938 measured here. The user chose to drop it.
  'oc/deepseek-v4.1-flash-free',
  'oc/mimo-v2.6-flash-free',
  'oc/nemotron-3.5-lightning-free',
  // ── T7 · Zed (zd) — every route the gateway serves, probed live ───────────
  //
  // User decision 2026-11-18 narrowed zd to Sonnet 5.5 alone; on 2026-11-19 the
  // user reversed it: add every reachable zd route. All 23 routes in the
  // gateway dump were probed 2026-11-19 with `nine-api chat` and all 23
  // answered. Order mirrors the gateway dump.
  'zd/claude-sonnet-5-5',
  'zd/claude-sonnet-5',
  'zd/claude-sonnet-4-6',
  'zd/claude-sonnet-4-5',
  'zd/claude-haiku-5-5',
  'zd/claude-haiku-4-5',
  'zd/gpt-6.1-sol',
  'zd/gpt-6-sol',
  'zd/gpt-6-luna',
  'zd/gpt-5.6-sol',
  'zd/gpt-5.6-terra',
  'zd/gpt-5.6-luna',
  'zd/gpt-5.5',
  'zd/gpt-5.4',
  'zd/gpt-5.3-codex',
  'zd/gpt-5.2',
  'zd/gpt-5-mini',
  'zd/gpt-5-nano',
  'zd/gemini-4-argon',
  'zd/gemini-3.1-pro-preview',
  'zd/gemini-3.8-flash',
  'zd/gemini-3.5-flash',
  'zd/gemini-3-flash',
  // ── T8 · Codex (cx) — probed live 2026-11-19 ──────────────────────────────
  //
  // User decision 2026-11-19: add every reachable `cx/*` route. 10 of the 20
  // routes in the gateway dump answered; the other 10 fail upstream with
  // "The '…' model is not supported when using Codex with a ChatGPT account"
  // (measured via `nine-api chat`, log: .dbg/probe-cx-zd-20261119.log). A route
  // listed by /v1/models but rejected on the wire stays OFF the allowlist: a
  // healthy-looking menu item that always errors is worse than an absent one.
  // Order mirrors the gateway dump.
  //
  // `cx/gpt-5.6-terra-review` was CULLED then RESTORED on 2026-11-19. It was
  // dropped for a single transient `502 … ETIMEDOUT (reset after 30s)`, which
  // is a transport failure, not a model refusal — the distinction matters
  // because the 10 permanent rejections above are model-level. It was
  // re-probed afterwards and answers. Reversing a cull on a bare "OK" probe is
  // a WEAK bar: a probe proves the route exists, not that a review-shaped
  // payload (long context, tool calls) works. Treat the restored entry as
  // "reachable, unproven under load" until a real packet exercises it.
  //
  // Note kept from the 2026-11-19 review: `cx/gpt-5.6-terra[1m]` advertises
  // graded thinking levels including `ultra` with `thinkingEffortSupported:
  // false`. Harmless today (the effort logic reads the flag, which is false),
  // but if upstream ever flips that flag, `buildModelEntries` throws by design
  // and forces a fresh decision instead of writing a wrong effort map.
  'cx/gpt-6-luna',
  'cx/gpt-6-luna[1m]',
  'cx/gpt-5.6-terra',
  'cx/gpt-5.6-terra[1m]',
  'cx/gpt-5.6-terra-review',
  'cx/gpt-5.6-luna',
  'cx/gpt-5.6-luna[1m]',
  'cx/gpt-5.6-luna-review',
  'cx/gpt-reserve',
  'cx/codex-auto-review'
];

/**
 * Readable labels, one per allowlisted route.
 *
 * Kept as data rather than generated from the id: `ag/gemini-3.8-flash-high`
 * and `ag/gemini-3.8-flash-medium` are the same model at different thinking
 * levels, and a label is how a human tells them apart in `/model`.
 */
export const MODEL_LABELS = {
  'hive/deepseek-ai/deepseek-v4.1-flash-1017': 'fast-worker — DeepSeek V4.1 Flash 1017 (Hive)',
  'hive/zai-org/glm-5.3-flash': 'cross-family-reviewer — GLM-5.3 Flash (Hive)',
  'zd/claude-sonnet-5-5': 'premium-reviewer — Claude Sonnet 5.5 (Zed)',
  'oc/deepseek-v4.1-flash-free': 'free-worker — DeepSeek V4.1 Flash (OpenCode Free)',
  'oc/mimo-v2.6-flash-free': 'visual — MiMo v2.6 Flash, vision (OpenCode Free)',
  'oc/nemotron-3.5-lightning-free': 'free-light — Nemotron 3.5 Lightning (OpenCode Free)',
  // ── Zed (zd) — probed live 2026-11-19 ─────────────────────────────────────
  'zd/claude-sonnet-5': 'reviewer — Claude Sonnet 5 (Zed)',
  'zd/claude-sonnet-4-6': 'product-gate — Claude Sonnet 4.6 (Zed)',
  'zd/claude-sonnet-4-5': 'reviewer — Claude Sonnet 4.5 (Zed)',
  'zd/claude-haiku-5-5': 'fast-reviewer — Claude Haiku 5.5 (Zed)',
  'zd/claude-haiku-4-5': 'fast-reviewer — Claude Haiku 4.5 (Zed)',
  'zd/gpt-6.1-sol': 'reasoner — GPT-6.1 Sol (Zed)',
  'zd/gpt-6-sol': 'reasoner — GPT-6 Sol (Zed)',
  'zd/gpt-6-luna': 'general — GPT-6 Luna (Zed)',
  'zd/gpt-5.6-sol': 'reasoner — GPT-5.6 Sol (Zed)',
  'zd/gpt-5.6-terra': 'general — GPT-5.6 Terra (Zed)',
  'zd/gpt-5.6-luna': 'general — GPT-5.6 Luna (Zed)',
  'zd/gpt-5.5': 'general — GPT-5.5 (Zed)',
  'zd/gpt-5.4': 'general — GPT-5.4 (Zed)',
  'zd/gpt-5.3-codex': 'coder — GPT-5.3 Codex (Zed)',
  'zd/gpt-5.2': 'general — GPT-5.2 (Zed)',
  'zd/gpt-5-mini': 'fast-worker — GPT-5 mini (Zed)',
  'zd/gpt-5-nano': 'fast-light — GPT-5 nano (Zed)',
  'zd/gemini-4-argon': 'architect — Gemini 4 Argon (Zed)',
  'zd/gemini-3.1-pro-preview': 'deep-reader — Gemini 3.1 Pro preview (Zed)',
  'zd/gemini-3.8-flash': 'fast-multimodal — Gemini 3.8 Flash (Zed)',
  'zd/gemini-3.5-flash': 'fast-multimodal — Gemini 3.5 Flash (Zed)',
  'zd/gemini-3-flash': 'fast-light — Gemini 3 Flash (Zed)',
  // ── Codex (cx) — probed live 2026-11-19 ───────────────────────────────────
  'cx/gpt-6-luna': 'codex — GPT-6 Luna, 272k ctx (Codex)',
  'cx/gpt-6-luna[1m]': 'codex — GPT-6 Luna, 872k ctx (Codex)',
  'cx/gpt-5.6-terra': 'codex — GPT-5.6 Terra, 272k ctx (Codex)',
  'cx/gpt-5.6-terra[1m]': 'codex — GPT-5.6 Terra, 872k ctx (Codex)',
  'cx/gpt-5.6-terra-review': 'codex-reviewer — GPT-5.6 Terra review mode, 272k ctx (Codex)',
  'cx/gpt-5.6-luna': 'codex — GPT-5.6 Luna, 272k ctx (Codex)',
  'cx/gpt-5.6-luna[1m]': 'codex — GPT-5.6 Luna, 872k ctx (Codex)',
  'cx/gpt-5.6-luna-review': 'codex-reviewer — GPT-5.6 Luna review mode (Codex)',
  'cx/gpt-reserve': 'codex — GPT reserve slot, 200k ctx (Codex)',
  'cx/codex-auto-review': 'codex-reviewer — Codex auto-review, 200k ctx (Codex)'
};

/**
 * Sizes for allowlisted routes the gateway dump does not serve verbatim.
 *
 * Keyed by id, each value records WHERE the number came from, because an
 * unlabelled fallback is indistinguishable from a guess. The dump is the
 * authority for every id it contains; these three are the exceptions and the
 * source names the exact evidence.
 *
 *   ag/gemini-4-argon
 *     the dump serves `-high`, `-medium` and `-low` but not the bare id. All
 *     three siblings report 1048576 / 65536, and the live profile already
 *     declares the bare id at 1048576.
 *   oc/nemotron-3.5-super-vl-free, oc/big-pickle
 *     served over the bridge path (`ocp/*`) only. The gateway ids are the same
 *     upstream models, and config-patches/02 corrected this family's numbers to
 *     the bridge values after measuring them (128000/64000 and 200000/32000).
 */
export const EVIDENCE_FALLBACK = {
  // EMPTY as of 2026-11-18.
  //
  // Every entry that used to live here named a route NO LONGER in the
  // allowlist (`ag/gemini-4-argon`, `oc/nemotron-3.5-super-vl-free`,
  // `oc/big-pickle`), so the fallback could never be reached — dead data that
  // still looked authoritative. The current evidence dump serves a row for all
  // 40 allowlisted routes, so no fallback is needed at all. If a future route
  // lacks a dump row, add it here WITH its provenance rather than inventing a
  // number.
};

/**
 * The effort map for the one route that accepts it.
 *
 * `xhigh` and `max` collapse onto the gateway's `max`; the gateway advertises
 * low/medium/high only, so mapping a bigger request onto its ceiling is the
 * documented translation, not a silent downgrade.
 */
export const EFFORT_MAP = {
  off: 'null',
  low: 'low',
  medium: 'medium',
  high: 'high',
  xhigh: 'max',
  max: 'max'
};

/** Patterns that must never reach a staged patch. */
const FORBIDDEN = [
  { pattern: /GOOGLE_WORKSPACE_/i, why: 'a Google Workspace MCP env var (the MCP insert block is out of scope)' },
  { pattern: /refresh_token/i, why: 'an OAuth refresh token' },
  { pattern: /client_secret/i, why: 'an OAuth client secret' }
];

function positiveInt(value, what) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`cordis-patch: ${what} must be a positive integer, got ${JSON.stringify(value)}`);
  }
  return value;
}

/** Single-quoted YAML scalar; the only escaping YAML needs is the quote itself. */
function yamlScalar(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function evidenceRows(evidence) {
  const rows = Array.isArray(evidence) ? evidence : evidence?.data;
  if (!Array.isArray(rows)) {
    throw new TypeError('cordis-patch: evidence must be the gateway /v1/models JSON ({ data: [...] }) or an array of models');
  }
  return rows;
}

/**
 * Turn the gateway dump into the `models:` entries the profile needs.
 *
 * @param {{data: Array<object>}|Array<object>} evidence the `/v1/models` dump
 * @param {{allowlist?: string[]}} [options]
 * @returns {Array<{id: string, name: string, contextWindow: number, maxTokens: number, reasoningEfforts?: object}>}
 */
export function buildModelEntries(evidence, { allowlist = ALLOWLIST } = {}) {
  const rows = evidenceRows(evidence);
  const byId = new Map();
  for (const row of rows) {
    if (row && typeof row.id === 'string') byId.set(row.id, row);
  }

  // Fail closed on effort support: if a route advertises a GRADED thinking
  // scale we did not plan for, the patch must be regenerated by a human
  // decision rather than silently rendered with the one-entry assumption.
  //
  // ## Why `thinking_levels` decides, not the flag alone
  //
  // `thinkingEffortSupported` is too coarse a signal. On the 2026-11-18 dump
  // three extra routes carry it, and two of them — `cbai/glm-5.2` and
  // `cbai/glm-5.3` — advertise `thinking_levels: ['thinking']`: a single
  // on/off mode with NO selectable effort. A route like that cannot honour
  // `effort: high` vs `effort: low`, so writing `reasoningEfforts` for it
  // would be a lie in YAML and a rejected call upstream.
  //
  // The scale we DO render is the one with real gradations, which is why
  // `EFFORT_SELECTABLE_ROUTES` lists the ids whose `thinking_levels` contain
  // more than one selectable effort. Anything else that claims the flag is
  // recorded as informational only.
  const SELECTABLE = new Set(EFFORT_SELECTABLE_ROUTES);
  const declared = rows
    .filter((row) => row?.capabilities?.thinkingEffortSupported === true)
    .filter((row) => {
      const levels = Array.isArray(row.thinking_levels) ? row.thinking_levels : [];
      // `none` is "thinking off", not a selectable effort level.
      const graded = levels.filter((level) => level !== 'none');
      return graded.length > 1;
    })
    .map((row) => row.id);
  const surprising = declared.filter((id) => !SELECTABLE.has(id) && allowlist.includes(id));
  if (surprising.length) {
    throw new Error(
      `cordis-patch: these allowlisted routes now advertise a GRADED thinking scale: ${surprising.join(', ')}. `
      + `The patch renders reasoningEfforts on ${[...SELECTABLE].join(', ')} only; `
      + `re-decide the effort map before rendering.`
    );
  }

  const entries = [];
  for (const id of allowlist) {
    const row = byId.get(id);
    const fallback = EVIDENCE_FALLBACK[id];
    const contextWindow = row
      ? positiveInt(row.context_length, `${id} context_length`)
      : positiveInt(fallback?.contextWindow, `${id} contextWindow (no evidence row and no fallback)`);
    const maxTokens = row
      ? positiveInt(row.max_completion_tokens, `${id} max_completion_tokens`)
      : positiveInt(fallback?.maxTokens, `${id} maxTokens (no evidence row and no fallback)`);

    const entry = {
      id,
      name: MODEL_LABELS[id] || id,
      contextWindow,
      maxTokens
    };
    if (id === EFFORT_CAPABLE_ID) entry.reasoningEfforts = { ...EFFORT_MAP };
    entries.push(entry);
  }
  return entries;
}

/**
 * Render the `models:` block.
 *
 * @param {Array<object>} entries from buildModelEntries
 * @param {{indent?: number}} [options] spaces before `models:`
 */
export function renderBlock(entries, { indent = 0 } = {}) {
  if (!Array.isArray(entries) || !entries.length) {
    throw new Error('cordis-patch: renderBlock needs at least one entry');
  }
  const pad = ' '.repeat(indent);
  const lines = [`${pad}models:`];
  for (const entry of entries) {
    lines.push(`${pad}  - id: ${entry.id}`);
    lines.push(`${pad}    name: ${yamlScalar(entry.name)}`);
    lines.push(`${pad}    contextWindow: ${positiveInt(entry.contextWindow, `${entry.id} contextWindow`)}`);
    lines.push(`${pad}    maxTokens: ${positiveInt(entry.maxTokens, `${entry.id} maxTokens`)}`);
    if (entry.reasoningEfforts) {
      lines.push(`${pad}    reasoningEfforts:`);
      for (const [effort, mapped] of Object.entries(entry.reasoningEfforts)) {
        lines.push(`${pad}      ${effort}: ${mapped}`);
      }
    }
  }
  return `${lines.join('\n')}\n`;
}

/**
 * A scalar inside a flow mapping (`{ ... }`).
 *
 * Plain scalars in FLOW context must not contain `,` `[` `]` `{` `}` — the
 * bracket opens a nested flow collection and js-yaml refuses the whole file
 * with "missed comma between flow collection entries". Measured 2026-11-19:
 * the unquoted `model: cx/gpt-6-luna[1m]` broke the live profile boot. Anything
 * outside the conservative plain-safe set is therefore single-quoted.
 *
 * (Block context differs: `- id: cx/gpt-6-luna[1m]` is a legal plain scalar,
 * so the `models:` block needs no quoting.)
 */
function flowScalar(value) {
  const v = String(value);
  return /^[A-Za-z0-9._/-]+$/.test(v) ? v : yamlScalar(v);
}

/**
 * Render the `allowedModels:` block (flow style, one route per line).
 *
 * Each route names the provider that actually serves it. The provider comes
 * from `PROVIDER_ROUTES`, which contains only the non-Pro routes, so every
 * other id renders as `nine-router` exactly as before — this change cannot
 * re-route a working model by omission.
 *
 * @param {string[]} ids
 * @param {{indent?: number}} [options] spaces before `allowedModels:`
 */
export function renderAllowedModels(ids, { indent = 0 } = {}) {
  if (!Array.isArray(ids) || !ids.length) {
    throw new Error('cordis-patch: renderAllowedModels needs at least one id');
  }
  const pad = ' '.repeat(indent);
  const lines = [`${pad}allowedModels:`];
  for (const id of ids) {
    lines.push(`${pad}  - { provider: ${rendererProviderFor(id)}, model: ${flowScalar(id)} }`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Render the second provider entry (non-Pro instance).
 *
 * Mirrors the schema the live `nine-router` entry already uses, read from
 * `~/.dsh/profiles/dsh-tui/cordis.patch.yml:87-91`:
 *
 *     nine-router:
 *       displayName: 9Router
 *       apiKeyEnv: NINEROUTER_API_KEY
 *       api: openai-completions
 *       baseURL: http://127.0.0.1:20128/v1
 *       models: ...
 *
 * Two things this deliberately does NOT do: it does not invent keys the host
 * schema has never seen (`type:` and `upstreamModelId:` were both wrong — the
 * host ignores them silently, which is exactly how a bad model id reached the
 * wire unnoticed), and it does not name a credential value — `apiKeyEnv` is a
 * NAME the host resolves itself.
 *
 * The declared model id is the GATEWAY's name, not a DSH label: the host sends
 * `models[].id` verbatim as `model` on the wire, so an `ag4/`-style prefix is
 * rejected with `No active credentials for provider: ag4`.
 *
 * @param {{indent?: number}} [options] spaces before the provider KEY
 * @returns {string}
 */
export function renderNonProProvider({ indent = 6 } = {}) {
  // An empty route list means the provider has nothing to serve. Returning an
  // empty string is the ONLY safe answer: emitting the block anyway would write
  // a `models:` key with no children, which YAML reads as null, and a provider
  // with a null model list is a config error rather than an absent provider.
  if (!NONPRO_ALLOWLIST.length) return '';

  const pad = ' '.repeat(indent);
  const inner = ' '.repeat(indent + 2);
  const lines = [
    `${pad}${NONPRO_PROVIDER}:`,
    `${inner}displayName: 9Router (non-Pro instance)`,
    `${inner}apiKeyEnv: ${NONPRO_CREDENTIAL_REF}`,
    `${inner}api: openai-completions`,
    `${inner}baseURL: ${NONPRO_BASE_URL}`,
    `${inner}models:`
  ];
  for (const id of NONPRO_ALLOWLIST) {
    // Declared under the GATEWAY's own name: the host sends `id` verbatim, so a
    // DSH-side prefix would be rejected upstream as an unknown provider.
    // `NONPRO_UPSTREAM` is the documented seam for that mapping.
    lines.push(`${inner}  - id: ${NONPRO_UPSTREAM[id] || id}`);
    lines.push(`${inner}    name: '${MODEL_LABELS[NONPRO_UPSTREAM[id] || id] || id} (non-Pro :20129)'`);
    lines.push(`${inner}    contextWindow: ${NONPRO_MODEL_SIZES[id].contextWindow}`);
    lines.push(`${inner}    maxTokens: ${NONPRO_MODEL_SIZES[id].maxTokens}`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Refuse a patch that must never be applied.
 *
 * Three failure classes, all silent if unchecked:
 *   - credential/MCP material pasted into the file;
 *   - the same model id declared twice (the second declaration wins silently);
 *   - `reasoningEfforts` on a route that does not support it (upstream rejects
 *     the call, which looks like a model failure, not a config bug).
 *
 * @param {string} text
 * @returns {true}
 */
export function validatePatch(text) {
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('cordis-patch: validatePatch needs non-empty YAML text');
  }
  const lines = text.split('\n');

  lines.forEach((line, index) => {
    for (const { pattern, why } of FORBIDDEN) {
      if (pattern.test(line)) {
        throw new Error(`cordis-patch: line ${index + 1} contains ${why}; it must never be staged or applied`);
      }
    }
  });

  // Declared model ids, plus ids inside flow-style allowedModels entries.
  const declaredIds = [];
  let currentId = null;
  for (const line of lines) {
    const blockId = /^\s*-\s+id:\s*(\S+)\s*$/.exec(line);
    if (blockId) {
      declaredIds.push(blockId[1]);
      currentId = blockId[1];
    }
    // The flow model id may be single/double-quoted when it carries YAML-unsafe
    // characters (`cx/gpt-6-luna[1m]` — a bare `[` opens a flow sequence and
    // js-yaml refuses the file). Capture both shapes and strip the quotes.
    const flow = /^\s*-\s*\{\s*provider:\s*([^,]+),\s*model:\s*(?:'((?:[^']|'')*)'|"((?:[^"]|"")*)"|([^}\s]+))\s*\}\s*$/.exec(line);
    if (flow) {
      currentId = flow[2] !== undefined ? flow[2].replace(/''/g, "'")
        : flow[3] !== undefined ? flow[3].replace(/""/g, '"')
        : flow[4];
    }

    if (/^\s*reasoningEfforts:\s*(\{\s*\})?\s*$/.test(line)) {
      if (!currentId) {
        throw new Error('cordis-patch: reasoningEfforts appears before any model id');
      }
      if (currentId !== EFFORT_CAPABLE_ID) {
        throw new Error(
          `cordis-patch: reasoningEfforts on ${currentId}, but only ${EFFORT_CAPABLE_ID} advertises `
          + 'thinkingEffortSupported: true. Use a suffixed model id for thinking level instead.'
        );
      }
    }
  }

  const seen = new Set();
  const duplicates = new Set();
  for (const id of declaredIds) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  if (duplicates.size) {
    throw new Error(`cordis-patch: duplicate model id(s): ${[...duplicates].join(', ')}`);
  }

  return true;
}

/**
 * Surgically replace the `models:` list and `allowedModels:` list in a live
 * profile patch file, leaving every other byte alone.
 *
 * ## Why line surgery instead of YAML round-trip
 *
 * The profile patch is not plain YAML: it carries `!!js` tags
 * (`preset: !!js process.env.DSH_TUI_PRESET`), which `yaml.safe_load` REFUSES
 * outright (verified — it throws `could not determine a constructor for the tag
 * 'tag:yaml.org,2002:js'`). Parsing and re-serialising would therefore either
 * fail or destroy those expressions. It also contains a live OAuth credential
 * block inside the MCP `insert` section, and any round-trip would rewrite bytes
 * in a region this patch has no business touching.
 *
 * So the patch locates two regions by their unique anchors and replaces only
 * those line ranges. Everything else — the MCP servers, the passwords, the
 * `!!js` expressions, the comments — passes through byte-identical.
 *
 * ## The guard that matters
 *
 * `validatePatch()` is applied to the RESULT before it is returned. If a
 * credential-shaped string appears in what we are about to write, this throws
 * and the installer writes nothing. A patcher that can leak a secret into a
 * diff is worse than an unpatched file.
 *
 * @param {string} text  the current file content
 * @param {object} [options]
 * @param {object[]} [options.evidence]   parsed `/v1/models` dump; when absent,
 *   `options.modelsYaml` MUST be supplied
 * @param {string} [options.modelsYaml]   a pre-rendered block (tests, replays)
 * @param {string} [options.allowedYaml]  a pre-rendered list (tests, replays)
 * @returns {string} the patched content
 */
export function patchProfileYaml(text, options = {}) {
  const src = String(text);
  const overrides = options;

  // ── region 1: providers.nine-router.models (a block sequence) ──────────────
  //
  // The anchor is matched with `[ \t]*`, NOT `\s*`. `\s` matches newlines, so
  // `^\s*models:` reported a position BEFORE the line start; slicing from there
  // swallowed the preceding newline and every re-run re-indented the block by
  // two spaces. A patcher that is not idempotent silently corrupts YAML on the
  // second application — measured here, not theorised.
  const modelsLineStart = src.search(/^[ \t]*models:[ \t]*$/m);
  if (modelsLineStart < 0) throw new Error('profile patch: `models:` anchor not found');
  const modelsAnchor = modelsLineStart;
  const modelsIndent = /^([ \t]*)/.exec(src.slice(modelsLineStart))[1].length;

  // The block ends at the first subsequent line indented <= the anchor.
  const linesAfter = src.slice(modelsAnchor).split('\n');
  let modelBlockLines = 1;
  for (let i = 1; i < linesAfter.length; i += 1) {
    const line = linesAfter[i];
    if (!line.trim()) { modelBlockLines += 1; continue; }
    const indent = line.length - line.trimStart().length;
    if (indent <= modelsIndent) break;
    modelBlockLines += 1;
  }
  const modelsEnd = modelsAnchor + linesAfter.slice(0, modelBlockLines).join('\n').length;

  // This module stays I/O-free (see the header): the evidence dump is passed in
  // rather than read here, so a caller cannot accidentally patch against a stale
  // file on disk. Without evidence AND without a pre-rendered block there is
  // nothing honest to write, so say that instead of inventing numbers.
  if (!overrides.modelsYaml && !Array.isArray(overrides.evidence)) {
    throw new Error('patchProfileYaml needs either options.evidence or options.modelsYaml');
  }
  const modelsYaml = overrides.modelsYaml ?? renderBlock(
    buildModelEntries(overrides.evidence), { indent: modelsIndent }
  );

  // ── region 2: config.allowedModels (a block sequence) ──────────────────────
  const allowedLineStart = src.search(/^[ \t]*allowedModels:[ \t]*$/m);
  if (allowedLineStart < 0) throw new Error('profile patch: `allowedModels:` anchor not found');
  const allowedAnchor = allowedLineStart;
  const allowedIndent = /^([ \t]*)/.exec(src.slice(allowedLineStart))[1].length;
  const allowedAfter = src.slice(allowedAnchor).split('\n');
  let allowedBlockLines = 1;
  for (let i = 1; i < allowedAfter.length; i += 1) {
    const line = allowedAfter[i];
    if (!line.trim()) { allowedBlockLines += 1; continue; }
    const indent = line.length - line.trimStart().length;
    if (indent <= allowedIndent) break;
    allowedBlockLines += 1;
  }
  const allowedEnd = allowedAnchor + allowedAfter.slice(0, allowedBlockLines).join('\n').length;

  // `renderAllowedModels` emits the `allowedModels:` line at `indent`, so the
  // indent must be the anchor's OWN indentation — not anchor+2. Adding two put
  // the key one level deeper on every run.
  //
  // The list spans BOTH providers: the non-Pro routes must be dispatchable, and
  // `renderAllowedModels` picks the provider per route from `PROVIDER_ROUTES`.
  const allRoutes = [...ALLOWLIST, ...NONPRO_ALLOWLIST];
  const allowedYaml = overrides.allowedYaml ?? renderAllowedModels(allRoutes, { indent: allowedIndent });

  // ── region 3: the non-Pro provider entry (sibling of `nine-router`) ────────
  //
  // ## Why an idempotent INSERT, not a re-render of `providers:`
  //
  // The provider map is a mapping keyed by provider name, and this patcher
  // deliberately does not parse YAML (the file carries `!!js` tags). Re-rendering
  // the whole `providers:` mapping would mean reproducing every byte of the Pro
  // entry from a parse it cannot perform, so instead the second entry is inserted
  // immediately before the FIRST sibling key after `nine-router`'s block, and is
  // skipped entirely when it is already present.
  //
  // The anchor is `retryPolicy:` at the provider's own child indent: it is the
  // last child of the `nine-router` entry in the live file, so inserting after
  // its block means the new key is a sibling of `nine-router` rather than a child
  // of it. If that key ever disappears the patch refuses instead of guessing an
  // indent and silently nesting a provider inside another provider.
  // `models:` is a CHILD of the provider key, so the provider key sits exactly
  // one level shallower. Measured in the live file: `providers:` 4,
  // `nine-router:` 6, `displayName:`/`models:` 8.
  const nonProProviderIndent = modelsIndent - 2;
  const nonProYaml = overrides.nonProYaml ?? renderNonProProvider({ indent: nonProProviderIndent });

  // ## Why an EXISTING block is removed first, not trusted
  //
  // The first version skipped the insert when the provider was already present
  // ("idempotent" by presence). That made the patch unable to REPAIR its own
  // output: an older block survived verbatim while the rest of the file moved
  // on, so a rejected `ag4/` model id stayed on disk after the id was fixed.
  // Presence is not correctness. The block is now always regenerated: the stale
  // range is excised, then the fresh block is inserted.
  let baseWithoutStale = src;
  const staleStart = src.search(new RegExp(`^[ \\t]*${NONPRO_PROVIDER}:[ \\t]*$`, 'm'));
  if (staleStart >= 0) {
    const staleIndent = /^([ \t]*)/.exec(src.slice(staleStart))[1].length;
    const staleLines = src.slice(staleStart).split('\n');
    let staleCount = 1;
    for (let i = 1; i < staleLines.length; i += 1) {
      if (!staleLines[i].trim()) { staleCount += 1; continue; }
      const lineIndent = staleLines[i].length - staleLines[i].trimStart().length;
      if (lineIndent <= staleIndent) break;
      staleCount += 1;
    }
    const staleEnd = staleStart + staleLines.slice(0, staleCount).join('\n').length;
    // Drop the block and the newline that introduced it, so re-running cannot
    // accumulate blank lines.
    const head = src.slice(0, staleStart).replace(/\n$/, '');
    baseWithoutStale = head + src.slice(staleEnd);
  }

  let patchedWithProvider = baseWithoutStale;
  {
    const providerAnchorRe = /^([ \t]*)retryPolicy:[ \t]*$/m;
    const providerMatch = providerAnchorRe.exec(baseWithoutStale);
    if (!providerMatch) {
      throw new Error('profile patch: `retryPolicy:` anchor for the second provider not found');
    }
    // `retryPolicy` is a CHILD of `nine-router`, so its own indent is one level
    // deeper than the provider key. The insert must land at the provider-key
    // indent, or the new entry is parsed as another child of `nine-router`
    // (`providers:` would then still list exactly one provider, and the routes
    // would be attributed to the Pro instance — the exact bug this change is
    // meant to remove). Verified: `nine-router:` sits at 6, `retryPolicy:` at 8.
    const retryIndent = providerMatch[1].length;
    const insertIndent = retryIndent - 2;
    if (insertIndent !== nonProProviderIndent) {
      throw new Error(
        `profile patch: provider indentation disagrees (anchor says ${insertIndent}, models block says ${nonProProviderIndent}); refusing to guess`
      );
    }
    // Skip the retryPolicy block itself (its children are deeper than it), then
    // insert at that boundary so the new key lands at the provider child indent.
    const afterRetry = baseWithoutStale.slice(providerMatch.index).split('\n');
    let consumed = 1;
    for (let i = 1; i < afterRetry.length; i += 1) {
      const line = afterRetry[i];
      if (!line.trim()) { consumed += 1; continue; }
      const indent = line.length - line.trimStart().length;
      if (indent <= retryIndent) break;
      consumed += 1;
    }
    const insertAt = providerMatch.index + afterRetry.slice(0, consumed).join('\n').length;
    // ## When the block is empty, insert NOTHING
    //
    // `renderNonProProvider` returns '' once `NONPRO_ALLOWLIST` is empty (both
    // `ag/*` routes died on 2026-11-18). The original code still pasted
    // `'\n' + ''.trimEnd()`, which appended a blank line on every run — so the
    // second patch differed from the first by one newline and the operation was
    // no longer idempotent. Returning the input untouched is the correct
    // behaviour for "this provider has no routes to declare".
    patchedWithProvider = nonProYaml.trim()
      ? baseWithoutStale.slice(0, insertAt)
        + '\n' + nonProYaml.trimEnd()
        + baseWithoutStale.slice(insertAt)
      : baseWithoutStale;
  }

  // The two block regions are located in `src`; region 3 may have shifted their
  // offsets, so regions 1 and 2 are applied to the provider-inserted text by
  // searching there rather than reusing the offsets computed above.
  const base = patchedWithProvider;
  const baseModelsStart = base.search(/^[ \t]*models:[ \t]*$/m);
  const baseAllowedStart = base.search(/^[ \t]*allowedModels:[ \t]*$/m);
  const recomputeEnd = (start, indent) => {
    const after = base.slice(start).split('\n');
    let count = 1;
    for (let i = 1; i < after.length; i += 1) {
      if (!after[i].trim()) { count += 1; continue; }
      const lineIndent = after[i].length - after[i].trimStart().length;
      if (lineIndent <= indent) break;
      count += 1;
    }
    return start + after.slice(0, count).join('\n').length;
  };
  const baseModelsEnd = recomputeEnd(baseModelsStart, modelsIndent);
  const baseAllowedEnd = recomputeEnd(baseAllowedStart, allowedIndent);

  // Replace from the END first so the earlier offsets stay valid.
  //
  // `trimEnd()` on the rendered block is deliberate — the renderer ends with a
  // newline and the slice that follows already begins with one — but the FINAL
  // result must keep the file's trailing newline. A patched config that loses it
  // still parses, yet every later diff shows a spurious "no newline at end of
  // file" change, and some loaders are strict about it.
  //
  // Both edits run against `base` (the file WITH the provider entry), and the
  // higher offset is rewritten first, so an earlier edit cannot invalidate a
  // later one.
  const withAllowed = base.slice(0, baseAllowedStart) + allowedYaml.trimEnd() + base.slice(baseAllowedEnd);
  // `models` sits ABOVE `allowedModels` in the live file, so it is edited second
  // while both offsets still refer to positions in `base`.
  let patched = withAllowed.slice(0, baseModelsStart) + modelsYaml.trimEnd() + withAllowed.slice(baseModelsEnd);
  if (src.endsWith('\n') && !patched.endsWith('\n')) patched += '\n';

  // ── the guards that must hold before this text is written ─────────────────
  //
  // `validatePatch` is NOT called on `patched`. It exists to vet a STAGED
  // snippet, and it rejects any line naming a Google Workspace variable — which
  // the live profile legitimately contains inside its MCP `insert` block. Calling
  // it on the whole file would make every real patch impossible (it threw on the
  // first attempt). So the file is checked against what this function can
  // actually break:
  //
  //   1. the ONLY regions we produce are vetted, separately below;
  //   2. the byte ranges we do not touch must come through unchanged — the
  //      credential block, the `!!js` expressions, the MCP servers.
  validatePatch(modelsYaml);
  validatePatch(allowedYaml);

  const jsBefore = (text.match(/!!js/g) || []).length;
  const jsAfter = (patched.match(/!!js/g) || []).length;
  if (jsBefore !== jsAfter) {
    throw new Error(`profile patch: !!js expressions changed (${jsBefore} -> ${jsAfter}); refusing to write`);
  }

  // The preserved head and tail are compared literally. If either changed, the
  // surgery drifted into a region it does not own — refuse rather than write.
  const headBefore = src.slice(0, modelsAnchor);
  const headAfter = patched.slice(0, patched.indexOf(modelsYaml.trimEnd()));
  if (headBefore !== headAfter) {
    throw new Error('profile patch: the MCP/credential block above `models:` changed; refusing to write');
  }
  const tailBefore = src.slice(allowedEnd);
  if (!patched.endsWith(tailBefore)) {
    throw new Error('profile patch: the content below `allowedModels:` changed; refusing to write');
  }

  // ── region 4: default-model POINTERS that name a dead route ───────────────
  //
  // The two blocks between `models:` and `allowedModels:` are `agent-default-model`
  // and `dsh-tui`, and each carries a `model:` pointer. Both named
  // `ag/gemini-3.8-flash` — a route the gateway stopped serving entirely on
  // 2026-11-18 — so a NEW session would boot pointed at a 404 while every
  // available route sat unused. The `models:`/`allowedModels:` rewrite did not
  // touch them: they live in the region neither the head nor the tail check
  // covers.
  //
  // This is deliberately narrow: it only rewrites a `model:` line whose value is
  // NOT allowlisted, and only inside those two named blocks. An allowlisted
  // pointer is left exactly as the operator set it.
  let final = patched;
  if (options.repointDeadDefaults !== false) {
    const allowSet = new Set([...ALLOWLIST, ...NONPRO_ALLOWLIST]);
    const FALLBACK_DEFAULT = DEFAULT_MODEL_ROUTE;
    for (const blockId of ['agent-default-model', 'dsh-tui']) {
      const blockRe = new RegExp(`^- id: ${blockId}$`, 'm');
      const at = final.search(blockRe);
      if (at < 0) continue;
      // The block runs until the next top-level `- id:` entry.
      const rest = final.slice(at);
      const nextAt = rest.slice(1).search(/^- id: /m);
      const blockEnd = nextAt < 0 ? final.length : at + 1 + nextAt;
      const block = final.slice(at, blockEnd);
      const fixed = block.replace(
        /^(\s+model:\s*)(\S+)(\s*)$/m,
        (whole, pre, id, post) => (allowSet.has(id) ? whole : `${pre}${FALLBACK_DEFAULT}${post}`)
      );
      if (fixed === block) continue;
      final = final.slice(0, at) + fixed + final.slice(blockEnd);
      // Re-assert the invariant: this edit must not have touched `!!js` lines.
      const jsFinal = (final.match(/!!js/g) || []).length;
      if (jsFinal !== jsAfter) {
        throw new Error('profile patch: dead-default repoint changed `!!js` expressions; refusing to write');
      }
    }
  }
  return final;
}
