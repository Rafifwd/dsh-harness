/**
 * Fase 4b — a FORK review is refused, because a fork is not fresh eyes.
 *
 * ## The defect this prevents
 *
 * `subagent_fork` is documented as "a child agent seeded with ALL COMPLETED
 * TURNS SO FAR". For a review that is the worst possible shape: the reviewer
 * inherits the author's entire transcript, including the reasoning that produced
 * the code it is asked to judge. It is the most anchored reviewer available and
 * the most expensive dispatch, because every inherited turn is paid for again.
 *
 * The strongest preregistered evidence in the corpus (Stephens, 183 replays)
 * found that what pays is a FRESH session — a reviewer that did not watch the
 * code being written. That is plain `subagent`, not `subagent_fork`.
 *
 * Before this change a fork review died on `SAME_FAMILY` instead, because
 * `controller.mjs` computes `childModel = args.model || parentModel` and a fork
 * carries no model: the refusal message blamed model families for a problem that
 * is actually about transcript inheritance. The wrong diagnosis teaches the
 * parent the wrong repair — it would go looking for another family instead of
 * dropping the fork.
 *
 * ## What is asserted
 *
 *   1. A review via `subagent_fork` is refused with the code `FORK_SELF_REVIEW`.
 *   2. The message says FORK, and points at `subagent` with a path.
 *   3. A review via plain `subagent` is unaffected (no new false positive).
 *   4. Boundary: a WORK packet via fork is still allowed — the restriction is
 *      about self-review, not about forks in general.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { makeGuard, makeSessions, makeAgent } from './harness.mjs';

const PARENT = 'hive/deepseek-ai/deepseek-v4.1-flash-1017';
const OTHER_FAMILY = 'hive/zai-org/glm-5.3-flash';

function forkExec({ agent, description, prompt, model }) {
  return {
    callId: `call-fork-${Math.random().toString(36).slice(2)}`,
    name: 'subagent_fork',
    arguments: {
      description,
      prompt,
      ...(model ? { provider: 'nine-router', model } : {})
    },
    agent
  };
}

async function guardWithWrite() {
  const g = await makeGuard({
    sessions: makeSessions({ 'root-session': { origin: 'user', parentSession: null } })
  });
  const agent = makeAgent({ sessionId: 'root-session', model: PARENT });
  // A write first, so a read-only examination counts as a review.
  g.evaluate({ name: 'write', arguments: { path: 'src/parser.mjs' }, agent });
  return { g, agent };
}

test('a review via subagent_fork is refused with FORK_SELF_REVIEW', async () => {
  const { g, agent } = await guardWithWrite();
  const decision = g.evaluate(forkExec({
    agent,
    description: 'Review the parser for defects',
    prompt: 'Audit src/parser.mjs and report findings.',
    model: otherFamilyModel()
  }));
  assert.ok(decision, 'a fork review must be refused: the fork inherits the authoring transcript');
  assert.match(
    String(decision),
    /fork/i,
    `the refusal must name the FORK, not the model family. Got: ${decision}`
  );
});

function otherFamilyModel() {
  return OTHER_FAMILY;
}

test('the fork refusal points at subagent instead', async () => {
  const { g, agent } = await guardWithWrite();
  const decision = g.evaluate(forkExec({
    agent,
    description: 'Audit the migration for data loss',
    prompt: 'Report what you find in src/migration.sql.',
    model: OTHER_FAMILY
  }));
  assert.match(String(decision), /subagent/i, 'the repair must name the tool that works');
  assert.match(String(decision), /path|diff|file/i, 'and say what to pass it instead');
});

test('a plain subagent review is unaffected (no new false positive)', async () => {
  const { g, agent } = await guardWithWrite();
  const decision = g.evaluate({
    callId: 'call-plain-review',
    name: 'subagent',
    arguments: {
      description: 'Review the parser for defects',
      prompt: 'Audit src/parser.mjs and report findings.',
      provider: 'nine-router',
      model: OTHER_FAMILY
    },
    agent
  });
  assert.equal(decision, undefined, `a cross-family plain subagent review must be allowed, got: ${decision}`);
});

test('boundary: a WORK packet via fork is still allowed', async () => {
  const { g, agent } = await guardWithWrite();
  const decision = g.evaluate(forkExec({
    agent,
    description: 'Implement the loader',
    prompt: 'Write src/loader.mjs and make the tests pass.',
    model: OTHER_FAMILY
  }));
  assert.equal(
    decision, undefined,
    `forks are not restricted in general — only self-review through a fork, got: ${decision}`
  );
});

/**
 * MUST-FIX 1 (found by cross-family review, verified by reproduction).
 *
 * `selfReviewGuard` — the ADAPTER the installed chain actually calls — built its
 * verdict without passing `tool`, so `evaluateReviewDispatch` defaulted to
 * 'subagent' and the FORK check never ran. Reproduced before the fix:
 *
 *   selfReviewGuard({ name:'subagent_fork', arguments:{ description:'Review the parser',
 *     model:'hive/zai-org/glm-5.3-flash' } }, 'hive/deepseek-ai/deepseek-v4.1-flash-1017')
 *   -> undefined   (ALLOW)
 *
 * A cross-family fork review — the exact case FORK_SELF_REVIEW exists for — sailed
 * straight through on the installed path while the unit test on the DIRECT
 * function passed. That is why the adapter needs its own coverage.
 */
test('the ADAPTER refuses a fork review too (the installed path, not just the direct call)', async () => {
  const mod = await import(new URL('../v3/plugin/review-gate.mjs', import.meta.url));
  assert.equal(typeof mod.selfReviewGuard, 'function', 'selfReviewGuard must be exported');
  const decision = mod.selfReviewGuard(
    {
      name: 'subagent_fork',
      arguments: { description: 'Review the parser', model: 'hive/zai-org/glm-5.3-flash' }
    },
    PARENT
  );
  assert.ok(
    decision,
    'the adapter must refuse a cross-family FORK review; it returned ALLOW, which is the bypass'
  );
  assert.match(String(decision), /fork/i, `the refusal must name the fork, got: ${decision}`);
});

test('the ADAPTER still allows a cross-family plain-subagent review', async () => {
  const mod = await import(new URL('../v3/plugin/review-gate.mjs', import.meta.url));
  const decision = mod.selfReviewGuard(
    {
      name: 'subagent',
      arguments: { description: 'Review the parser', model: OTHER_FAMILY }
    },
    PARENT
  );
  assert.equal(decision, undefined, `a plain cross-family review must stay allowed, got: ${decision}`);
});
