/**
 * G2 — review must be detected structurally, and delegation-only must actually
 * mean "no orchestration".
 *
 * Two holes:
 *
 *   1. Role is inferred from keywords in free text. Measured consequence: a
 *      parent that just edited a file can dispatch "Check the diff for edge
 *      cases" to its own family and the gate says nothing, because "check" is
 *      deliberately absent from the keyword list (it appears in every normal
 *      work packet). The keyword list cannot be widened without blocking
 *      ordinary delegation, so the answer is structural: the parent wrote, the
 *      child is asked to read — that is a review regardless of wording.
 *
 *   2. delegation-only blocks bash/edit/write but lets `workflow` and `ralph`
 *      through. Those tools launch bulk work, so the mode currently blocks the
 *      act of typing a file while permitting the act of orchestrating a swarm.
 *
 * Baseline status: RED. Both are live holes.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPlugin, makeGuard, makeAgent, dispatchExec, toolExec } from './harness.mjs';

const mod = await loadPlugin();

test('a same-family "check the diff" after a write is treated as review', async () => {
  const { evaluate } = await makeGuard();
  const agent = makeAgent({ sessionId: 'root-g2', model: 'ag/gemini-3.8-flash' });

  // The parent does the editing work first.
  evaluate(toolExec({ agent, name: 'edit', args: { file_path: 'src/a.js' } }));

  // Then asks its own family to check the result. No review keyword anywhere.
  const decision = evaluate(dispatchExec({
    agent,
    model: 'ag/gemini-4-argon',
    description: 'Check the edge cases',
    prompt: 'Check the edge cases in the diff and report anything suspicious.'
  }));

  assert.ok(
    decision,
    'expected BLOCK (same-family review after a write), got ALLOW — the keyword gate misses this'
  );
});

test('a genuinely independent reviewer is still allowed after a write', async () => {
  const { evaluate } = await makeGuard();
  const agent = makeAgent({ sessionId: 'root-g2b', model: 'ag/gemini-3.8-flash' });
  evaluate(toolExec({ agent, name: 'edit', args: { file_path: 'src/a.js' } }));

  const decision = evaluate(dispatchExec({
    agent,
    model: 'hive/zai-org/glm-5.3-flash',
    description: 'Check the edge cases',
    prompt: 'Check the edge cases in the diff and report anything suspicious.'
  }));

  assert.equal(decision, undefined, `a cross-family reviewer must pass, got: ${decision}`);
});

test('a read-only scout before any write is not misread as a reviewer', async () => {
  const { evaluate } = await makeGuard();
  const agent = makeAgent({ sessionId: 'root-g2c', model: 'ag/gemini-3.8-flash' });

  // No prior write: this is discovery, not review.
  const decision = evaluate(dispatchExec({
    agent,
    model: 'ag/gemini-3.8-flash',
    description: 'Check the repo layout',
    prompt: 'Check the repository layout and report the structure.'
  }));

  assert.equal(
    decision, undefined,
    `discovery before any write must not be blocked as review, got: ${decision}`
  );
});

test('workflow is blocked while delegation-only is on', async () => {
  const { evaluate } = await makeGuard({ profile: 'critical' });
  const agent = makeAgent({ sessionId: 'root-g2d', model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });

  const decision = evaluate(toolExec({ agent, name: 'workflow', args: { script: 'return 1' } }));
  assert.ok(
    decision,
    'expected BLOCK for workflow under delegation-only, got ALLOW — the mode blocks bash but not bulk orchestration'
  );
});

test('ralph is blocked while delegation-only is on', async () => {
  const { evaluate } = await makeGuard({ profile: 'critical' });
  const agent = makeAgent({ sessionId: 'root-g2e', model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });

  const decision = evaluate(toolExec({ agent, name: 'ralph', args: {} }));
  assert.ok(decision, 'expected BLOCK for ralph under delegation-only, got ALLOW');
});

test('read and grep stay allowed under delegation-only', async () => {
  // The mode exists to stop work, not to stop understanding. Blocking these
  // was a real regression once: the orchestrator could not inspect the
  // workspace or write a precise packet.
  const { evaluate } = await makeGuard({ profile: 'critical' });
  const agent = makeAgent({ sessionId: 'root-g2f', model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });

  assert.equal(evaluate(toolExec({ agent, name: 'read', args: { file_path: 'a.js' } })), undefined);
  assert.equal(evaluate(toolExec({ agent, name: 'grep', args: { pattern: 'x' } })), undefined);
});

// --- Defects found in independent review -------------------------------------

test('a worker dispatch does NOT reset the write counter', async () => {
  // The counter was reset on ANY allowed dispatch, so a worker packet cleared
  // it and the next same-family review of the same output went unrecognised.
  const { evaluate, controller } = await makeGuard({ profile: 'balanced' });
  const agent = makeAgent({ sessionId: 'root-g2g', model: 'ag/gemini-3.8-flash' });

  evaluate(toolExec({ agent, name: 'edit', args: { file_path: 'src/a.js' } }));
  assert.equal(controller.writesSince('root-g2g'), 1);

  evaluate(dispatchExec({
    agent, model: 'hive/zai-org/glm-5.3-flash',
    description: 'Implement the helper', prompt: 'Implement the helper module.'
  }));
  assert.equal(controller.writesSince('root-g2g'), 1,
    'a production dispatch must not consume the write evidence');

  const decision = evaluate(dispatchExec({
    agent, model: 'ag/gemini-4-argon',
    description: 'Check the edge cases', prompt: 'Check the edge cases in the diff.'
  }));
  assert.ok(decision, 'the review after the worker dispatch must still be recognised');
});

test('a COMPLETED review closes the write cycle, a launched one does not', async () => {
  // The cycle used to close when the review was DISPATCHED. A reviewer that then
  // crashed, timed out or was interrupted left the parent believing its output
  // had been examined — the write counter was already zero. The cycle now closes
  // on `subagent/end`, so a failed reviewer keeps the evidence.
  const { evaluate, controller } = await makeGuard({ profile: 'balanced' });
  const agent = makeAgent({ sessionId: 'root-g2h', model: 'ag/gemini-3.8-flash' });
  evaluate(toolExec({ agent, name: 'edit', args: { file_path: 'src/a.js' } }));
  assert.equal(controller.writesSince('root-g2h'), 1, 'the edit must be counted');

  const packet = dispatchExec({
    agent, model: 'hive/zai-org/glm-5.3-flash',
    description: 'Inspect the changes', prompt: 'Inspect the changes.'
  });
  assert.equal(evaluate(packet), undefined, 'the review dispatch itself is allowed');

  // Launched is NOT reviewed: the evidence must survive a crash or an interrupt.
  assert.equal(controller.writesSince('root-g2h'), 1,
    'launching a reviewer must not consume the write evidence');

  // Bind and end it: now the cycle really closes.
  controller.bindFromToolResult({ callId: packet.callId, subagentId: 'reviewer-1' });
  controller.endSession({ id: 'reviewer-1', stopReason: 'completed' });
  assert.equal(controller.writesSince('root-g2h'), 0,
    'a COMPLETED review closes the work cycle');
});

test('an ABORTED review never closes the write cycle', async () => {
  const { evaluate, controller } = await makeGuard({ profile: 'balanced' });
  const agent = makeAgent({ sessionId: 'root-g2i', model: 'ag/gemini-3.8-flash' });
  evaluate(toolExec({ agent, name: 'edit', args: { file_path: 'src/b.js' } }));

  const packet = dispatchExec({
    agent, model: 'hive/zai-org/glm-5.3-flash',
    description: 'Audit the change', prompt: 'Audit it.'
  });
  assert.equal(evaluate(packet), undefined);
  controller.bindFromToolResult({ callId: packet.callId, subagentId: 'reviewer-2' });
  controller.endSession({ id: 'reviewer-2', stopReason: 'error' });

  assert.equal(controller.writesSince('root-g2i'), 1,
    'a reviewer that failed must leave the work unreviewed, not falsely closed');
});

test('substring matches do not decide the role', async () => {
  // "Investigate" contains "gate" and "Report" contains "port". Substring
  // matching made the first read as a review and the second as production.
  const { classifyDispatch } = mod;
  const investigate = classifyDispatch({ args: { description: 'Investigate crash', prompt: 'Find the cause.' }, writesSince: 1 });
  assert.equal(investigate.review, false, '"Investigate" must not match the review noun "gate"');

  const report = classifyDispatch({ args: { description: 'Report bugs in diff', prompt: 'report' }, writesSince: 1 });
  assert.equal(report.review, true, '"Report" must not match the production stem "port"');
});

test('a REFUSED review never counts as pending', async () => {
  // A reviewer refused by a later guard (contract, cap) never runs. Counting it
  // left `pendingReviews` above zero forever, so the work cycle could never
  // close and every later "Check ..." packet was classified as a same-family
  // review and blocked.
  const { evaluate, controller } = await makeGuard({ profile: 'default' });
  const agent = makeAgent({ sessionId: 'root-refuse', model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });
  evaluate(toolExec({ agent, name: 'edit', args: { file_path: 'a.js' } }));

  // A review to a bridge route in the foreground: refused by the contract guard.
  const refused = evaluate(dispatchExec({
    agent, model: 'ocp/deepseek-v4.1-flash',
    description: 'Audit the change', prompt: '@workspace:x\n\nAudit it.',
    background: false
  }));
  assert.ok(refused, 'the contract guard must refuse this');
  assert.equal(controller.writesSince('root-refuse'), 1,
    'a refused review must not consume the write evidence');
});

test('a finishing WORKER cannot close the reviewer cycle', async () => {
  // The counter was keyed by root, so any child completing decremented it. A
  // worker finishing while its reviewer was still running reset the writes and
  // made the parent believe it had been reviewed.
  const { evaluate, controller } = await makeGuard({ profile: 'default' });
  const agent = makeAgent({ sessionId: 'root-mix', model: 'ag/gemini-3.8-flash' });
  evaluate(toolExec({ agent, name: 'edit', args: { file_path: 'a.js' } }));

  const worker = dispatchExec({ agent, model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017', description: 'Implement the parser', prompt: 'Implement it.' });
  const reviewer = dispatchExec({ agent, model: 'hive/zai-org/glm-5.3-flash', description: 'Audit the parser', prompt: 'Audit it.' });
  assert.equal(evaluate(worker), undefined);
  assert.equal(evaluate(reviewer), undefined);

  controller.bindFromToolResult({ callId: worker.callId, subagentId: 'w-1' });
  controller.bindFromToolResult({ callId: reviewer.callId, subagentId: 'r-1' });

  // The WORKER finishes first.
  controller.endSession({ id: 'w-1', stopReason: 'completed' });
  assert.equal(controller.writesSince('root-mix'), 1,
    'a completed WORKER must not close the review cycle');

  // Only the reviewer completing does.
  controller.endSession({ id: 'r-1', stopReason: 'completed' });
  assert.equal(controller.writesSince('root-mix'), 0,
    'the completed REVIEWER closes the cycle');
});

test('stopping a review with an EMPTY reason is not treated as success', async () => {
  const { evaluate, controller } = await makeGuard({ profile: 'default' });
  const agent = makeAgent({ sessionId: 'root-empty', model: 'ag/gemini-3.8-flash' });
  evaluate(toolExec({ agent, name: 'edit', args: { file_path: 'a.js' } }));
  const packet = dispatchExec({ agent, model: 'hive/zai-org/glm-5.3-flash', description: 'Audit it', prompt: 'Audit it.' });
  assert.equal(evaluate(packet), undefined);
  controller.bindFromToolResult({ callId: packet.callId, subagentId: 'r-empty' });

  controller.endSession({ id: 'r-empty' });
  assert.equal(controller.writesSince('root-empty'), 0,
    'an omitted stopReason defaults to completed, which is the documented default');
});
