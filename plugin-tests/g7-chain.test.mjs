/**
 * The guard CHAIN, not the guard functions.
 *
 * ## Why this file exists
 *
 * The suite had 92 green tests while `bridgeWorkerGuard` and
 * `effortContractGuard` were absent from the controller's chain: both were
 * implemented, exported and unit-testable, and nothing ever called them. A unit
 * test cannot catch that class of defect because it calls the function directly.
 *
 * Every test here therefore drives `delegationController` — the object the host
 * actually uses — and asserts on the decision it returns.
 *
 * This is also the file a mutation check should target: remove a guard from the
 * chain in `controller.mjs` and one of these must go red.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGuard, makeAgent, dispatchExec, toolExec, loadPlugin } from './harness.mjs';

const mod = await loadPlugin();

const PARENT = 'hive/deepseek-ai/deepseek-v4.1-flash-1017';

async function guard(opts = {}) {
  return makeGuard({ profile: 'default', statePath: null, ...opts });
}

function parent(sessionId = 'root-chain') {
  return makeAgent({ sessionId, model: PARENT });
}

// ---------------------------------------------------------------- bridge guard

test('a bridge route cannot run in the foreground', async () => {
  const g = await guard();
  const decision = g.evaluate(dispatchExec({
    agent: parent(),
    model: 'ocp/deepseek-v4.1-flash',
    description: 'Implement the parser',
    prompt: '@workspace:demo\n\nImplement the parser.',
    background: false
  }));
  assert.ok(decision, 'a foreground bridge dispatch must be refused at preflight');
  assert.match(String(decision), /foreground/i,
    `expected a foreground explanation, got: ${decision}`);
});

test('a bridge route cannot take danger-full-access', async () => {
  const g = await guard();
  const decision = g.evaluate(dispatchExec({
    agent: parent(),
    model: 'ocp/deepseek-v4.1-flash',
    description: 'Implement the parser',
    prompt: '@workspace:demo\n\nImplement.',
    extra: { permissions: 'danger-full-access' }
  }));
  assert.ok(decision, 'danger-full-access on a bridge route must be refused');
  assert.match(String(decision), /full access|bwrap|permissions/i,
    `expected an isolation explanation, got: ${decision}`);
});

test('a DIRECT route is not affected by the bridge guard', async () => {
  const g = await guard();
  const decision = g.evaluate(dispatchExec({
    agent: parent(),
    model: 'ag/gemini-4-argon',
    description: 'Implement the parser',
    prompt: 'Implement the parser.',
    background: false
  }));
  assert.equal(decision, undefined,
    'the bridge guard must not refuse a direct route running in the foreground');
});

// ---------------------------------------------------------------- effort guard

test('reasoning_effort on a route that does not advertise it is refused', async () => {
  const g = await guard();
  const decision = g.evaluate(dispatchExec({
    agent: parent(),
    model: 'ag/gemini-3.8-flash',
    description: 'Implement the parser',
    prompt: 'Implement it.',
    extra: { reasoning_effort: 'high' }
  }));
  assert.ok(decision, 'effort on an incapable route must be refused at preflight');
  assert.match(String(decision), /effort/i, `got: ${decision}`);
});

test('reasoning_effort null or empty is refused even on a capable route', async () => {
  for (const value of [null, '']) {
    const g = await guard();
    const decision = g.evaluate(dispatchExec({
      agent: parent(`root-effort-${String(value)}`),
      model: PARENT,
      description: 'Implement the parser',
      prompt: 'Implement it.',
      extra: { reasoning_effort: value }
    }));
    assert.ok(decision, `reasoning_effort=${JSON.stringify(value)} must be refused`);
    assert.match(String(decision), /omit/i, `got: ${decision}`);
  }
});

test('an unadvertised effort LEVEL is refused', async () => {
  const g = await guard();
  const decision = g.evaluate(dispatchExec({
    agent: parent(),
    model: PARENT,
    description: 'Implement the parser',
    prompt: 'Implement it.',
    extra: { reasoning_effort: 'maximum' }
  }));
  assert.ok(decision, 'an unadvertised level must be refused');
  assert.match(String(decision), /not an advertised level/i, `got: ${decision}`);
});

test('an OMITTED effort on the capable route is allowed', async () => {
  const g = await guard();
  const decision = g.evaluate(dispatchExec({
    agent: parent(),
    model: PARENT,
    description: 'Implement the parser',
    prompt: 'Implement it.'
  }));
  assert.equal(decision, undefined, 'omitting the field is the correct happy path');
});

test('a valid effort on the capable route is allowed', async () => {
  const g = await guard();
  const decision = g.evaluate(dispatchExec({
    agent: parent(),
    model: PARENT,
    description: 'Implement the parser',
    prompt: 'Implement it.',
    extra: { reasoning_effort: 'low' }
  }));
  assert.equal(decision, undefined, 'low is an advertised level');
});

test('the inherited parent model is respected, not resolved to an empty string', async () => {
  // The old code resolved an omitted model to '' and blocked the one route that
  // accepts effort — a false positive on the happy path.
  const g = await guard();
  const decision = g.evaluate(dispatchExec({
    agent: parent(),
    description: 'Implement the parser',
    prompt: 'Implement it.',
    extra: { reasoning_effort: 'low' }
  }));
  assert.equal(decision, undefined,
    'an omitted model inherits the parent, which is effort-capable here');
});

// ----------------------------------------------- guards still ordered correctly

test('the shape guard fires before the effort guard', async () => {
  // A packet that is malformed AND carries bad effort should be refused for the
  // cheaper reason: the workspace directive, not the effort contract.
  const g = await guard();
  const decision = g.evaluate(dispatchExec({
    agent: parent(),
    model: 'ocp/deepseek-v4.1-flash',
    description: 'Implement the parser',
    prompt: 'No directive here.',
    extra: { reasoning_effort: 'high' }
  }));
  assert.ok(decision);
  assert.match(String(decision), /@workspace:/i,
    `the workspace directive is the cheaper refusal, got: ${decision}`);
});

test('a plain read is never affected by any dispatch guard', async () => {
  const g = await guard();
  const decision = g.evaluate(toolExec({ agent: parent(), name: 'read', args: { path: 'a.js' } }));
  assert.equal(decision, undefined, 'only dispatches are subject to these guards');
});

// -------------------------------------------------- classifier regressions (Fase 3)

test('the octopus packet is production, not review', async () => {
  // The measured false positive that motivated the fix: "author" was missing
  // from PRODUCE_STEMS, so this real packet was refused by the gate.
  const { classifyDispatch } = mod;
  const verdict = classifyDispatch({
    args: {
      description: 'Author octopus drum kit SVG',
      prompt: '@workspace:x\n\nYou are the IMPLEMENTER. Review the shapes as you go.'
    },
    writesSince: 5
  });
  assert.equal(verdict.review, false,
    'authoring is production; a stray "review" in the body must not invert it');
});

test('a genuine review is still a review (no new false negative)', async () => {
  const { classifyDispatch } = mod;
  for (const description of [
    'Check authorization middleware',
    'Check docker compose config',
    'Check the composed layout',
    'Inspect test fixtures',
    'Examine address parser'
  ]) {
    const verdict = classifyDispatch({ args: { description, prompt: description }, writesSince: 3 });
    assert.equal(verdict.review, true,
      `"${description}" must still be recognised as a review (got: ${verdict.reason})`);
  }
});

test('a production packet containing a review noun is still a review', async () => {
  const { classifyDispatch } = mod;
  const verdict = classifyDispatch({
    args: { description: 'Implement the fix and review it', prompt: 'Review the result.' },
    writesSince: 1
  });
  assert.equal(verdict.review, true,
    'a packet that asks for review as well as production must fail closed to review');
});

test('authoring verbs are production', async () => {
  const { classifyDispatch } = mod;
  for (const description of ['Author the SVG', 'Authoring the docs', 'Draft the changelog', 'Render the diagram']) {
    const verdict = classifyDispatch({ args: { description, prompt: description }, writesSince: 2 });
    assert.equal(verdict.review, false, `"${description}" must be production`);
  }
});

test('warn mode does NOT skip the guards that follow the gate', async () => {
  // `return enforceOrRecord(...)` returned undefined in warn mode and exited the
  // entire guard: a warned-about review skipped the contract guard, the cap and
  // the slot reservation, so the dispatch ran with no slot accounting at all.
  const g = await makeGuard({ profile: 'default', statePath: null, enforce: 'warn' });
  const agent = makeAgent({ sessionId: 'root-warn', model: PARENT });

  // A same-family review is warned about, and must CONTINUE to the contract
  // guard — which refuses a bridge route in the foreground.
  const decision = g.evaluate(dispatchExec({
    agent,
    model: 'ocp/deepseek-v4.1-flash',
    description: 'Review the patch',
    prompt: '@workspace:x\n\nReview the patch.',
    background: false
  }));
  assert.ok(decision,
    'warn mode must not skip the contract guard that follows the review gate');
  assert.match(String(decision), /foreground/i, `got: ${decision}`);
});

test('warn mode still reserves a slot for an allowed dispatch', async () => {
  const g = await makeGuard({ profile: 'default', statePath: null, enforce: 'warn' });
  const agent = makeAgent({ sessionId: 'root-warn2', model: PARENT });
  // A same-family review: warned, allowed, and it MUST consume a slot.
  const decision = g.evaluate(dispatchExec({
    agent, model: PARENT, description: 'Review the patch', prompt: 'Review it.'
  }));
  assert.equal(decision, undefined, 'warn mode allows the dispatch');
  assert.equal(g.controller.liveChildren('root-warn2'), 1,
    'an allowed dispatch in warn mode must still hold a slot');
});

test('plural authoring verbs are still production', async () => {
  // The STRICT_STEMS inflection pattern omitted `s`, so "Drafts the report"
  // failed to match `draft` and fell through to the noun rule, turning a genuine
  // review into production — a false negative on the gate.
  const { classifyDispatch } = mod;
  for (const description of [
    'Drafts the report',
    'Authors the documentation',
    'Renders the diagram',
    'Draft the changelog',
    'Author the SVG',
    'Render the diagram'
  ]) {
    const verdict = classifyDispatch({ args: { description, prompt: description }, writesSince: 2 });
    assert.equal(verdict.review, false,
      `"${description}" must be production (got: ${verdict.reason})`);
  }
});
