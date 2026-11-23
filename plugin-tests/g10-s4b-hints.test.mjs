/**
 * S4b — corrective hints (`evaluateToolContractHints`).
 *
 * ## Why these hints exist at all
 *
 * An error that arrives AFTER execution costs a whole model round trip and, in
 * the measured corpus, was repeated verbatim: `update_goal` payloads that
 * carried `objective` alongside `action: "blocked"`, `create_goal` called from a
 * child, and dispatches with a bare model id (`claude-sonnet-5-5`,
 * `gemini-3.8-flash`, `gemini-4-argon`, `zai-org/glm-5.3-flash` — four in seven
 * days per `research/agentic-deepdive/DREAMING-LATEST.md` §3). A refusal at
 * preflight that NAMES the repair is cheaper than a failed call.
 *
 * ## Why both the pure function and the chain are tested
 *
 * A hint that is exported but never called is exactly the defect class this
 * repo already paid for with `bridgeWorkerGuard`. So every rule is asserted
 * through `makeGuard(...).evaluate(...)` as well as directly.
 *
 * ## Why the allow cases matter more than the block cases
 *
 * Each rule has a happy path that must stay silent: a valid `edit` payload, a
 * root `create_goal`, a correctly prefixed route, an inherited model, and every
 * non-goal/non-dispatch tool. A guard that fires on the happy path is worse than
 * no guard.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGuard, makeAgent, makeChildAgent, dispatchExec, toolExec, loadPlugin, WORKSPACE_ROOT } from './harness.mjs';
import { join } from 'node:path';

const mod = await loadPlugin();

// The pure function is imported from the module under test directly, so a
// failure names the module rather than only the plugin shim.
let hints = null;
let hintsModule = {};
try {
  hintsModule = await import(new URL('../v3/plugin/dispatch-guard.mjs', import.meta.url));
  hints = hintsModule.evaluateToolContractHints;
} catch (error) {
  hintsModule = { loadError: error };
}

/** Fail with a legible message when the function does not exist yet. */
function requireHints() {
  if (typeof hints !== 'function') {
    assert.fail('evaluateToolContractHints must be exported from v3/plugin/dispatch-guard.mjs');
  }
}

function exec(name, args = {}) {
  return { name, arguments: args, agent: makeAgent({ sessionId: 'root-hints' }) };
}

async function guard(opts = {}) {
  return makeGuard({ profile: 'default', statePath: null, ...opts });
}

// ───────────────────────────────────────────────────────────── rule 1: update_goal

test('update_goal with objective on a non-edit action is refused with the repair', () => {
  requireHints();
  const decision = hints(
    exec('update_goal', {
      goal_id: 'g1', revision: 3, action: 'blocked', blocked_reason: 'waiting', objective: 'ship it'
    }),
    {}
  );
  assert.ok(decision, 'a payload that carries objective on action=blocked must be refused');
  assert.ok(
    String(decision).includes('omit "objective" and "max_goal_rounds"'),
    `expected the repair instruction, got: ${decision}`
  );
  assert.ok(String(decision).includes('action is "blocked"'),
    `expected the offending action to be named, got: ${decision}`);
  assert.ok(String(decision).includes(', blocked_reason }'),
    `expected the action-specific retry field, got: ${decision}`);
});

test('update_goal with max_goal_rounds on complete/pause/resume is refused', () => {
  requireHints();
  for (const action of ['complete', 'pause', 'resume']) {
    const decision = hints(
      exec('update_goal', { goal_id: 'g1', revision: 4, action, max_goal_rounds: 9 }),
      {}
    );
    assert.ok(decision, `action=${action} carrying max_goal_rounds must be refused`);
    assert.ok(String(decision).includes('omit "objective" and "max_goal_rounds"'),
      `action=${action}: expected the repair instruction, got: ${decision}`);
    assert.ok(String(decision).includes('<action-specific field>'),
      `action=${action}: expected the generic retry field placeholder, got: ${decision}`);
  }
});

test('a valid update_goal edit payload is allowed', () => {
  requireHints();
  const decision = hints(
    exec('update_goal', {
      goal_id: 'g1', revision: 5, action: 'edit', objective: 'ship the guard', max_goal_rounds: 4
    }),
    {}
  );
  assert.equal(decision, undefined, `action="edit" is exactly where those fields belong, got: ${decision}`);
});

test('a valid update_goal blocked payload without the edit-only fields is allowed', () => {
  requireHints();
  const decision = hints(
    exec('update_goal', { goal_id: 'g1', revision: 6, action: 'blocked', blocked_reason: 'no quota' }),
    {}
  );
  assert.equal(decision, undefined, `a clean blocked payload must pass, got: ${decision}`);
});

// ───────────────────────────────────────────────────────────── rule 2: create_goal

test('create_goal from a subagent is refused', () => {
  requireHints();
  const decision = hints(exec('create_goal', { objective: 'do my own thing' }), { origin: 'subagent' });
  assert.ok(decision, 'a subagent must not create a goal');
  assert.ok(
    String(decision).includes('create_goal is only permitted on the root human-facing agent'),
    `expected the root-only explanation, got: ${decision}`
  );
});

test('create_goal from the root human-facing agent is allowed', () => {
  requireHints();
  const decision = hints(exec('create_goal', { objective: 'close the routing leaks' }), { origin: 'user' });
  assert.equal(decision, undefined, `the root agent owns create_goal, got: ${decision}`);
});

// ───────────────────────────────────────────────────────────── rule 3: subagent route

test('a bare claude id is refused and the repair names BOTH fields', () => {
  requireHints();
  const decision = hints(
    { name: 'subagent', arguments: { model: 'claude-sonnet-5-5', prompt: 'x' }, agent: makeAgent() },
    {}
  );
  assert.ok(decision, 'a bare model id must be refused before the dispatch runs');
  // The repair now names the LIVE Claude route. It used to name
  // `ag/claude-sonnet-5-5`; the gateway serves zero `ag/*` routes now, so that
  // "helpful" suggestion sent the caller straight to a 404.
  assert.ok(
    String(decision).includes('did you mean { provider: "nine-router", model: "zd/claude-sonnet-5-5" }'),
    `expected the exact repair pair, got: ${decision}`
  );
  assert.ok(String(decision).includes('Supply BOTH provider: "nine-router"'),
    `expected both fields to be named, got: ${decision}`);
});

test('every measured bare id is repaired to its roster route', () => {
  requireHints();
  const cases = [
    ['luna', 'cx/gpt-5.6-luna'],
    ['claude-sonnet-5-5', 'zd/claude-sonnet-5-5'],
    ['zai-org/glm-5.3-flash', 'hive/zai-org/glm-5.3-flash'],
    ['deepseek-v4.1-flash', 'hive/deepseek-ai/deepseek-v4.1-flash-1017']
  ];
  for (const [bare, expected] of cases) {
    const decision = hints(
      { name: 'subagent', arguments: { model: bare, prompt: 'x' }, agent: makeAgent() },
      {}
    );
    assert.ok(decision, `${bare} must be refused`);
    assert.ok(
      String(decision).includes(`{ provider: "nine-router", model: "${expected}" }`),
      `${bare}: expected the repair "${expected}", got: ${decision}`
    );
    assert.ok(!String(decision).includes('unrecognised'),
      `${bare}: a known id must not read as a guess, got: ${decision}`);
  }
});

test('an unknown bare id is refused but marked as unrecognised', () => {
  requireHints();
  const decision = hints(
    { name: 'subagent', arguments: { model: 'mystery-model-x', prompt: 'x' }, agent: makeAgent() },
    {}
  );
  assert.ok(decision, 'an unknown bare id is still a malformed route');
  assert.ok(String(decision).includes('model: "ag/mystery-model-x"'),
    `expected a best-guess prefix, got: ${decision}`);
  assert.ok(String(decision).includes('unrecognised'),
    `expected the guess to be labelled, got: ${decision}`);
});

test('a correctly prefixed model is never refused', () => {
  requireHints();
  const models = [
    'ag/gemini-4-argon',
    'hive/deepseek-ai/deepseek-v4.1-flash-1017',
    'oc/glm-5.3-flash-free',
    'ocp/deepseek-v4.1-flash',
    'zd/claude-sonnet-5-5',
    'mmf/anything'
  ];
  for (const model of models) {
    // `provider` travels with `model` because the host requires the pair; a
    // prefixed id alone still fails at the API (measured 6/6, audit 2026-11-12).
    const decision = hints(
      { name: 'subagent', arguments: { provider: 'nine-router', model, prompt: 'x' }, agent: makeAgent() },
      {}
    );
    assert.equal(decision, undefined, `${model} carries a known prefix, got: ${decision}`);
  }
});

test('a subagent with no model field is allowed to inherit the parent', () => {
  requireHints();
  for (const name of ['subagent', 'subagent_fork']) {
    const decision = hints({ name, arguments: { prompt: 'x' }, agent: makeAgent() }, {});
    assert.equal(decision, undefined, `${name} without a model inherits; got: ${decision}`);
  }
});

test('ordinary tools are never affected by the hints', () => {
  requireHints();
  const decision = hints(exec('read', { file_path: '/tmp/x' }), { origin: 'subagent' });
  assert.equal(decision, undefined, 'read is not a goal or dispatch tool');
  assert.equal(hints(exec('bash', { command: 'ls' }), { origin: 'subagent' }), undefined,
    'bash is not a goal or dispatch tool');
  assert.equal(hints(exec('send_message', { message: 'hi' }), { origin: 'subagent' }), undefined,
    'send_message is not a goal or dispatch tool');
});

// ───────────────────────────────────────────────────────────── through the CHAIN

test('the chain refuses a bad update_goal payload before anything else', async () => {
  const g = await guard();
  const decision = g.evaluate(exec('update_goal', {
    goal_id: 'g1', revision: 3, action: 'complete', objective: 'ship'
  }));
  assert.ok(decision, 'the chain must call the hints guard');
  assert.ok(String(decision).includes('omit "objective" and "max_goal_rounds"'),
    `expected the hint, got: ${decision}`);
});

test('the chain refuses create_goal from a child session', async () => {
  const g = await guard();
  const decision = g.evaluate({
    name: 'create_goal',
    arguments: { objective: 'child goal' },
    agent: makeChildAgent({ sessionId: 'child-hints' })
  });
  assert.ok(decision, 'the chain must refuse create_goal from a subagent');
  assert.ok(String(decision).includes('create_goal is only permitted on the root human-facing agent'),
    `expected the root-only hint, got: ${decision}`);
});

test('the chain allows create_goal from the root agent', async () => {
  const g = await guard();
  const decision = g.evaluate(exec('create_goal', { objective: 'root goal' }));
  assert.equal(decision, undefined, `the root agent may create a goal, got: ${decision}`);
});

test('the chain refuses a bare subagent model and allows a prefixed one', async () => {
  const blocked = await guard();
  const refusal = blocked.evaluate(dispatchExec({
    agent: makeAgent({ sessionId: 'root-hints-a' }),
    model: 'claude-sonnet-5-5',
    description: 'Implement the parser',
    prompt: 'Implement the parser.'
  }));
  assert.ok(refusal, 'a bare route must be refused by the chain');
  assert.ok(
    String(refusal).includes('did you mean { provider: "nine-router", model: "zd/claude-sonnet-5-5" }'),
    `expected the repair pair, got: ${refusal}`
  );

  const allowed = await guard();
  const decision = allowed.evaluate(dispatchExec({
    agent: makeAgent({ sessionId: 'root-hints-b' }),
    model: 'ag/gemini-4-argon',
    description: 'Implement the parser',
    prompt: 'Implement the parser.'
  }));
  assert.equal(decision, undefined, `a prefixed route must still dispatch, got: ${decision}`);

  const inherited = await guard();
  const noModel = inherited.evaluate(dispatchExec({
    agent: makeAgent({ sessionId: 'root-hints-c' }),
    description: 'Implement the parser',
    prompt: 'Implement the parser.'
  }));
  assert.equal(noModel, undefined, `an inherited route must still dispatch, got: ${noModel}`);
});

test('the hints do not disturb ordinary tool calls through the chain', async () => {
  const g = await guard();
  const decision = g.evaluate(toolExec({
    agent: makeAgent({ sessionId: 'root-hints-d' }),
    name: 'read',
    args: { file_path: join(WORKSPACE_ROOT, 'AGENTS.md') }
  }));
  assert.equal(decision, undefined, `read must stay free, got: ${decision}`);
});

// ───────────────────────────────────────────────────────────── Hydrogen S4b

test('unsuffixed "ag/gemini-4-hydrogen" is refused at preflight with explicit tier suffix repair ("ag/gemini-4-hydrogen-high")', async () => {
  requireHints();
  for (const toolName of ['subagent', 'subagent_fork']) {
    const decision = hints(
      { name: toolName, arguments: { provider: 'nine-router', model: 'ag/gemini-4-hydrogen', prompt: 'x' }, agent: makeAgent() },
      {}
    );
    assert.ok(decision, `${toolName}: unsuffixed ag/gemini-4-hydrogen must be refused`);
    assert.ok(
      String(decision).includes('404'),
      `${toolName}: expected 404 explanation, got: ${decision}`
    );
    assert.ok(
      String(decision).includes('ag/gemini-4-hydrogen-high'),
      `${toolName}: expected explicit tier suffix repair "ag/gemini-4-hydrogen-high", got: ${decision}`
    );
  }

  const g = await guard();
  const chainRefusal = g.evaluate(dispatchExec({
    agent: makeAgent({ sessionId: 'root-hydrogen-unsuffixed' }),
    provider: 'nine-router',
    model: 'ag/gemini-4-hydrogen',
    description: 'Implement the parser',
    prompt: 'Implement the parser.'
  }));
  assert.ok(chainRefusal, 'the chain must refuse unsuffixed ag/gemini-4-hydrogen');
  assert.ok(
    String(chainRefusal).includes('ag/gemini-4-hydrogen-high'),
    `expected repair suggestion in chain refusal, got: ${chainRefusal}`
  );
});

test('bare "gemini-4-hydrogen" and its tier variants are repaired to valid allowlisted routes (never to bare "ag/gemini-4-hydrogen")', () => {
  requireHints();
  const cases = [
    ['gemini-4-hydrogen', 'ag/gemini-4-hydrogen-high'],
    ['gemini-4-hydrogen-high', 'ag/gemini-4-hydrogen-high'],
    ['gemini-4-hydrogen-xhigh', 'ag/gemini-4-hydrogen-xhigh'],
    ['gemini-4-hydrogen-medium', 'ag/gemini-4-hydrogen-medium'],
    ['gemini-4-hydrogen-low', 'ag/gemini-4-hydrogen-low'],
    ['gemini-4-argon-high', 'ag/gemini-4-argon-high'],
    ['claude-sonnet-5-5-high', 'ag/claude-sonnet-5-5-high'],
    ['claude-opus-5-5-high', 'ag/claude-opus-5-5-high']
  ];
  for (const [bare, expected] of cases) {
    const decision = hints(
      { name: 'subagent', arguments: { model: bare, prompt: 'x' }, agent: makeAgent() },
      {}
    );
    assert.ok(decision, `${bare} must be refused`);
    assert.ok(
      String(decision).includes(`{ provider: "nine-router", model: "${expected}" }`),
      `${bare}: expected repair "${expected}", got: ${decision}`
    );
    assert.ok(
      !String(decision).includes('model: "ag/gemini-4-hydrogen"'),
      `${bare}: must NEVER suggest bare "ag/gemini-4-hydrogen", got: ${decision}`
    );
    assert.ok(
      !String(decision).includes('unrecognised'),
      `${bare}: known id must not read as a guess, got: ${decision}`
    );
  }
});

test('suffixed "ag/gemini-4-hydrogen-{high,xhigh,medium,low}" with provider "nine-router" are allowed', async () => {
  requireHints();
  const variants = [
    'ag/gemini-4-hydrogen-high',
    'ag/gemini-4-hydrogen-xhigh',
    'ag/gemini-4-hydrogen-medium',
    'ag/gemini-4-hydrogen-low'
  ];
  for (const model of variants) {
    const decision = hints(
      { name: 'subagent', arguments: { provider: 'nine-router', model, prompt: 'x' }, agent: makeAgent() },
      {}
    );
    assert.equal(decision, undefined, `${model} with provider must be allowed, got: ${decision}`);

    const g = await guard();
    const chainDecision = g.evaluate(dispatchExec({
      agent: makeAgent({ sessionId: `root-hydrogen-${model}` }),
      provider: 'nine-router',
      model,
      description: 'Implement the parser',
      prompt: 'Implement the parser.'
    }));
    assert.equal(chainDecision, undefined, `chain must allow ${model}, got: ${chainDecision}`);
  }
});

test('non-canonical Hydrogen variants (whitespace, wrong case, wrong prefix, invalid suffix) are refused at preflight', () => {
  requireHints();
  const invalidVariants = [
    'ag/gemini-4-hydrogen ',
    'ag/Gemini-4-Hydrogen',
    'AG/gemini-4-hydrogen',
    'zd/gemini-4-hydrogen',
    'oc/gemini-4-hydrogen',
    'ag/gemini-4-hydrogen-',
    'ag/gemini-4-hydrogen-ultra'
  ];
  for (const model of invalidVariants) {
    const decision = hints(
      { name: 'subagent', arguments: { provider: 'nine-router', model, prompt: 'x' }, agent: makeAgent() },
      {}
    );
    assert.ok(decision, `${JSON.stringify(model)} must be refused at preflight`);
    assert.ok(
      String(decision).includes('ag/gemini-4-hydrogen-high'),
      `${JSON.stringify(model)}: expected repair pointing to "ag/gemini-4-hydrogen-high", got: ${decision}`
    );
  }
});
