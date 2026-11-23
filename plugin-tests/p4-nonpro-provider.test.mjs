/**
 * P4 — the second gateway provider (non-Pro, 127.0.0.1:20129).
 *
 * ## The defect this pins
 *
 * Claude Sonnet 4.6 and Opus 4.6 Thinking are alive, but only on the NON-PRO
 * 9Router instance on port 20129. DSH declares exactly one provider
 * (`nine-router` -> `http://127.0.0.1:20128/v1`), so every dispatch to
 * `ag/claude-sonnet-4-6` is answered by the Pro instance with a stub:
 *
 *     "Claude Sonnet 4.6 is no longer available. Please switch to Claude Sonnet 5.5."
 *
 * Measured, HTTP 200 with `finish_reason: stop`, so it looks like a successful
 * completion. Reproduced with `nine-api chat ag/claude-sonnet-4-6 "Reply exactly: OK"`.
 *
 * ## What "fixed" means, stated as behaviour
 *
 *   - the rendered patch declares a second provider `nine-router-nonpro`
 *     pointing at 20129;
 *   - the 4.6 routes are dispatched through THAT provider;
 *   - every other allowlisted route keeps `nine-router`, byte for byte, so this
 *     change cannot silently re-route the 24 routes that were working.
 *
 * No prefix is added to the model id. `dsh-llm-pi-ai` sends `models[].id`
 * verbatim as the wire `model` (`streamWithSnapshot` -> `model: options.model`)
 * and the host model schema has no alias field, so an `ag4/` prefix is rejected
 * by the gateway: `No active credentials for provider: ag4` (measured on 20129;
 * 9Router serves only ag, hive, mmf, oc, ocp, zd). Disambiguation comes from the
 * provider half of the route instead: a DSH route is `(provider, model)`, and
 * `modelRouteKey` is `${provider}\0${model}`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ALLOWLIST,
  NONPRO_ALLOWLIST,
  NONPRO_MODEL_ROUTES,
  NONPRO_MODEL_SIZES,
  NONPRO_PROVIDER,
  NONPRO_UPSTREAM,
  patchProfileYaml,
  PROVIDER_ROUTES,
  buildModelEntries,
  renderAllowedModels,
  renderNonProProvider,
  rendererProviderFor
} from '../v4/lib/cordis-patch.mjs';

// ── the provider map is data, and it is exhaustive ─────────────────────────

test('every non-Pro route is allowlisted under a gateway-known id', () => {
  assert.ok(Array.isArray(NONPRO_ALLOWLIST), 'NONPRO_ALLOWLIST must be an array');
  // The list is EMPTY as of 2026-11-18 (both `ag/*` routes died with the
  // Antigravity credentials), so this test no longer asserts non-emptiness.
  // What it still guarantees is the invariant that mattered: no route may ride
  // both instances, and every declared route uses a gateway-known prefix.
  for (const id of NONPRO_ALLOWLIST) {
    assert.ok(
      /^(ag|hive|mmf|oc|ocp|zd)\//.test(id),
      `${id} must use a prefix the gateway serves (ag, hive, mmf, oc, ocp, zd); anything else is rejected upstream`
    );
  }
  // The union must be deduplicated: one route may not be served by both
  // instances, or the second declaration silently wins.
  const union = [...ALLOWLIST, ...NONPRO_ALLOWLIST];
  assert.equal(new Set(union).size, union.length, 'a route must not appear in both provider lists');
});

test('the non-Pro route list is empty, and that emptiness is deliberate', () => {
  // Both routes that used to live here rode `ag/*`, which the gateway now
  // reports ZERO of (`nine-api models`). Keeping them would declare a provider
  // that cannot answer, so the list is empty until a model is measured alive
  // on :20129. Guarding the emptiness keeps a future edit from silently
  // re-adding a dead route.
  assert.deepEqual(
    NONPRO_MODEL_ROUTES,
    [],
    'the non-Pro routes must stay empty until a model is verified live on 20129'
  );
  assert.equal(
    Object.keys(NONPRO_MODEL_SIZES).length,
    NONPRO_MODEL_ROUTES.length,
    'sizes and routes must stay in step, or the renderer dereferences a missing entry'
  );
});

test('rendererProviderFor defaults to nine-router', () => {
  // The default must not move: every Pro route rendering correctly before this
  // change must keep rendering to the Pro provider.
  assert.equal(rendererProviderFor('zd/claude-sonnet-5-5'), 'nine-router');
  assert.equal(rendererProviderFor('hive/zai-org/glm-5.3-flash'), 'nine-router');
  assert.equal(rendererProviderFor('zd/claude-sonnet-5-5'), 'nine-router');
  assert.equal(rendererProviderFor('a-route-nobody-declared'), 'nine-router');
});

test('PROVIDER_ROUTES names the instance each route rides', () => {
  assert.equal(typeof PROVIDER_ROUTES, 'object');
  for (const id of NONPRO_MODEL_ROUTES) {
    assert.equal(PROVIDER_ROUTES[id], NONPRO_PROVIDER, `${id} must be mapped to ${NONPRO_PROVIDER}`);
  }
});

// ── the rendered output ───────────────────────────────────────────────────

test('renderAllowedModels honours the provider map', () => {
  const yaml = renderAllowedModels([...ALLOWLIST, ...NONPRO_ALLOWLIST]);
  // Flow ids carrying YAML-unsafe characters are single-quoted by the renderer
  // (`cx/gpt-6-luna[1m]`); the negative assertion must still pin the PLAIN
  // shape so a quoted entry can never masquerade as a Pro dispatch.
  const flowEntry = (provider, id) => {
    if (yaml.includes(`- { provider: ${provider}, model: ${id} }`)) return true;
    return yaml.includes(`- { provider: ${provider}, model: '${id}' }`);
  };
  for (const id of NONPRO_ALLOWLIST) {
    assert.ok(
      flowEntry(NONPRO_PROVIDER, id),
      `${id} must be dispatched through ${NONPRO_PROVIDER}; got:\n${yaml}`
    );
    assert.ok(
      !yaml.includes(`- { provider: nine-router, model: ${id} }`) && !yaml.includes(`- { provider: nine-router, model: '${id}' }`),
      `${id} must NOT be dispatched through the Pro provider`
    );
  }
  // Pro routes are untouched.
  for (const id of ALLOWLIST) {
    assert.ok(
      flowEntry('nine-router', id),
      `${id} must keep the nine-router provider`
    );
  }
});

test('the second provider block points at 20129 and only at 20129', () => {
  const block = renderNonProProvider({ indent: 6 });

  // With an empty route list the renderer must emit NOTHING. Emitting a
  // provider entry with a childless `models:` key would write YAML null and
  // leave a provider that resolves to no model — a config error wearing the
  // shape of a provider.
  if (!NONPRO_ALLOWLIST.length) {
    assert.equal(block, '', 'an empty non-Pro route list must render no provider block at all');
    return;
  }

  assert.match(block, /^ {6}nine-router-nonpro:$/m, 'the block must declare the provider id as a key');
  assert.match(
    block,
    /baseURL: http:\/\/127\.0\.0\.1:20129\/v1/,
    'the block must point at the non-Pro instance'
  );
  assert.ok(
    !block.includes('20128'),
    'the non-Pro block must not mention the Pro port, or the two instances blur together'
  );
  // The credential reference is a NAME the host resolves, never a value. A
  // literal key in a config file is the leak class `validatePatch` refuses.
  assert.match(block, /apiKeyEnv: NINEROUTER_NONPRO_API_KEY/,
    'the block must reference the non-Pro credential by name');
  // Schema must mirror the live `nine-router` entry, not an invented one:
  // keys the host does not know are silently ignored, which would leave the
  // routes declared but unresolvable.
  assert.match(block, /api: openai-completions/, 'the api dialect must match the live provider entry');
  assert.ok(!block.includes('apiKey:'), 'this schema uses apiKeyEnv, not apiKey');
  assert.ok(!block.includes('upstreamModelId'), 'the host model schema has no upstreamModelId field');
});

test('the model id DSH sends upstream is one the gateway actually serves', () => {
  // The defect this pins, found after the first version of this change shipped:
  // `dsh-llm-pi-ai` sends `model: options.model` verbatim on the wire
  // (`prepareCall` -> `modelInfo` returns `id: model`), and the model schema has
  // no alias/`upstreamModelId` field at all. So an `ag4/` prefix reaches 9Router
  // literally, and 9Router answers:
  //
  //     {"message":"No active credentials for provider: ag4",
  //      "code":"model_not_found"}
  //
  // because it only knows the prefixes ag, hive, mmf, oc, ocp, zd. Measured on
  // 20129 with the non-Pro key: `ag4/claude-sonnet-4-6` fails that way while
  // `ag/claude-sonnet-4-6` answers "OK".
  //
  // So the rendered `models:` id must be the GATEWAY's name, not the DSH label.
  for (const id of NONPRO_ALLOWLIST) {
    const upstream = NONPRO_UPSTREAM[id];
    assert.equal(typeof upstream, 'string', `${id} must declare the gateway model name it maps to`);
    assert.ok(
      /^(ag|hive|mmf|oc|ocp|zd)\//.test(upstream),
      `${id} sends "${upstream}" upstream, but the gateway only serves the prefixes ag, hive, mmf, oc, ocp, zd`
    );
  }

  // The rendered provider must declare the upstream id under `models: - id:`.
  const block = renderNonProProvider({ indent: 6 });
  for (const id of NONPRO_ALLOWLIST) {
    const upstream = NONPRO_UPSTREAM[id];
    assert.ok(
      block.includes(`- id: ${upstream}`),
      `the provider block must declare the gateway id ${upstream}, got:\n${block}`
    );
    assert.ok(
      block.includes(`- id: ${upstream}`),
      `the provider block must declare the gateway id ${upstream}`
    );
  }

  // No key the host schema does not define. `upstreamModelId` was in an earlier
  // draft and the host silently ignored it, which is how the bad id would have
  // reached the wire unnoticed.
  assert.ok(!block.includes('upstreamModelId'), 'the host model schema has no upstreamModelId field');

  // And the allowedModels route keeps the DSH-side name, which is what a
  // dispatch packet names.
  const yaml = renderAllowedModels([...ALLOWLIST, ...NONPRO_ALLOWLIST]);
  for (const id of NONPRO_ALLOWLIST) {
    assert.ok(yaml.includes(`model: ${id} }`), `allowedModels must name the DSH route ${id}`);
  }
});

test('buildModelEntries renders every route exactly once across both lists', () => {
  const evidence = {
    data: [...ALLOWLIST, ...NONPRO_ALLOWLIST].map((id) => ({
      id,
      context_length: 200000,
      max_completion_tokens: 8192
    }))
  };
  const entries = buildModelEntries(evidence, { allowlist: [...ALLOWLIST, ...NONPRO_ALLOWLIST] });
  const ids = entries.map((entry) => entry.id);
  assert.deepEqual(ids, [...ALLOWLIST, ...NONPRO_ALLOWLIST]);
  assert.equal(new Set(ids).size, ids.length, 'no route may be rendered twice');
});

test('re-patching REPLACES a stale provider block instead of keeping it', () => {
  // Found by running the patch against the live profile a second time: the
  // insert was guarded by "the provider is already present", so an OLD block
  // survived verbatim while the rest of the file moved on. That is how a
  // rejected `ag4/` model id would have stayed on disk after the fix.
  const stale = [
    '    providers:',
    '      nine-router:',
    '        displayName: 9Router',
    '        apiKeyEnv: NINEROUTER_API_KEY',
    '        api: openai-completions',
    '        baseURL: http://127.0.0.1:20128/v1',
    '        models:',
    '          - id: ag/gemini-3.8-flash',
    '            name: x',
    '            contextWindow: 1000',
    '            maxTokens: 100',
    '        retryPolicy:',
    '          mode: normal',
    '      nine-router-nonpro:',
    '        displayName: 9Router (non-Pro instance)',
    '        apiKeyEnv: NINEROUTER_NONPRO_API_KEY',
    '        api: openai-completions',
    '        baseURL: http://127.0.0.1:20129/v1',
    '        models:',
    '          - id: ag4/claude-sonnet-4-6',
    '            name: stale',
    '            contextWindow: 1',
    '            maxTokens: 1',
    '- id: agent-default-model',
    '  config:',
    '    allowedModels:',
    '      - { provider: nine-router, model: ag/gemini-3.8-flash }',
    ''
  ].join('\n');

  // `patchProfileYaml` documents `evidence` as the rows array (`options.evidence`
  // must be an array; `{ data: [...] }` is accepted by `buildModelEntries` but
  // rejected by the guard above it). Pass the documented shape.
  const evidence = [...ALLOWLIST, ...NONPRO_ALLOWLIST]
    .map((id) => ({ id, context_length: 1000, max_completion_tokens: 100 }));

  const after = patchProfileYaml(stale, { evidence });
  assert.ok(!after.includes('ag4/'), `the stale ag4/ id must be replaced, got:\n${after}`);

  if (!NONPRO_ALLOWLIST.length) {
    // With no non-Pro routes the stale block is EXCISED and not replaced. The
    // important half of the original assertion still holds: the dead `ag4/` id
    // is gone, and the provider that could not answer is gone with it.
    assert.equal(
      after.match(/nine-router-nonpro:/g),
      null,
      'a provider with no live route must be removed entirely, not left half-written'
    );
    assert.equal(patchProfileYaml(after, { evidence }), after, 're-patching must be a no-op');
    return;
  }

  assert.equal(after.match(/nine-router-nonpro:/g).length, 1, 'the provider must appear exactly once');
  assert.match(after, /- id: ag\/claude-sonnet-4-6/, 'the block must be regenerated with the gateway id');
  // And it must stay idempotent, or the file drifts on every run.
  assert.equal(patchProfileYaml(after, { evidence }), after, 're-patching must be a no-op');
});
