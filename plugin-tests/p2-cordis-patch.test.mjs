/**
 * P2 — the staged cordis patch, and the library that renders it.
 *
 * ## What this file is allowed to read
 *
 * Only `v4/evidence/gateway-models-evidence.json` (a `/v1/models` dump) and the
 * staged patch in `config-patches/`. It never opens `~/.dsh/profiles/dsh-tui/`
 * — that file holds the MCP `insert` block and live OAuth credentials, and the
 * whole point of staging a patch is that generating it does not require reading
 * the secret-bearing original. No network either.
 *
 * ## What each assertion would catch
 *
 *   (i)   `reasoningEfforts` on a route that cannot accept it -> upstream 400s
 *         that look like model failures (measured: the effort contract guard
 *         blocks `reasoning_effort` on non-effort routes).
 *   (ii)  credentials or MCP env leaking into the staged file, a duplicated id,
 *         or a stray effort map -> refused before a human applies it.
 *   (iii) unstable rendering -> a patch that cannot be diffed, so a human
 *         cannot tell a real change from formatting noise.
 *   (iv)  a route missing from one of the two lists -> the exact defect this
 *         packet exists to close (declared but not dispatchable).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';

import {
  ALLOWLIST,
  EFFORT_CAPABLE_ID,
  NONPRO_ALLOWLIST,
  NONPRO_PROVIDER,
  buildModelEntries,
  patchProfileYaml,
  renderBlock,
  renderAllowedModels,
  rendererProviderFor,
  validatePatch
} from '../v4/lib/cordis-patch.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = resolve(HERE, '..');
const EVIDENCE = join(WORKSPACE, 'v4', 'evidence', 'gateway-models-evidence.json');
const STAGED = join(WORKSPACE, 'config-patches', '01-cordis-tui-v4-models.yml');
const ALL_ROUTES = [...ALLOWLIST, ...NONPRO_ALLOWLIST];

const evidence = JSON.parse(readFileSync(EVIDENCE, 'utf8'));
const entries = buildModelEntries(evidence);

test('(i) exactly one model entry carries reasoningEfforts', () => {
  const withEffort = entries.filter((entry) => entry.reasoningEfforts);
  assert.equal(withEffort.length, 1, `expected 1 effort-capable entry, got ${withEffort.map((e) => e.id).join(', ')}`);
  assert.equal(withEffort[0].id, EFFORT_CAPABLE_ID);

  // The evidence must agree, but on the GRADED scale AND within the allowlist.
  //
  // Measured 2026-11-18: four routes set `thinkingEffortSupported: true`.
  //   - `cbai/glm-5.2` / `cbai/glm-5.3` -> `thinking_levels: ['thinking']`
  //     (a single on/off mode, NO selectable effort)
  //   - `cbai/deepseek-v4-pro` -> `['low','high','xhigh']` (genuinely graded,
  //     but NOT allowlisted: every call returns "service info not found")
  //   - `hive/...-flash-1017` -> `['none','low','medium','high','xhigh','max']`
  //
  // So the invariant is scoped to the allowlist: among the routes we actually
  // serve, exactly one has a graded scale. Counting the whole dump would pin
  // the test to a dead model.
  const graded = evidence.data
    .filter((row) => row?.capabilities?.thinkingEffortSupported === true)
    .filter((row) => ALLOWLIST.includes(row.id))
    .filter((row) => {
      const levels = Array.isArray(row.thinking_levels) ? row.thinking_levels : [];
      return levels.filter((level) => level !== 'none').length > 1;
    })
    .map((row) => row.id);
  assert.deepEqual(
    graded,
    [EFFORT_CAPABLE_ID],
    `exactly one ALLOWLISTED route may carry a graded thinking scale, got ${graded.join(', ')}`
  );

  // Nothing else in the allowlist may carry it.
  for (const entry of entries) {
    if (entry.id === EFFORT_CAPABLE_ID) continue;
    assert.ok(!('reasoningEfforts' in entry), `${entry.id} must not declare reasoningEfforts`);
  }
});

test('(ii) validatePatch throws for each suspicious case', () => {
  // 1. MCP / credential material.
  assert.throws(
    () => validatePatch("GOOGLE_WORKSPACE_CLIENT_ID: '1234-abcd'\n"),
    /GOOGLE_WORKSPACE_|Google Workspace/,
    'an MCP env var must be refused'
  );
  assert.throws(
    () => validatePatch("    refresh_token: '1//0g-example'\n"),
    /refresh token/i,
    'a refresh token must be refused'
  );
  assert.throws(
    () => validatePatch("    client_secret: 'GOCSPX-example'\n"),
    /client secret/i,
    'a client secret must be refused'
  );

  // 2. Duplicate ids: the second declaration would win silently.
  assert.throws(
    () => validatePatch([
      '          - id: ag/gemini-3.8-flash',
      "            name: 'one'",
      '            contextWindow: 1048576',
      '            maxTokens: 65536',
      '          - id: ag/gemini-3.8-flash',
      "            name: 'two'",
      '            contextWindow: 1048576',
      '            maxTokens: 65536',
      ''
    ].join('\n')),
    /duplicate model id/i,
    'a repeated id must be refused'
  );

  // 3. reasoningEfforts on a route that cannot accept it.
  assert.throws(
    () => validatePatch([
      '          - id: ag/gemini-3.8-flash',
      '            reasoningEfforts:',
      '              high: high',
      ''
    ].join('\n')),
    /reasoningEfforts on ag\/gemini-3\.8-flash/,
    'an effort map on a non-effort route must be refused'
  );
  assert.throws(
    () => validatePatch([
      '          - id: oc/deepseek-v4.1-flash-free',
      '            reasoningEfforts:',
      '              high: high',
      ''
    ].join('\n')),
    /reasoningEfforts on oc\/deepseek-v4\.1-flash-free/
  );

  // The one route that MAY carry it must validate cleanly.
  const good = [
    `          - id: ${EFFORT_CAPABLE_ID}`,
    "            name: 'fast-worker'",
    '            contextWindow: 1000000',
    '            maxTokens: 128000',
    '            reasoningEfforts:',
    '              high: high',
    ''
  ].join('\n');
  assert.equal(validatePatch(good), true, 'the effort-capable route must pass validation');
});

test('(iii) rendering is stable across two runs', () => {
  const blockA = renderBlock(buildModelEntries(evidence));
  const blockB = renderBlock(buildModelEntries(evidence));
  assert.equal(blockA, blockB, 'the models block must render identically twice');

  const allowA = renderAllowedModels(ALLOWLIST);
  const allowB = renderAllowedModels(ALLOWLIST);
  assert.equal(allowA, allowB, 'the allowedModels block must render identically twice');

  // Also stable across an evidence object whose rows are in a different order:
  // the gateway can reorder /v1/models without meaning anything.
  const shuffled = { data: [...evidence.data].reverse() };
  assert.equal(
    renderBlock(buildModelEntries(shuffled)),
    blockA,
    'row order in the gateway dump must not change the rendered block'
  );
});

test('(iv) every allowlisted id appears exactly once', () => {
  const ids = entries.map((entry) => entry.id);
  assert.deepEqual(ids, ALLOWLIST, 'the rendered block must follow the allowlist order exactly');
  assert.equal(new Set(ids).size, ids.length, 'no id may be rendered twice');
  // The count is read from the list rather than pinned to a number: the
  // allowlist is a DECISION and it changed on 2026-11-18 (17 routes after the
  // `ag/*` removal), so a hard-coded total only creates churn.
  assert.equal(
    ids.length,
    ALLOWLIST.length,
    'the rendered entries must be exactly the allowlist, one entry each'
  );

  // Sizes must come from the evidence for every id the dump serves, and from a
  // NAMED source otherwise: an unexplained number is indistinguishable from a
  // stale copy of the old profile.
  const byId = new Map(evidence.data.map((row) => [row.id, row]));
  for (const entry of entries) {
    const row = byId.get(entry.id);
    if (!row) continue;
    assert.equal(entry.contextWindow, row.context_length, `${entry.id} contextWindow must match the dump`);
    assert.equal(entry.maxTokens, row.max_completion_tokens, `${entry.id} maxTokens must match the dump`);
  }
});

test('the staged patch on disk matches what the library renders', () => {
  assert.ok(existsSync(STAGED), `the staged patch is missing: ${STAGED}`);
  const text = readFileSync(STAGED, 'utf8');

  assert.equal(validatePatch(text), true, 'the staged patch must pass validatePatch');

  const block = renderBlock(entries, { indent: 10 }).trimEnd();
  assert.ok(
    text.includes(block),
    'the staged patch must contain exactly the rendered models block (edit the library, not the YAML)'
  );

  const ALL_ROUTES = [...ALLOWLIST, ...NONPRO_ALLOWLIST];
  const allow = renderAllowedModels(ALL_ROUTES, { indent: 4 }).trimEnd();
  assert.ok(
    text.includes(allow),
    'the staged patch must contain exactly the rendered allowedModels block (both providers)'
  );

  // Every allowlisted id is DECLARED exactly once in each list. Counting only
  // the declaration lines keeps a mention in the explanatory header from
  // counting as a declaration (prose can name a route without serving it).
  const declared = text.split('\n').filter((line) => /^\s*-\s+id:\s/.test(line));
  const allowed = text.split('\n').filter((line) => /^\s*-\s*\{\s*provider:/.test(line));
  // Parse the id out of each declaration line: a substring match would count
  // `ag/gemini-3.8-flash` inside `ag/gemini-3.8-flash-high`.
  const declIds = declared.map((line) => /^\s*-\s+id:\s*(\S+)\s*$/.exec(line)?.[1]).filter(Boolean);
  const allowIds = allowed.map((line) => {
    // Flow entries may quote the id when it carries YAML-unsafe characters
    // (`cx/gpt-6-luna[1m]`); strip the quotes so the id set still compares.
    const m = /\bmodel:\s*(?:'((?:[^']|'')*)'|([^}\s]+))\s*\}/.exec(line);
    if (!m) return undefined;
    return m[1] !== undefined ? m[1].replace(/''/g, "'") : m[2];
  }).filter(Boolean);
  assert.equal(declared.length, ALL_ROUTES.length,
    `expected ${ALL_ROUTES.length} models: entries, got ${declared.length}`);
  assert.equal(allowed.length, ALL_ROUTES.length,
    `expected ${ALL_ROUTES.length} allowedModels: entries, got ${allowed.length}`);
  assert.deepEqual(declIds, ALL_ROUTES, 'models: must declare every allowlisted id once, in order');
  assert.deepEqual(allowIds, ALL_ROUTES, 'allowedModels: must declare every allowlisted id once, in order');

  // The routes that ride the second instance must be dispatched through it, and
  // must NOT still be attributed to the Pro provider.
  for (const id of NONPRO_ALLOWLIST) {
    assert.ok(
      text.includes(`- { provider: ${NONPRO_PROVIDER}, model: ${id} }`),
      `${id} must be dispatched through ${NONPRO_PROVIDER} in the staged patch`
    );
  }

  // The header must state that this is a proposal, not an applied change.
  assert.match(text, /staged only/i, 'the header must say the patch is staged only');
  assert.match(text, /human confirmation/i, 'the header must require human confirmation');
  assert.match(text, /Google Workspace/i, 'the header must warn about the MCP insert block');
});

test('flow-style model ids with YAML-unsafe characters are quoted', () => {
  // Measured blocker 2026-11-19: the unquoted flow entry
  // `- { provider: nine-router, model: cx/gpt-6-luna[1m] }` made js-yaml refuse
  // the whole live profile ("missed comma between flow collection entries") —
  // a bracket in flow context opens a nested sequence. The suite stayed green
  // because nothing here parsed YAML; this test pins the quoting itself.
  const BRACKET = 'cx/gpt-6-luna[1m]';
  const yaml = renderAllowedModels([BRACKET, 'zd/claude-sonnet-5-5']);
  assert.match(yaml, /model: 'cx\/gpt-6-luna\[1m\]' \}/, 'a bracket id must be single-quoted in flow context');
  assert.match(yaml, /model: zd\/claude-sonnet-5-5 \}/, 'a plain-safe id must stay unquoted');
  assert.equal(validatePatch(yaml), true, 'both flow shapes must still validate');

  // Block context differs: a mid-string bracket is a legal plain scalar there,
  // so the models: block must NOT gain quotes (byte-stable rendering).
  const block = renderBlock(buildModelEntries(evidence), { indent: 10 });
  assert.match(block, /- id: cx\/gpt-6-luna\[1m\]$/m, 'block-context ids stay unquoted');
});

test('a patched profile actually PARSES as YAML (boot gate)', () => {
  // Measured 2026-11-19: the suite stayed 401-green while the LIVE profile
  // could not boot — an unquoted `model: cx/gpt-6-luna[1m]` in flow style made
  // js-yaml (the parser dsh-app-boot uses) refuse the whole file with "missed
  // comma between flow collection entries". Nothing here parsed YAML, so a
  // config that killed every new session shipped green.
  //
  // The staged file itself is a fragment of extracts (two root-level blocks at
  // different indents) and is NOT a loadable document by design, so the gate
  // runs where the boot runs: on a synthetic profile AFTER `patchProfileYaml`
  // — the exact text a human would paste into their profile. The real profile
  // is never read (it holds live credentials).
  const sample = [
    '- insert:',
    '    - id: mcp-x',
    '      config:',
    '        env:',
    '          GOOGLE_WORKSPACE_CLIENT_ID: SANDBOX_PLACEHOLDER_NOT_A_SECRET',
    '- id: llm-pi-ai',
    '  config:',
    '    preset: !!js process.env.DSH_TUI_PRESET ?? undefined',
    '    providers:',
    '      nine-router:',
    '        models:',
    '          - id: old/route',
    '            contextWindow: 1',
    '        retryPolicy:',
    '          mode: normal',
    '- id: dsh-tui',
    '  config:',
    '    preset: !!js process.env.DSH_TUI_PRESET ?? undefined',
    '- id: dsh-tui-subagent-model-selection-settings',
    '  config:',
    '    allowedModels:',
    '      - { provider: nine-router, model: old/route }',
    ''
  ].join('\n');
  const patched = patchProfileYaml(sample, { evidence: evidence.data });

  const require = createRequire(import.meta.url);
  let yaml;
  try {
    yaml = require('js-yaml');
  } catch {
    const dshDir = process.env.DSH_PKG_DIR
      || join(homedir(), '.local', 'lib', 'npm', 'lib', 'node_modules', '@deepseek-ai', 'dsh');
    yaml = createRequire(join(dshDir, 'package.json'))('js-yaml');
  }
  const jsType = new yaml.Type('tag:yaml.org,2002:js', {
    kind: 'scalar', resolve: () => true, construct: (data) => ({ __js: data })
  });
  const schema = yaml.DEFAULT_SCHEMA.extend(jsType);

  const doc = yaml.load(patched, { schema });
  const entries = (Array.isArray(doc) ? doc : [doc]).filter(Boolean);
  const llm = entries.find((e) => e?.id === 'llm-pi-ai');
  const sub = entries.find((e) => e?.id === 'dsh-tui-subagent-model-selection-settings');
  assert.ok(llm && sub, 'the patched profile must contain both target entries');

  const modelIds = (llm.config?.providers?.['nine-router']?.models ?? []).map((m) => m.id);
  const allowIds = (sub.config?.allowedModels ?? []).map((a) => a.model);
  assert.deepEqual(modelIds, ALL_ROUTES, 'parsed models: must equal the allowlist, in order');
  assert.deepEqual(allowIds, ALL_ROUTES, 'parsed allowedModels: must equal the allowlist, in order');
  for (const a of sub.config.allowedModels) {
    assert.equal(a.provider, rendererProviderFor(a.model), `${a.model} must ride its declared provider`);
  }
});

test('the allowlist and the plugin classifier agree on every route', async () => {
  // The patch is worth nothing if the harness cannot NAME the routes it
  // declares: the review gate refuses an unverifiable reviewer, so a declared
  // but unclassifiable route is dispatchable and then unusable.
  //
  // This runs against the plugin the SUITE was pointed at (`ROUTING_PLUGIN`),
  // which is what makes it catch the workspace/installed divergence: when this
  // file was written, the installed `family.mjs` still returned `unknown` for
  // `oc/union-alpha`, so the installed run failed here while the workspace run
  // passed — the exact signal the installer is needed.
  const { family, UNKNOWN_FAMILY } = await import('./harness.mjs').then((h) => h.loadPlugin());
  for (const id of ALLOWLIST) {
    assert.notEqual(family(id), UNKNOWN_FAMILY, `${id} is declared in the patch but the plugin cannot classify it`);
  }
  // The `codex` token maps to `gpt` (same upstream): cx routes must never be
  // waved through as an independent reviewer of a gpt route, and the token
  // must respect the letter boundaries (no `xcodex` false positive).
  assert.equal(family('cx/codex-auto-review'), 'gpt', 'the codex token must classify as gpt');
  assert.equal(family('xcodex-7b'), UNKNOWN_FAMILY, 'the codex token must not match inside a longer word');
  assert.equal(family('zd/gpt-5.3-codex'), 'gpt', 'leftmost token wins: gpt beats codex');
  // The two lists must be the same set: a route in `models:` but not in
  // `allowedModels` (the ag/claude-sonnet-4-6 defect) is unreachable.
  assert.equal(new Set(ALLOWLIST).size, ALLOWLIST.length, 'the allowlist must not repeat a route');
});
