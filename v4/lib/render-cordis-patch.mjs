#!/usr/bin/env node
/**
 * Render `config-patches/01-cordis-tui-v4-models.yml` from the gateway evidence.
 *
 * ## Why a script rather than hand-edited YAML
 *
 * The staged patch has 40 model entries and 40 allowlist entries (2026-11-19). Hand-editing
 * it means the profile a human eventually applies and the library the tests
 * check can disagree, and the disagreement is invisible — a stale
 * `contextWindow` only shows up as prompt compaction behaving oddly.
 *
 * This script is the only supported way to change the file. It:
 *   - reads the `/v1/models` dump (no network),
 *   - renders both blocks through `v4/lib/cordis-patch.mjs`,
 *   - runs `validatePatch` before writing, so a staged file that would leak an
 *     MCP env var or duplicate an id is never produced,
 *   - writes nothing when the rendered text is unchanged (so the file has no
 *     mtime churn in a review).
 *
 * Usage: node v4/lib/render-cordis-patch.mjs [--check]
 *   --check  exit 1 if the staged file differs from the rendered text; write nothing
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ALLOWLIST,
  NONPRO_ALLOWLIST,
  buildModelEntries,
  renderBlock,
  renderAllowedModels,
  renderNonProProvider,
  validatePatch
} from './cordis-patch.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = resolve(HERE, '..', '..');
const EVIDENCE = join(WORKSPACE, 'v4', 'evidence', 'gateway-models-evidence.json');
const OUT = join(WORKSPACE, 'config-patches', '01-cordis-tui-v4-models.yml');

const check = process.argv.includes('--check');

if (!existsSync(EVIDENCE)) {
  console.error(`evidence not found: ${EVIDENCE}`);
  process.exit(1);
}

const evidence = JSON.parse(readFileSync(EVIDENCE, 'utf8'));
const entries = buildModelEntries(evidence);

const HEADER = [
  '# 01 — cordis.patch.yml: v4 model catalogue + subagent allowlist (WP-1)',
  '#',
  '# STATUS: STAGED ONLY — a proposal, not an applied change. Applying it to',
  '# ~/.dsh/profiles/dsh-tui/cordis.patch.yml requires human confirmation.',
  '# Nothing in this workspace writes that file, and no test reads it.',
  '#',
  '# HOW TO APPLY (human, by hand):',
  '#   1. Back the profile up first.',
  '#   2. Replace ONLY the `models:` list inside `- id: llm-pi-ai`',
  '#      (providers.nine-router.models) with PART 1 below, keeping the',
  '#      surrounding keys (displayName, apiKeyEnv, api, baseURL, retryPolicy).',
  '#   3. Replace ONLY `config.allowedModels` inside',
  '#      `- id: dsh-tui-subagent-model-selection-settings` with PART 2.',
  '#   4. Validate the YAML before restarting the harness.',
  '#',
  '# NEVER TOUCH, in either direction:',
  '#   - the MCP `insert` block at the top of the profile (stdio server config),',
  '#   - any Google Workspace MCP env line: the `GOOGLE[_]WORKSPACE_*` prefix, or',
  '#     any OAuth credential line.',
  '#   Those hold live secrets. This patch does not need them and must not',
  '#   print, move, or rewrite them.',
  '#   (The prefix is written with brackets on purpose: validatePatch refuses',
  '#   any literal occurrence of it, so this warning cannot itself become the',
  '#   leak it warns about.)',
  '#',
  '# WHY reasoningEfforts APPEARS EXACTLY ONCE:',
  '#   `hive/deepseek-ai/deepseek-v4.1-flash-1017` is the only id in the gateway',
  '#   dump with capabilities.thinkingEffortSupported = true. Every ag/*, zd/*',
  '#   and oc/* entry must NOT carry reasoningEfforts: a route told it supports',
  '#   an effort parameter has the call rejected upstream, and that rejection',
  '#   looks like a model failure rather than a config bug. Thinking level for',
  '#   Gemini/Claude is picked by the suffixed model id (-high / -medium / -low).',
  '#',
  '# NUMBERS: contextWindow = context_length and maxTokens =',
  '#   max_completion_tokens, read from',
  '#   v4/evidence/gateway-models-evidence.json (a /v1/models dump). Every',
  '#   allowlisted id is served under its own row in that dump; EVIDENCE_FALLBACK',
  '#   in v4/lib/cordis-patch.mjs is the documented seam if that ever stops',
  '#',
  '# DO NOT HAND-EDIT the blocks below. Regenerate them with:',
  '#   node v4/lib/render-cordis-patch.mjs',
  '',
  '# ── PART 1: providers.nine-router.models (inside `- id: llm-pi-ai`) ─────────',
  renderBlock(entries, { indent: 10 }).trimEnd(),
  '',
  '# ── PART 2: config.allowedModels (inside `- id: dsh-tui-subagent-model-selection-settings`) ──',
  renderAllowedModels([...ALLOWLIST, ...NONPRO_ALLOWLIST], { indent: 4 }).trimEnd(),
  '',
  '# ── PART 3: providers.nine-router-nonpro — a SECOND provider, sibling of ──',
  '#            nine-router, inserted before `- id: agent-default-model`',
  '# EMPTY as of 2026-11-18 (the ag/* routes died; see NONPRO_MODEL_ROUTES in',
  '# v4/lib/cordis-patch.mjs), so this section renders nothing at all. Claude',
  '# 4.6 is now reachable on the PRO instance through the live Zed route',
  '# `zd/claude-sonnet-4-6`. To restore the second provider, verify a model',
  '# against :20129 first, then add it with its size in NONPRO_MODEL_SIZES.',
  renderNonProProvider({ indent: 6 }).trimEnd(),
  ''
].join('\n');

// Refuse to write a patch that fails its own contract.
validatePatch(HEADER);

const current = existsSync(OUT) ? readFileSync(OUT, 'utf8') : null;
if (current === HEADER) {
  console.log(`unchanged: ${OUT}`);
  process.exit(0);
}

if (check) {
  console.error(`STALE: ${OUT} differs from the rendered patch. Run without --check to regenerate.`);
  process.exit(1);
}

writeFileSync(OUT, HEADER);
console.log(`wrote ${OUT} (${HEADER.length} bytes, ${entries.length} models, ${ALLOWLIST.length} allowed)`);
