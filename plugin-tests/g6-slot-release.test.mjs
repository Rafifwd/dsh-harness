/**
 * Fase 1 — slot release driven by host events, not by age.
 *
 * ## The failure these tests exist for
 *
 * `delegation.release()` was never called in production, so the only thing that
 * freed a slot was the reaper discarding children older than 120 minutes. Two
 * finished children therefore blocked a third dispatch for two hours. Measured
 * twice: by the auditor in a live session, and independently by a reviewer.
 *
 * ## Why the obvious fix is WRONG, and these tests pin that
 *
 * The first remediation attempt hooked `tools/result` to release the slot. For a
 * continuable `subagent` that event fires ~0.4 s after launch, because the tool
 * returns while the child keeps working. Releasing there would free the slot
 * while the child is still writing — two writers on one file, the exact hazard
 * the cap exists to prevent.
 *
 * So `tools/result` is used ONLY to READ the child id (`{ kind: 'continuable',
 * subagentId }`), never to release. Release happens on `subagent/end`.
 *
 * ## Why binding is deterministic, not heuristic
 *
 * `SubagentRunInfo` carries `{ runId, provider, id }` and NO callId, so
 * `subagent/start` alone cannot be matched to the launch that caused it. An
 * earlier revision fell back to "the oldest unbound child", which binds the
 * wrong slot under concurrency and later frees a live run. The reliable link is
 * `callId` (known to the guard) + `subagentId` (present in the tool result), so
 * these tests bind through that pair and assert that ambiguity REFUSES.
 *
 * ## The third defect pinned here
 *
 * `release(rootId)` deleted the first entry with that root's prefix — the
 * OLDEST child, not the finished one. A test that only counts slots cannot see
 * this, so one case asserts WHICH child survived.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGuard, makeAgent, dispatchExec } from './harness.mjs';

const PARENT = 'hive/deepseek-ai/deepseek-v4.1-flash-1017';

/**
 * Dispatch two children and keep their call ids.
 *
 * The call id is the only identity available at dispatch time, and it is what
 * the real host puts on `ToolExecutionInput.callId`.
 */
async function twoLive({ statePath = null } = {}) {
  const g = await makeGuard({ profile: 'default', statePath });
  const agent = makeAgent({ sessionId: 'root-ev', model: PARENT });
  const mk = (i, model = 'ag/gemini-4-argon') => dispatchExec({
    agent, model, description: `Worker ${i}`, prompt: `Implement module ${i}.`
  });

  const e1 = mk(1);
  const e2 = mk(2);
  assert.equal(g.evaluate(e1), undefined, 'first dispatch passes');
  assert.equal(g.evaluate(e2), undefined, 'second dispatch passes');
  const blocked = g.evaluate(mk(3));
  assert.ok(blocked, 'third must be blocked while two are live');

  return { g, agent, mk, e1, e2 };
}

/** Bind a child through the deterministic pair the host can actually provide. */
function bind(g, callId, subagentId) {
  const entry = g.controller.bindFromToolResult({ callId, subagentId });
  assert.ok(entry, `binding ${callId} -> ${subagentId} must succeed`);
  assert.equal(entry.sessionId, subagentId);
  return entry;
}

test('the tool result is read for the child id but never frees the slot', async () => {
  const { g, e1, e2, mk } = await twoLive();
  bind(g, e1.callId, 'sess-A');
  bind(g, e2.callId, 'sess-B');

  // Both are still running: a continuable subagent returned long ago.
  assert.equal(g.controller.liveChildren('root-ev'), 2, 'both children still hold slots');
  assert.ok(g.evaluate(mk(4)), 'capacity must NOT return on tool-result alone');
});

test('subagent/end frees exactly that child, and capacity returns', async () => {
  const { g, e1, e2, mk } = await twoLive();
  bind(g, e1.callId, 'sess-A');
  bind(g, e2.callId, 'sess-B');

  const after = g.controller.endSession({ id: 'sess-A', stopReason: 'completed' });
  assert.equal(after, 1, 'one child must remain after one ends');

  assert.equal(g.evaluate(mk(4)), undefined, 'the freed slot must be reusable');
  assert.ok(g.evaluate(mk(5)), 'the cap must still bite at two');
});

test('the child that FINISHES is removed, not the oldest one', async () => {
  const { g, e1, e2 } = await twoLive();
  bind(g, e1.callId, 'sess-old');
  bind(g, e2.callId, 'sess-new');

  const oldEntry = g.controller.childBySession('sess-old');
  const newEntry = g.controller.childBySession('sess-new');
  assert.notEqual(oldEntry.id, newEntry.id, 'the two children need distinct keys');

  // The NEWER child finishes first — the case the FIFO release broke.
  g.controller.endSession({ id: 'sess-new', stopReason: 'completed' });

  assert.ok(g.controller.childBySession('sess-old'),
    'the still-running older child must survive');
  assert.ok(!g.controller.childBySession('sess-new'),
    'the finished child must be the one removed');
});

test('every terminal stopReason frees exactly one slot', async () => {
  for (const reason of ['completed', 'error', 'aborted', 'max-tokens', 'refusal']) {
    const { g, e1, e2, mk } = await twoLive();
    bind(g, e1.callId, 'a');
    bind(g, e2.callId, 'b');

    const left = g.controller.endSession({ id: 'a', stopReason: reason });
    assert.equal(left, 1, `stopReason=${reason} must free exactly one slot`);
    assert.equal(g.evaluate(mk(9)), undefined, `stopReason=${reason} must return capacity`);
  }
});

test('a BLOCKED dispatch never consumes or corrupts a slot', async () => {
  const { g, e1, e2 } = await twoLive();
  bind(g, e1.callId, 's1');
  bind(g, e2.callId, 's2');
  const before = g.controller.liveChildren('root-ev');

  const agent = makeAgent({ sessionId: 'root-ev', model: PARENT });
  const refused = g.evaluate(dispatchExec({
    agent, model: PARENT, description: 'Review the patch', prompt: 'Review it.'
  }));
  assert.ok(refused, 'the review gate must refuse a same-family reviewer');
  assert.match(String(refused), /cross-family/i);

  assert.equal(g.controller.liveChildren('root-ev'), before,
    'a refused dispatch must not change the live count');
  assert.equal(g.controller.childBySession('s1')?.sessionId, 's1',
    'the existing children must still be bound');
});

test('binding is idempotent and a conflicting id is refused', async () => {
  const { g, e1 } = await twoLive();
  const first = bind(g, e1.callId, 'sess-once');
  const again = g.controller.bindFromToolResult({ callId: e1.callId, subagentId: 'sess-once' });
  assert.equal(first.id, again.id, 're-binding the same session must be a no-op');

  // The same launch call cannot own two different sessions.
  const conflict = g.controller.bindFromToolResult({ callId: e1.callId, subagentId: 'sess-different' });
  assert.equal(conflict, null, 'a conflicting id must be refused, not overwritten');
  assert.equal(g.controller.childBySession('sess-once').sessionId, 'sess-once',
    'the original binding must survive the conflict');
});

test('a foreign start can never bind our slot, even when only one is unbound', async () => {
  // The scenario a reviewer constructed against the "single unbound child"
  // fallback: our child has been admitted but not yet bound, and a session that
  // does NOT belong to us reports `subagent/start` (a workflow agent, a
  // grandchild, a manual /subagent). Binding it would hand our slot's lifetime
  // to a stranger — and a later `end` for that stranger would free a slot our
  // own run still needs.
  const g = await makeGuard({ profile: 'default', statePath: null });
  const agent = makeAgent({ sessionId: 'root-one', model: PARENT });
  const e = dispatchExec({ agent, model: 'ag/gemini-4-argon', description: 'W', prompt: 'Implement.' });
  assert.equal(g.evaluate(e), undefined, 'the launch is admitted and holds a slot');

  // Exactly ONE child is unbound — the old fallback would have bound here.
  const foreign = g.controller.bindSessionStart({ id: 'foreign-session' });
  assert.equal(foreign, null,
    'an unmatched start must be refused even when a single unbound child exists');
  assert.ok(!g.controller.childBySession('foreign-session'), 'the foreign session was not bound');
  assert.equal(g.controller.liveChildren('root-one'), 1, 'our slot is still held by us');

  // The foreign run ending must not touch our slot.
  g.controller.endSession({ id: 'foreign-session', stopReason: 'completed' });
  assert.equal(g.controller.liveChildren('root-one'), 1,
    'a foreign end must not release our slot');

  // Only the deterministic pair binds.
  const mine = g.controller.bindFromToolResult({ callId: e.callId, subagentId: 'mine-1' });
  assert.ok(mine, 'the callId + subagentId pair must bind');
  assert.equal(mine.sessionId, 'mine-1');
});

test('two unbound children with no callId cannot be guessed between', async () => {
  const { g } = await twoLive();
  const bound = g.controller.bindSessionStart({ id: 'mystery-session' });
  assert.equal(bound, null, 'no deterministic pair means no binding');
  assert.equal(g.controller.liveChildren('root-ev'), 2, 'both slots stay held');
});

test('an end that arrives BEFORE the binding still frees the slot', async () => {
  // A fast child can finish before its tool result is observed. Dropping that
  // end would hold the slot for the whole reaper TTL — the original bug again.
  const g = await makeGuard({ profile: 'default', statePath: null });
  const agent = makeAgent({ sessionId: 'root-early', model: PARENT });
  const e = dispatchExec({ agent, model: 'ag/gemini-4-argon', description: 'W', prompt: 'Implement.' });
  assert.equal(g.evaluate(e), undefined);

  // End arrives first, for a session nobody has bound yet.
  const early = g.controller.endSession({ id: 'fast-child', stopReason: 'completed' });
  assert.equal(early, 0, 'nothing to release yet, and nothing is guessed');
  assert.equal(g.controller.liveChildren('root-early'), 1, 'the slot is still held');

  // The tool result arrives and binds; the buffered end must now apply.
  g.controller.settleLaunch({ callId: e.callId, result: { isError: false, value: { kind: 'continuable', subagentId: 'fast-child' } } });

  assert.equal(g.controller.liveChildren('root-early'), 0,
    'the buffered end must release the slot once the binding exists');
});

test('a FAILED launch frees its slot immediately by callId', async () => {
  // The plugin reserves the slot before the tool body runs, so a launch that
  // errors (guard denial, preflight failure, host cap) would otherwise leak the
  // slot until the reaper.
  const g = await makeGuard({ profile: 'default', statePath: null });
  const agent = makeAgent({ sessionId: 'root-fail', model: PARENT });
  const e = dispatchExec({ agent, model: 'ag/gemini-4-argon', description: 'W', prompt: 'Implement.' });
  assert.equal(g.evaluate(e), undefined);
  assert.equal(g.controller.liveChildren('root-fail'), 1);

  const outcome = g.controller.settleLaunch({
    callId: e.callId,
    result: { isError: true, content: [{ type: 'text', text: 'Error: route preflight failed' }] }
  });
  assert.equal(outcome, 'released', 'a failed launch must release its own slot');
  assert.equal(g.controller.liveChildren('root-fail'), 0);
});

test('a foreground result with no child id leaves the slot alone', async () => {
  // A foreground run returns output but no subagentId. Nothing can be learned,
  // and the run may still be alive, so the slot must NOT be freed.
  const g = await makeGuard({ profile: 'default', statePath: null });
  const agent = makeAgent({ sessionId: 'root-fg', model: PARENT });
  const e = dispatchExec({ agent, model: 'ag/gemini-4-argon', description: 'W', prompt: 'Implement.', background: false });
  assert.equal(g.evaluate(e), undefined);

  const outcome = g.controller.settleLaunch({ callId: e.callId, result: { isError: false, value: { kind: 'output', output: 'done' } } });
  assert.equal(outcome, 'ignored', 'an unidentifiable success must not free the slot');
  assert.equal(g.controller.liveChildren('root-fg'), 1);
});

test('the real wrapped tool-result shape is understood', async () => {
  const { g } = await twoLive();
  // Exact nesting the host uses: the tool's return value lives under `value`.
  assert.equal(
    g.controller.extractSubagentId({
      isError: false,
      value: { kind: 'continuable', subagentId: 'abc-wrapped' },
      content: [{ type: 'text', text: 'started subagent abc-wrapped' }]
    }),
    'abc-wrapped'
  );
  // Text-only fallback still works when the value is not structured.
  assert.equal(
    g.controller.extractSubagentId({ isError: false, content: [{ type: 'text', text: 'started subagent 53e9bec4-1e97' }] }),
    '53e9bec4-1e97'
  );
});

test('an unknown session id releases nothing', async () => {
  const { g } = await twoLive();
  const before = g.controller.liveChildren('root-ev');
  const after = g.controller.endSession({ id: 'never-dispatched', stopReason: 'completed' });
  assert.equal(after, 0, 'an unknown id reports zero rather than guessing');
  assert.equal(g.controller.liveChildren('root-ev'), before,
    'an unknown id must not free somebody else\'s slot');
});

test('the tool result parser reads both the structured and text forms', async () => {
  const { g } = await twoLive();
  assert.equal(g.controller.extractSubagentId({ kind: 'continuable', subagentId: 'abc-1' }), 'abc-1');
  assert.equal(
    g.controller.extractSubagentId('started subagent 53e9bec4-1e97-4783-8b2b-e4b5e9940692'),
    '53e9bec4-1e97-4783-8b2b-e4b5e9940692'
  );
  assert.equal(g.controller.extractSubagentId({ kind: 'output', output: 'done' }), null,
    'an unrecognised shape must yield null, not a guess');
  assert.equal(g.controller.extractSubagentId(null), null);
});

test('handlers survive being called as bare function references', async () => {
  // The host registers listeners like `ctx.on('subagent/end', controller.endSession)`,
  // so `this` is undefined at call time. A version that used `this.release(...)`
  // threw TypeError here — and the suite did NOT catch it, because every other
  // test called `controller.endSession(...)` as a method.
  const g = await makeGuard({ profile: 'default', statePath: null });
  const agent = makeAgent({ sessionId: 'root-bare', model: PARENT });
  const e = dispatchExec({ agent, model: 'ag/gemini-4-argon', description: 'W', prompt: 'Implement.' });
  assert.equal(g.evaluate(e), undefined);

  const { endSession, release, bindSessionStart, bindFromToolResult, extractSubagentId } = g.controller;

  assert.doesNotThrow(() => bindFromToolResult({ callId: e.callId, subagentId: 'bare-1' }),
    'bindFromToolResult must be detached-safe');
  assert.doesNotThrow(() => bindSessionStart({ id: 'bare-1' }),
    'bindSessionStart must be detached-safe');
  let freed;
  assert.doesNotThrow(() => { freed = endSession({ id: 'bare-1', stopReason: 'completed' }); },
    'endSession must be detached-safe');
  assert.equal(freed, 0, 'the only child was released, so zero remain');
  assert.doesNotThrow(() => release('bare-1'), 'release must be detached-safe');
  assert.doesNotThrow(() => extractSubagentId(null), 'extractSubagentId must be detached-safe');
});

test('a DENIED dispatch cannot bind or free anybody\'s slot', async () => {
  // The host emits `tools/result` even for a guard denial
  // (dsh-tools/lib/index.js:3241-3258 wraps the reason as an error result).
  // If the plugin treated any tool result as "a child started", a denial would
  // bind a phantom session — and a later `end` for it could free a real slot.
  const { g } = await twoLive();
  const agent = makeAgent({ sessionId: 'root-ev', model: PARENT });

  // Refused by the cross-family gate, with a call id that was never reserved.
  const denied = g.evaluate(dispatchExec({
    agent, model: PARENT, description: 'Review the patch', prompt: 'Review it.',
    callId: 'call-that-was-denied'
  }));
  assert.ok(denied, 'the gate must refuse a same-family review');

  // A denial result is plain error text, so no id is extracted from it.
  assert.equal(g.controller.extractSubagentId(`Error: ${denied}`), null,
    'a denial result must not yield a child id');
  assert.equal(g.controller.extractSubagentId({ isError: true, content: [{ type: 'text', text: `Error: ${denied}` }] }), null,
    'a structured error result must not yield a child id');

  // Even if a caller tried to bind that call id, there is no reservation to bind.
  assert.equal(g.controller.bindFromToolResult({ callId: 'call-that-was-denied', subagentId: 'ghost' }), null,
    'a call id that was never admitted cannot be bound');
  assert.equal(g.controller.liveChildren('root-ev'), 2, 'both real slots survive the denial');
});

test('identity fields survive a persist/restore round trip', async () => {
  // Without this the restore path is useless for slot release: a restored child
  // has no callId (so a late tool result cannot settle it) and no sessionId (so
  // `sessions.list()` and `subagent/end` cannot match it), leaving the slot to
  // the TTL — the original bug across a restart.
  const { StateStore, snapshot, makeRestoredEntry } = await import(
    new URL('../v3/plugin/persistence.mjs', import.meta.url)
  );
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');

  const dir = mkdtempSync(join(tmpdir(), 'routing-state-'));
  const path = join(dir, 'state.json');
  try {
    const store = new StateStore(path, { debounceMs: 0 });
    store.save(snapshot({
      slots: new Map([['root-x', 1]]),
      children: [{
        id: 'root-x#1', startedAt: 1000, model: 'm', aborted: null,
        callId: 'call-abc', sessionId: 'sess-xyz', tool: 'subagent'
      }],
      now: 2000
    }));
    store.flush();

    const loaded = new StateStore(path).load();
    assert.ok(loaded, 'the state file must reload');
    const child = loaded.children[0];
    assert.equal(child.callId, 'call-abc', 'callId must survive the round trip');
    assert.equal(child.sessionId, 'sess-xyz', 'sessionId must survive the round trip');
    assert.equal(child.tool, 'subagent', 'the launch tool must survive too');

    const restored = makeRestoredEntry(child);
    assert.equal(restored.callId, 'call-abc');
    assert.equal(restored.sessionId, 'sess-xyz');
    assert.equal(restored.verified, false, 'a restored entry still starts unverified');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a restored child that the host cannot confirm stops blocking after the grace window', async () => {
  // The C10 defect: a crash left a child in the state file, the process died,
  // and the entry blocked the session for the full 120-minute ceiling because
  // nothing ever verified or released it.
  const { writeFileSync, mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');

  const dir = mkdtempSync(join(tmpdir(), 'routing-restore-'));
  const path = join(dir, 'state.json');
  try {
    // A state file from a dead process: two children, no session ids.
    writeFileSync(path, JSON.stringify({
      version: 1,
      savedAt: Date.now(),
      slots: [{ rootId: 'root-r', count: 2 }],
      reservations: [],
      children: [
        { id: 'root-r#1', startedAt: Date.now(), model: 'm', aborted: null },
        { id: 'root-r#2', startedAt: Date.now(), model: 'm', aborted: null }
      ],
      writes: [],
      reviews: []
    }));

    const g = await makeGuard({ profile: 'default', statePath: path });
    const agent = makeAgent({ sessionId: 'root-r', model: PARENT });
    const mk = (i) => dispatchExec({ agent, model: 'ag/gemini-4-argon', description: `W${i}`, prompt: `Implement ${i}.` });

    // Right after restore the entries DO block: a real child may still be alive.
    assert.ok(g.evaluate(mk(1)), 'a just-restored entry must block briefly');

    // Past the grace window they must not hold the session hostage.
    const later = Date.now() + 3 * 60 * 1000;
    const afterGrace = g.controller.liveChildren('root-r', later);
    assert.equal(afterGrace, 0,
      'an unverifiable restored child must stop counting after the grace window');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('verifyRestored drops entries the host says are gone, keeps the live ones', async () => {
  const { writeFileSync, mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');

  const dir = mkdtempSync(join(tmpdir(), 'routing-verify-'));
  const path = join(dir, 'state.json');
  try {
    writeFileSync(path, JSON.stringify({
      version: 1,
      savedAt: Date.now(),
      slots: [{ rootId: 'root-v', count: 1 }],
      reservations: [],
      children: [
        { id: 'root-v#1', startedAt: Date.now(), model: 'm', aborted: null, callId: 'c1', sessionId: 'alive-session' },
        { id: 'root-v#2', startedAt: Date.now(), model: 'm', aborted: null, callId: 'c2', sessionId: 'dead-session' }
      ],
      writes: [],
      reviews: []
    }));

    const g = await makeGuard({ profile: 'default', statePath: path });
    // The host reports real Session OBJECTS, not bare ids — that mismatch is
    // what made the original verifyRestored() never match anything.
    const result = g.controller.verifyRestored([{ id: 'alive-session' }]);

    assert.equal(result.dropped, 1, 'the dead session must be dropped');
    assert.ok(g.controller.childBySession('alive-session'), 'the live one must survive');
    assert.equal(g.controller.childBySession('alive-session').verified, true,
      'a confirmed session must be marked verified');
    assert.ok(!g.controller.childBySession('dead-session'), 'the dead one must be gone');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the grace window NEVER applies to a bound, still-running child', async () => {
  // The risk introduced by C10: if the grace window applied to live children,
  // a child running longer than 90 s would lose its slot and a second writer
  // could start on the same files. It must apply ONLY to restored entries that
  // could not be bound to a real session.
  const g = await makeGuard({ profile: 'default', statePath: null });
  const agent = makeAgent({ sessionId: 'root-live', model: PARENT });
  const e1 = dispatchExec({ agent, model: 'ag/gemini-4-argon', description: 'W1', prompt: 'Implement 1.' });
  const e2 = dispatchExec({ agent, model: 'ag/gemini-4-argon', description: 'W2', prompt: 'Implement 2.' });
  assert.equal(g.evaluate(e1), undefined);
  assert.equal(g.evaluate(e2), undefined);

  // Both bound the way production binds them.
  g.controller.bindFromToolResult({ callId: e1.callId, subagentId: 'live-1' });
  g.controller.bindFromToolResult({ callId: e2.callId, subagentId: 'live-2' });

  // Well past the 90 s grace, still inside the 120 min ceiling.
  for (const minutes of [10, 30, 60, 119]) {
    const at = Date.now() + minutes * 60 * 1000;
    assert.equal(g.controller.liveChildren('root-live', at), 2,
      `a bound child must still hold its slot at ${minutes} minutes`);
  }

  // Past the ceiling it finally expires — that limit is unchanged.
  assert.equal(g.controller.liveChildren('root-live', Date.now() + 121 * 60 * 1000), 0,
    'the 120-minute ceiling still applies');
});

test('grace is measured from RESTORE time, not from the child start time', async () => {
  // A reviewer measured the bug: a restored entry whose `startedAt` was ten
  // minutes old was released IMMEDIATELY at restart, with no grace at all —
  // because `now - startedAt > grace`. A child genuinely still running then
  // loses its slot before the host can confirm it, which permits a second
  // writer on the same files.
  const { writeFileSync, mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');

  const dir = mkdtempSync(join(tmpdir(), 'grace-restore-'));
  const path = join(dir, 'state.json');
  try {
    writeFileSync(path, JSON.stringify({
      version: 1,
      savedAt: Date.now(),
      slots: [{ rootId: 'root-g', count: 1 }],
      reservations: [],
      // Ten minutes old, unbound: exactly the case that broke.
      children: [{ id: 'root-g#1', startedAt: Date.now() - 10 * 60 * 1000, model: 'm', aborted: null }],
      writes: [],
      reviews: []
    }));

    const g = await makeGuard({ profile: 'default', statePath: path });
    assert.equal(g.controller.liveChildren('root-g'), 1,
      'a freshly restored entry must block immediately, whatever its age');

    // Still inside the grace, measured from restore.
    assert.equal(g.controller.liveChildren('root-g', Date.now() + 30 * 1000), 1,
      'the grace window must still be open 30 s after restore');

    // Past the grace, released.
    assert.equal(g.controller.liveChildren('root-g', Date.now() + 3 * 60 * 1000), 0,
      'after the grace window it must stop blocking');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('verifyRestored is reachable through the controller surface', async () => {
  // A reviewer found `verifyRestored` had no production caller, so a restored
  // child that WAS bound stayed unverified forever and blocked for 120 minutes.
  const g = await makeGuard({ profile: 'default', statePath: null });
  assert.equal(typeof g.controller.verifyRestored, 'function',
    'apply() must be able to reconcile restored entries against live sessions');
  assert.equal(typeof g.controller.recordStartupError, 'function',
    'a host that cannot list sessions must not take the plugin down');
});

test('two processes writing the SAME state file cannot erase each other', async () => {
  // Measured live: eight concurrent DSH sessions shared one state file, and a
  // root's write counter went 188 -> 42 — impossible for a monotone counter, so
  // one process had overwritten another's view. A lost slot means the cap
  // admits one more child than configured, i.e. two writers on one file.
  //
  // The fix is a merge on write, NOT a per-pid path: a pid changes every
  // restart, so per-pid partitioning would break restore entirely.
  const { StateStore, snapshot } = await import(
    new URL('../v3/plugin/persistence.mjs', import.meta.url)
  );
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');

  const dir = mkdtempSync(join(tmpdir(), 'routing-merge-'));
  const path = join(dir, 'state.json');
  try {
    // Process A owns root-A.
    const a = new StateStore(path, { debounceMs: 0 });
    a.save(snapshot({
      slots: new Map([['root-A', 1]]),
      children: [{ id: 'root-A#1', startedAt: 1000, model: 'm', aborted: null }],
      now: 1000
    }));
    a.flush();

    // Process B owns root-B and must NOT erase A's row.
    const b = new StateStore(path, { debounceMs: 0 });
    b.save(snapshot({
      slots: new Map([['root-B', 1]]),
      children: [{ id: 'root-B#1', startedAt: 2000, model: 'm', aborted: null }],
      now: 2000
    }));
    b.flush();

    const merged = new StateStore(path).load();
    const roots = (merged.children || []).map((c) => c.id.split('#')[0]).sort();
    assert.deepEqual(roots, ['root-A', 'root-B'],
      `both roots must survive the merge, got: ${JSON.stringify(roots)}`);
    const slotRoots = (merged.slots || []).map((s) => s.rootId).sort();
    assert.deepEqual(slotRoots, ['root-A', 'root-B'],
      'neither process may erase the other\'s slot');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a process CAN drop its own dead root without touching a foreign one', async () => {
  const { StateStore, snapshot } = await import(
    new URL('../v3/plugin/persistence.mjs', import.meta.url)
  );
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');

  const dir = mkdtempSync(join(tmpdir(), 'routing-drop-'));
  const path = join(dir, 'state.json');
  try {
    const seed = new StateStore(path, { debounceMs: 0 });
    seed.save(snapshot({
      slots: new Map([['root-own', 1], ['root-other', 1]]),
      children: [
        { id: 'root-own#1', startedAt: 1000, model: 'm', aborted: null },
        { id: 'root-other#1', startedAt: 1000, model: 'm', aborted: null }
      ],
      now: 1000
    }));
    seed.flush();

    // This process owns root-own only; it now has no children for it.
    const mine = new StateStore(path, { debounceMs: 0 });
    mine.save(snapshot({
      slots: new Map(),
      children: [],
      now: 3000
    }));
    mine.flush();

    const after = new StateStore(path).load();
    const ids = (after.children || []).map((c) => c.id);
    assert.ok(ids.includes('root-other#1'),
      'a foreign root must survive when this process drops its own');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('state written before a restart is found again after it', async () => {
  // The reason per-pid partitioning was reverted: the pid changes every
  // restart, so a pid-scoped file would be empty on the next boot and restore
  // would silently do nothing.
  const { StateStore, snapshot } = await import(
    new URL('../v3/plugin/persistence.mjs', import.meta.url)
  );
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');

  const dir = mkdtempSync(join(tmpdir(), 'routing-restart-'));
  const path = join(dir, 'state.json');
  try {
    const before = new StateStore(path, { debounceMs: 0 });
    before.save(snapshot({
      slots: new Map([['root-r', 1]]),
      children: [{ id: 'root-r#1', startedAt: Date.now(), model: 'm', aborted: null, sessionId: 'sess-r' }],
      now: Date.now()
    }));
    before.flush();

    // A "new process" opening the SAME path must see it.
    const afterRestart = new StateStore(path).load();
    assert.ok(afterRestart, 'the next process must find the state file');
    assert.equal(afterRestart.children?.[0]?.sessionId, 'sess-r',
      'the durable session id must still be there after a restart');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
