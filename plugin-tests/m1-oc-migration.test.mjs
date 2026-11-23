/**
 * M1 — the free tier must ride `oc/*`, and `ocp/*` must stay guarded.
 *
 * ## Why this file exists
 *
 * The migration from `ocp/*` to `oc/*` is a data change (four constants, some
 * prose), and a data change is exactly the kind that silently reverts: nothing
 * crashes, the roster still prints, and the only symptom is 12k extra prompt
 * tokens per call plus tool calls that DSH permissions cannot see.
 *
 * So the assertions are on BEHAVIOUR that differs between the two paths, not on
 * "the string mentions oc/":
 *
 *   1. the roster's free-tier roles resolve to `oc/`
 *   2. no profile role resolves to `ocp/`
 *   3. `oc/*` is NOT asked for `@workspace:` (it runs tools through DSH)
 *   4. `ocp/*` IS still asked for `@workspace:` (the bridge is still live)
 *   5. the reviewer constant and the Hive GLM are the same family, so the
 *      cross-family gate still means what it meant before the migration
 *
 * Point 4 is the one that would be tempting to "clean up" while migrating. It
 * must NOT be cleaned up: `ocp/*` remains reachable through the raw gateway, and
 * removing the directive requirement would reopen the hole G1 closed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPlugin, makeGuard, makeAgent, dispatchExec } from './harness.mjs';

const mod = await loadPlugin();

test('M1: every free-tier roster constant resolves to an oc/ route', () => {
  const constants = {
    OCP_WORKER: mod.OCP_WORKER,
    OCP_READER: mod.OCP_READER,
    OCP_REVIEWER: mod.OCP_REVIEWER,
    OCP_VISION: mod.OCP_VISION
  };
  for (const [name, value] of Object.entries(constants)) {
    assert.ok(
      String(value).startsWith('oc/'),
      `${name} must ride the gateway free tier (oc/...), got "${value}"`
    );
    assert.ok(
      !String(value).startsWith('ocp/'),
      `${name} must not point at the local bridge, got "${value}"`
    );
  }
});

test('M1: no roster role dispatches to the local bridge', () => {
  const offenders = Object.entries(mod.ROSTER)
    .filter(([, target]) => String(target.model).startsWith('ocp/'))
    .map(([role, target]) => `${role}=${target.model}`);
  assert.deepEqual(
    offenders, [],
    `roster roles must not route through the ocp bridge; found: ${offenders.join(', ')}`
  );
});

test('M1: the migrated worker still exists on the gateway free tier', () => {
  // Guards against a rename that points at a model 9Router never served: the
  // roster would look migrated and every dispatch would 404.
  assert.equal(mod.ROSTER.last_resort.model, mod.OCP_WORKER);
  assert.match(mod.OCP_WORKER, /^oc\/deepseek/);
});

test('M1: oc/ does not need @workspace:, ocp/ still does', async () => {
  const { evaluate } = await makeGuard();
  const agent = makeAgent({ model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });

  // oc/* runs its tools through DSH, so the guard must stay out of the way.
  const freeTier = evaluate(dispatchExec({
    agent,
    model: mod.OCP_WORKER,
    description: 'Implement the parser',
    prompt: 'Implement the parser in src/parser.js and run the tests.'
  }));
  assert.equal(
    freeTier, undefined,
    `an oc/ dispatch must not require @workspace: (DSH runs those tools), got: ${freeTier}`
  );

  // ocp/* runs OpenCode's own tools inside bwrap. The directive is the only
  // scope the guard has, so it must still be required.
  const bridge = evaluate(dispatchExec({
    agent,
    model: 'ocp/deepseek-v4.1-flash',
    description: 'Implement the parser',
    prompt: 'Implement the parser in src/parser.js and run the tests.'
  }));
  assert.ok(
    bridge,
    'an ocp/ dispatch without @workspace: must still be blocked — the bridge is still live'
  );
  assert.match(String(bridge), /workspace/i);
});

test('M1: the migrated reviewer is still the same family as its Hive backup', () => {
  // This is the whole point of routing review through the free tier: the gate
  // does not change identity when it falls back to Hive.
  assert.equal(
    mod.sameFamily(mod.OCP_REVIEWER, mod.HIVE_REVIEWER), true,
    `${mod.OCP_REVIEWER} and ${mod.HIVE_REVIEWER} must stay one family`
  );
  // ...and it must still be independent of the worker, or the gate is a rubber stamp.
  assert.equal(
    mod.sameFamily(mod.OCP_WORKER, mod.OCP_REVIEWER), false,
    'worker and reviewer must not share a family'
  );
});

test('M1: the injected prompt describes both paths without confusing them', () => {
  const prompt = String(mod.EXECUTION_POLICY) + '\n' + String(mod.DISCOVERY_POLICY);
  assert.match(prompt, /oc\//, 'the prompt must mention the oc/ free tier');
  assert.match(prompt, /ocp\//, 'the prompt must still scope the ocp/ bridge');
  // The failure mode this catches: a blind search-and-replace turning the
  // bridge rule into "every oc/ dispatch needs @workspace:", which would send
  // every free-tier packet a directive it does not need and cannot use.
  assert.ok(
    !/Every oc\/ dispatch needs/.test(prompt),
    'the @workspace: rule belongs to ocp/, not oc/'
  );
});
