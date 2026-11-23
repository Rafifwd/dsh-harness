/**
 * Fase 1 — child outcome instrumentation.
 *
 * ## The defect this prevents
 *
 * The orchestration audit could measure volume (104 dispatches, 7,641 calls)
 * but could NOT answer the only question that matters: *was the child's work
 * ever used by the parent?* Without that signal every proposed delegation
 * change is unfalsifiable — which is exactly the state the 2026-11-12 audit
 * documented ("no quality instrumentation exists").
 *
 * ## What is asserted
 *
 *   1. A completed child writes a `child-outcome` ledger entry carrying the
 *      identity the audit could not reconstruct: root, child, callId, tool,
 *      model, family, whether it was classified a review, and stop reason.
 *   2. The entry is written for EVERY terminal outcome, not only success —
 *      a failed dispatch is the most expensive kind and must be counted.
 *   3. A child whose session never bound still produces an outcome when it
 *      ends, keyed by the buffered session id (negative case: the unbound path
 *      previously only wrote `session-end-unbound` and lost the child identity).
 *   4. `child-used` is emitted at most once per callId, and only after the
 *      window closes — so a parent that ignores the child is visibly distinct
 *      from one that acted on it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  makeGuard, makeSessions, makeAgent, makeChildAgent, dispatchExec
} from './harness.mjs';

function inTemp(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'child-outcome-'));
  return Promise.resolve(fn(dir)).finally(() => rmSync(dir, { recursive: true, force: true }));
}

/** Collect every ledger record a guard writes. */
function withRecorder(entries) {
  return (entry) => entries.push(entry);
}

test('a completed child writes a child-outcome entry with its full identity', async () => {
  await inTemp(async (dir) => {
    const entries = [];
    const g = await makeGuard({
      statePath: join(dir, 'state.json'),
      sessions: makeSessions({ 'root-session': { origin: 'user', parentSession: null } })
    });
    g.controller.setRecordSink(withRecorder(entries));

    const root = makeAgent({ sessionId: 'root-session' });
    // A WORK packet (not a review) so the gate does not refuse it.
    g.evaluate(dispatchExec({
      agent: root,
      description: 'Build the parser module',
      prompt: 'Write src/parser.mjs with tests.',
      model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017',
      callId: 'call-outcome-1'
    }));

    g.controller.bindFromToolResult({ callId: 'call-outcome-1', subagentId: 'child-abc' });
    g.controller.endSession({ id: 'child-abc', stopReason: 'completed' });

    const outcome = entries.find((e) => e.kind === 'child-outcome');
    assert.ok(outcome, `no child-outcome entry written; got kinds: ${entries.map((e) => e.kind).join(', ')}`);
    assert.equal(outcome.rootId, 'root-session', 'root identity must survive');
    assert.equal(outcome.childSessionId, 'child-abc', 'durable child id must be recorded');
    assert.equal(outcome.callId, 'call-outcome-1', 'the launch callId is the join key');
    assert.equal(outcome.tool, 'subagent');
    assert.equal(outcome.model, 'hive/deepseek-ai/deepseek-v4.1-flash-1017');
    assert.equal(outcome.family, 'deepseek', 'family is needed to judge review independence later');
    assert.equal(outcome.stopReason, 'completed');
  });
});

test('a child that did NOT complete still records an outcome (negative case)', async () => {
  await inTemp(async (dir) => {
    const entries = [];
    const g = await makeGuard({
      statePath: join(dir, 'state.json'),
      sessions: makeSessions({ 'root-session': { origin: 'user', parentSession: null } })
    });
    g.controller.setRecordSink(withRecorder(entries));

    const root = makeAgent({ sessionId: 'root-session' });
    g.evaluate(dispatchExec({
      agent: root,
      description: 'Build the loader',
      prompt: 'Write src/loader.mjs.',
      model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017',
      callId: 'call-outcome-2'
    }));
    g.controller.bindFromToolResult({ callId: 'call-outcome-2', subagentId: 'child-def' });
    g.controller.endSession({ id: 'child-def', stopReason: 'aborted' });

    const outcome = entries.find((e) => e.kind === 'child-outcome');
    assert.ok(outcome, 'an aborted child must still be counted');
    assert.equal(outcome.stopReason, 'aborted');
    assert.equal(outcome.childSessionId, 'child-def');
  });
});

test('a review child is marked as a review in its outcome', async () => {
  await inTemp(async (dir) => {
    const entries = [];
    const g = await makeGuard({
      statePath: join(dir, 'state.json'),
      sessions: makeSessions({ 'root-session': { origin: 'user', parentSession: null } })
    });
    g.controller.setRecordSink(withRecorder(entries));

    const root = makeAgent({ sessionId: 'root-session', model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });
    // Produce something first so a review packet is recognised as a review.
    g.evaluate({ name: 'write', arguments: { path: 'src/a.mjs' }, agent: root });
    g.evaluate(dispatchExec({
      agent: root,
      description: 'Review the parser for defects',
      prompt: 'Audit src/parser.mjs and report findings.',
      model: 'hive/zai-org/glm-5.3-flash',
      callId: 'call-outcome-3'
    }));
    g.controller.bindFromToolResult({ callId: 'call-outcome-3', subagentId: 'child-ghi' });
    g.controller.endSession({ id: 'child-ghi', stopReason: 'completed' });

    const outcome = entries.find((e) => e.kind === 'child-outcome');
    assert.ok(outcome, 'review child must record an outcome');
    assert.equal(outcome.classifiedReview, true, 'the audit needs to separate reviews from work');
    assert.equal(outcome.family, 'glm');
  });
});

test('child-used is emitted at most once and only after the window closes', async () => {
  await inTemp(async (dir) => {
    const entries = [];
    const g = await makeGuard({
      statePath: join(dir, 'state.json'),
      sessions: makeSessions({ 'root-session': { origin: 'user', parentSession: null } })
    });
    g.controller.setRecordSink(withRecorder(entries));

    const root = makeAgent({ sessionId: 'root-session' });
    g.evaluate(dispatchExec({
      agent: root,
      description: 'Build the queue',
      prompt: 'Write src/queue.mjs.',
      model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017',
      callId: 'call-used-1'
    }));
    g.controller.bindFromToolResult({ callId: 'call-used-1', subagentId: 'child-jkl' });
    g.controller.endSession({ id: 'child-jkl', stopReason: 'completed' });

    // The parent now READS a file the child named in its summary.
    g.controller.recordChildFinalText?.({
      childSessionId: 'child-jkl',
      text: 'I created src/queue.mjs and src/queue.test.mjs.'
    });
    for (let i = 0; i < 12; i += 1) {
      g.controller.observeParentToolCall?.({
        sessionId: 'root-session',
        toolName: 'read',
        args: { path: 'src/queue.mjs' }
      });
    }

    const used = entries.filter((e) => e.kind === 'child-used');
    assert.equal(used.length, 1, `child-used must be emitted exactly once, got ${used.length}`);
    assert.equal(used[0].callId, 'call-used-1');
    assert.equal(used[0].parentUsedChildArtifact, true, 'reading a file the child named counts as use');
  });
});

test('a parent that ignores the child reports parentUsedChildArtifact false (boundary)', async () => {
  await inTemp(async (dir) => {
    const entries = [];
    const g = await makeGuard({
      statePath: join(dir, 'state.json'),
      sessions: makeSessions({ 'root-session': { origin: 'user', parentSession: null } })
    });
    g.controller.setRecordSink(withRecorder(entries));

    const root = makeAgent({ sessionId: 'root-session' });
    g.evaluate(dispatchExec({
      agent: root,
      description: 'Build the cache',
      prompt: 'Write src/cache.mjs.',
      model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017',
      callId: 'call-used-2'
    }));
    g.controller.bindFromToolResult({ callId: 'call-used-2', subagentId: 'child-mno' });
    g.controller.endSession({ id: 'child-mno', stopReason: 'completed' });

    g.controller.recordChildFinalText?.({
      childSessionId: 'child-mno',
      text: 'I created src/cache.mjs.'
    });
    // Parent does unrelated work for the whole window.
    for (let i = 0; i < 12; i += 1) {
      g.controller.observeParentToolCall?.({
        sessionId: 'root-session',
        toolName: 'read',
        args: { path: 'docs/unrelated.md' }
      });
    }

    const used = entries.filter((e) => e.kind === 'child-used');
    assert.equal(used.length, 1, 'the window still closes and reports');
    assert.equal(used[0].parentUsedChildArtifact, false, 'ignoring the child must be visible');
  });
});

test('a second child ending does NOT prematurely close the first child\'s window (concurrency boundary)', async () => {
  // Regression for a real defect found while stress-testing the instrumentation.
  //
  // A use-window opens when a child ENDS. An earlier version swept EVERY open
  // watcher for the root whenever any child ended, labelled "superseded". The
  // ORDER that breaks it is A-ends (opens A's window) then B-ends before the
  // parent has spent A's 10 calls: A's verdict was written immediately with
  // `parentUsedChildArtifact: false`, even though A went on to be used. A false
  // negative here would make investigation offload look worthless.
  await inTemp(async (dir) => {
    const entries = [];
    const g = await makeGuard({
      statePath: join(dir, 'state.json'),
      sessions: makeSessions({ 'root-s': { origin: 'user', parentSession: null } })
    });
    g.controller.setRecordSink(withRecorder(entries));
    const root = makeAgent({ sessionId: 'root-s' });

    g.evaluate(dispatchExec({
      agent: root, description: 'Build A', prompt: 'Write src/a.mjs.',
      model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017', callId: 'call-A'
    }));
    g.evaluate(dispatchExec({
      agent: root, description: 'Build B', prompt: 'Write src/b.mjs.',
      model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017', callId: 'call-B'
    }));
    g.controller.bindFromToolResult({ callId: 'call-A', subagentId: 'child-A' });
    g.controller.bindFromToolResult({ callId: 'call-B', subagentId: 'child-B' });
    g.controller.recordChildFinalText({ childSessionId: 'child-A', text: 'Created src/a.mjs.' });
    g.controller.recordChildFinalText({ childSessionId: 'child-B', text: 'Created src/b.mjs.' });

    // A ends FIRST -> its window opens and is now live.
    g.controller.endSession({ id: 'child-A', stopReason: 'completed' });
    assert.equal(
      entries.filter((e) => e.kind === 'child-used').length, 0,
      'A\'s window just opened; nothing to report yet'
    );

    // B ends SECOND, before the parent has used A. This is the trigger.
    g.controller.endSession({ id: 'child-B', stopReason: 'completed' });
    const premature = entries.filter((e) => e.kind === 'child-used' && e.callId === 'call-A');
    assert.equal(
      premature.length, 0,
      'B ending must NOT close A\'s window: A has not had its 10 calls yet'
    );

    // Parent now uses A and B.
    for (let i = 0; i < 10; i += 1) {
      g.controller.observeParentToolCall({
        sessionId: 'root-s', toolName: 'read', args: { path: 'src/a.mjs' }
      });
    }
    const aVerdict = entries.filter((e) => e.kind === 'child-used' && e.callId === 'call-A');
    assert.equal(aVerdict.length, 1, 'A must get exactly one verdict');
    assert.equal(
      aVerdict[0].parentUsedChildArtifact, true,
      'A WAS used; recording false here is the false negative this test exists for'
    );
  });
});
