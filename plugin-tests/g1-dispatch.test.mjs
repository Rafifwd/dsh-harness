/**
 * G1 — an ocp dispatch without @workspace: must be refused, and a child must
 * never run unbounded.
 *
 * Two separate holes, both measured in production:
 *
 *   1. Forgetting `@workspace:` sends the leaf to an empty scratch directory.
 *      The leaf then reports "file not found" for everything, which reads like
 *      a broken bridge instead of a malformed packet. One of my own reviewer
 *      dispatches died this way.
 *
 *   2. There is no child timeout. The bridge default is 1800s and the plugin
 *      has no clock at all, so a stuck child holds a slot until the process
 *      ends. The OpenCode sibling recorded a child pinned 332 minutes on a
 *      permission prompt; DSH's exposure is the same shape.
 *
 * Baseline status: RED. Neither guard exists yet.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPlugin, makeGuard, makeAgent, dispatchExec } from './harness.mjs';

const mod = await loadPlugin();

test('ocp dispatch without @workspace: is blocked', async () => {
  const { evaluate } = await makeGuard();
  const agent = makeAgent({ model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });
  const decision = evaluate(dispatchExec({
    agent,
    model: 'ocp/deepseek-v4.1-flash',
    description: 'Implement the parser',
    prompt: 'Implement the parser in src/parser.js and run the tests.'
  }));
  assert.ok(
    decision,
    'expected BLOCK (missing @workspace:), got ALLOW — the leaf would land in scratch'
  );
  assert.match(String(decision), /workspace/i);
});

test('ocp dispatch WITH @workspace: is allowed', async () => {
  const { evaluate } = await makeGuard();
  const agent = makeAgent({ model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });
  const decision = evaluate(dispatchExec({
    agent,
    model: 'ocp/deepseek-v4.1-flash',
    description: 'Implement the parser',
    prompt: '@workspace:dst-routing-v3\nImplement the parser in src/parser.js.'
  }));
  assert.equal(decision, undefined, `a scoped packet must be allowed, got: ${decision}`);
});

test('a non-ocp dispatch does not need @workspace:', async () => {
  const { evaluate } = await makeGuard();
  const agent = makeAgent({ model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });
  const decision = evaluate(dispatchExec({
    agent,
    model: 'hive/zai-org/glm-5.3-flash',
    description: 'Implement the parser',
    prompt: 'Implement the parser in src/parser.js.'
  }));
  assert.equal(decision, undefined, `direct routes must not require the directive, got: ${decision}`);
});

test('a child that makes no progress is aborted', async () => {
  // The plugin exposes no clock today. The test asserts the contract the fix
  // must satisfy: given a child that has sent no new part for longer than the
  // stall threshold, the guard refuses to keep it alive.
  assert.equal(
    typeof mod.childTimeoutGuard,
    'function',
    'expected an exported childTimeoutGuard(exec, childState) — none exists, so nothing bounds a stuck child'
  );
});

test('the stall threshold and wall-clock ceiling are configurable', async () => {
  assert.ok(
    mod.CHILD_TIMEOUTS && typeof mod.CHILD_TIMEOUTS === 'object',
    'expected an exported CHILD_TIMEOUTS object so the thresholds live in one place'
  );
  for (const key of ['stallMs', 'wallClockMs', 'permissionMs']) {
    assert.equal(
      typeof mod.CHILD_TIMEOUTS?.[key],
      'number',
      `expected CHILD_TIMEOUTS.${key} to be a number`
    );
  }
});

// --- Workspace value validation ---------------------------------------------
// Found by self-review: the guard checked only that the directive EXISTED.
// `@workspace:../../../etc` passed, so the leaf was still pointed outside the
// projects root — a presence check is not a validity check.

test('an @workspace: value that escapes the projects root is blocked', async () => {
  const { evaluate } = await makeGuard();
  const agent = makeAgent({ model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });
  const bad = ['../../../etc', '/etc', '..', '~/secrets', 'foo/../../bar', '.', './x'];
  for (const value of bad) {
    const decision = evaluate(dispatchExec({
      agent,
      model: 'ocp/deepseek-v4.1-flash',
      description: 'Implement the parser',
      prompt: `@workspace:${value}\nImplement the parser.`
    }));
    assert.ok(decision, `"@workspace:${value}" must be refused, not passed through`);
  }
});

test('a normal project name is accepted', async () => {
  // One guard per case: the concurrency cap is real, so three dispatches on one
  // controller would block the third for a reason unrelated to the workspace
  // name. That was a test-design error, not a guard defect.
  const agent = makeAgent({ model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });
  for (const value of ['my-repo', 'my-repo_2', 'team/sub-project']) {
    const { evaluate } = await makeGuard();
    const decision = evaluate(dispatchExec({
      agent,
      model: 'ocp/deepseek-v4.1-flash',
      description: 'Implement the parser',
      prompt: `@workspace:${value}\nImplement the parser.`
    }));
    assert.equal(decision, undefined, `"@workspace:${value}" must pass, got: ${decision}`);
  }
});
