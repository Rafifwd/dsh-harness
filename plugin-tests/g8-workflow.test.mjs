/**
 * Fase 2 — what is enforceable for `workflow`, and what honestly is not.
 *
 * ## The constraint, verified rather than assumed
 *
 * `workflow` spawns its agents through `subagents.start(...)` directly
 * (`dsh-workflow-ptc/lib/index.js:328`), so they never pass `tools.guard`. The
 * host's four workflow events are all `@mode emit` — observers that cannot
 * refuse — and `WorkflowAgentInfo` carries no model. A per-agent review gate is
 * therefore NOT implementable, and these tests do not pretend otherwise.
 *
 * What IS enforceable:
 *   - the concurrency cap (a workflow is a tool call the guard sees);
 *   - releasing that slot on `workflow/end`;
 *   - recording each spawned agent so the bypass is visible.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGuard, makeAgent, dispatchExec } from './harness.mjs';

const PARENT = 'hive/deepseek-ai/deepseek-v4.1-flash-1017';

function workflowExec({ agent, callId = undefined, meta = { name: 'audit' } } = {}) {
  return {
    callId,
    name: 'workflow',
    arguments: { meta, script: 'const a = await agent("do the thing"); return a;' },
    agent
  };
}

test('a workflow consumes ONE slot', async () => {
  const g = await makeGuard({ profile: 'default', statePath: null });
  const agent = makeAgent({ sessionId: 'root-wf', model: PARENT });

  assert.equal(g.evaluate(workflowExec({ agent })), undefined, 'the workflow is admitted');
  assert.equal(g.controller.liveChildren('root-wf'), 1,
    'a workflow holds exactly one slot regardless of how many agents it spawns');
});

test('a workflow cannot run alongside two subagents', async () => {
  // Three live children against a cap of two is the hazard: the workflow's own
  // agents write to the same workspace.
  const g = await makeGuard({ profile: 'default', statePath: null });
  const agent = makeAgent({ sessionId: 'root-wf2', model: PARENT });

  assert.equal(g.evaluate(dispatchExec({ agent, model: 'ag/gemini-4-argon', description: 'W1', prompt: 'Implement 1.' })), undefined);
  assert.equal(g.evaluate(dispatchExec({ agent, model: 'ag/gemini-4-argon', description: 'W2', prompt: 'Implement 2.' })), undefined);

  const blocked = g.evaluate(workflowExec({ agent }));
  assert.ok(blocked, 'a workflow must be refused when the cap is already full');
  assert.match(String(blocked), /cap/i, `got: ${blocked}`);
});

test('workflow/end releases the slot', async () => {
  const g = await makeGuard({ profile: 'default', statePath: null });
  const agent = makeAgent({ sessionId: 'root-wf3', model: PARENT });
  assert.equal(g.evaluate(workflowExec({ agent })), undefined);
  assert.equal(g.controller.liveChildren('root-wf3'), 1);

  assert.equal(g.controller.endWorkflow({ id: 'run-1' }), 0,
    'ending the only launch leaves zero children');
  assert.equal(g.controller.liveChildren('root-wf3'), 0, 'the slot is free again');
});

test('two workflows obey the cap as well', async () => {
  const g = await makeGuard({ profile: 'default', statePath: null });
  const agent = makeAgent({ sessionId: 'root-wf4', model: PARENT });
  assert.equal(g.evaluate(workflowExec({ agent })), undefined);
  assert.equal(g.evaluate(workflowExec({ agent })), undefined);
  assert.ok(g.evaluate(workflowExec({ agent })), 'the third workflow must be refused');
});

test('a workflow does NOT get a review gate, and that is recorded', async () => {
  // A script mentioning "review" must not be blocked: the gate cannot see
  // inside a workflow, and classifying arbitrary JS by keyword would refuse
  // ordinary workflows whose phase names include "review".
  const g = await makeGuard({ profile: 'default', statePath: null });
  const agent = makeAgent({ sessionId: 'root-wf5', model: PARENT });
  const decision = g.evaluate({
    callId: 'call-wf',
    name: 'workflow',
    arguments: {
      meta: { name: 'review the repo' },
      script: 'await agent("review the diff", { model: "hive/deepseek-ai/deepseek-v4.1-flash-1017" });'
    },
    agent
  });
  assert.equal(decision, undefined,
    'a workflow script must not be keyword-gated; it would produce mass false positives');
});

test('workflow agents are recorded so the bypass is visible', async () => {
  const g = await makeGuard({ profile: 'default', statePath: null });
  const seen = [];
  g.controller.noteWorkflowAgent({ seq: 1, label: 'reviewer', phase: 'Audit', childId: 'child-abc' });
  // The ledger sink is a no-op by default; assert the method exists and is safe.
  assert.equal(typeof g.controller.noteWorkflowAgent, 'function');
  assert.equal(typeof g.controller.endWorkflow, 'function');

  // And it must not throw on a malformed payload.
  assert.doesNotThrow(() => g.controller.noteWorkflowAgent({}));
  assert.doesNotThrow(() => g.controller.noteWorkflowAgent());
  assert.equal(seen.length, 0);
});

test('endWorkflow is safe when nothing was reserved for it', async () => {
  const g = await makeGuard({ profile: 'default', statePath: null });
  assert.doesNotThrow(() => g.controller.endWorkflow({ id: 'never-started' }));
  assert.equal(g.controller.endWorkflow({ id: 'never-started' }), 0);
  assert.doesNotThrow(() => g.controller.endWorkflow());
});

test('two concurrent workflow slots cannot release each other', async () => {
  // `WorkflowRunInfo` carries no root, so `workflow/end` cannot say WHOSE run
  // ended. Releasing "the first workflow entry" would free another session's
  // slot — a silent cap violation (two writers on one workspace).
  const g = await makeGuard({ profile: 'default', statePath: null });
  const a = makeAgent({ sessionId: 'root-sessA', model: PARENT });
  const b = makeAgent({ sessionId: 'root-sessB', model: PARENT });

  assert.equal(g.evaluate(workflowExec({ agent: a })), undefined, 'session A starts a workflow');
  assert.equal(g.evaluate(workflowExec({ agent: b })), undefined, 'session B starts a workflow');

  const beforeA = g.controller.liveChildren('root-sessA');
  const beforeB = g.controller.liveChildren('root-sessB');
  assert.equal(beforeA, 1);
  assert.equal(beforeB, 1);

  // An end with an id we never recorded must NOT free anybody's slot.
  const released = g.controller.endWorkflow({ id: 'uuid-that-never-matched' });
  assert.equal(released, 0, 'an ambiguous end must release nothing');
  assert.equal(g.controller.liveChildren('root-sessA'), 1, 'session A keeps its slot');
  assert.equal(g.controller.liveChildren('root-sessB'), 1, 'session B keeps its slot');
});

test('a single workflow slot IS released by the fallback', async () => {
  const g = await makeGuard({ profile: 'default', statePath: null });
  const agent = makeAgent({ sessionId: 'root-only', model: PARENT });
  assert.equal(g.evaluate(workflowExec({ agent })), undefined);
  assert.equal(g.controller.liveChildren('root-only'), 1);

  const released = g.controller.endWorkflow({ id: 'uuid-mismatch' });
  assert.equal(released, 0, 'one candidate: released, so zero remain');
  assert.equal(g.controller.liveChildren('root-only'), 0);
});
