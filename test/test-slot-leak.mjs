/**
 * Slot-leak regression tests.
 *
 * ## The bug these lock down
 *
 * `subagent` on this machine runs FOREGROUND (`backgroundMode: one-shot`), so
 * `settleForegroundRun` returns `{ kind: 'foreground', runId, output }` and NO
 * `subagentId`. The guard therefore never binds a child session id for the two
 * identities it has:
 *
 *   - `subagent/start` carries `{ runId, provider, id }` and no callId, so
 *     `bindSessionStart` refuses to guess (correct: guessing frees the WRONG
 *     child under concurrency);
 *   - `settleLaunch` only recognises `subagentId` / `started subagent <id>`, so
 *     a foreground result settles nothing.
 *
 * The slot is reserved at admission, the child finishes, `subagent/end` arrives
 * for an unbound session, gets buffered into `endedSessions` — and is never
 * drained, because the bind it is waiting for can never happen. The slot then
 * holds for the full 120-minute wall clock. Measured live: two finished
 * children blocked their parent session for 2 hours, with `list_agents` and
 * `job_list` both reporting zero.
 *
 * The fix must release the slot on a FOREGROUND result once the run has
 * completed, while continuing to hold it for a continuable result whose id is
 * genuinely unknown (that child may still be working).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { delegationController, RoutingState } from '../index.js';

const HIVE = 'hive/deepseek-ai/deepseek-v4.1-flash-1017';
const GLM = 'hive/zai-org/glm-5.3-flash';

/** A root agent with a native session id: the guard keys every slot on it. */
const rootAgent = (id = 'root-session') => ({
  session: { id, header: { origin: 'user' } },
  options: { model: HIVE }
});

/** A workspace-declaring dispatch packet that satisfies the shape guard. */
const packet = (callId) => ({
  callId,
  name: 'subagent',
  arguments: {
    description: 'Read the fixtures and report findings',
    provider: 'nine-router',
    model: GLM,
    prompt: '@workspace:demo\nRead the fixtures and report findings'
  },
  agent: rootAgent()
});

function harness() {
  const tools = { guard(fn) { this.fn = fn; return () => {}; } };
  const sessions = { get: () => undefined, list: () => [] };
  const dc = delegationController(tools, sessions, new RoutingState('balanced', null));
  return { dc, fire: (exec) => tools.fn(exec) };
}

test('foreground launch: a completed run frees its slot instead of holding 120 minutes', () => {
  const { dc, fire } = harness();

  assert.equal(fire(packet('call-1')), undefined, 'first dispatch is admitted');
  assert.equal(dc.activeCount('root-session'), 1, 'the slot is reserved at admission');

  // Exactly what the host hands the guard for a foreground `subagent` call:
  // a completed result with an output and no subagentId.
  const settled = dc.settleLaunch({
    callId: 'call-1',
    result: { isError: false, kind: 'foreground', runId: 'run-1', output: 'the report' }
  });

  assert.equal(settled, 'released', 'a finished foreground run must release its own slot');
  assert.equal(dc.activeCount('root-session'), 0, 'the slot is free again');
});

test('foreground launch: a second dispatch is admitted after the first one settled', () => {
  const { dc, fire } = harness();

  fire(packet('call-1'));
  dc.settleLaunch({
    callId: 'call-1',
    result: { isError: false, kind: 'foreground', runId: 'run-1', output: 'the report' }
  });
  fire(packet('call-2'));

  assert.equal(dc.activeCount('root-session'), 1, 'only the live child is counted');
});

test('continuable launch with no id is still HELD (an unknown child may be working)', () => {
  const { dc, fire } = harness();

  fire(packet('call-1'));
  const settled = dc.settleLaunch({
    callId: 'call-1',
    result: { isError: false, kind: 'continuable' }
  });

  assert.equal(settled, 'ignored', 'no id means no proof the child ended');
  assert.equal(dc.activeCount('root-session'), 1, 'the slot must stay held');
});

test('an error result still releases the slot', () => {
  const { dc, fire } = harness();

  fire(packet('call-1'));
  const settled = dc.settleLaunch({ callId: 'call-1', result: { isError: true } });

  assert.equal(settled, 'released');
  assert.equal(dc.activeCount('root-session'), 0);
});

test('two leaked foreground children cannot exhaust a cap of two', () => {
  const { dc, fire } = harness();

  fire(packet('call-a'));
  fire(packet('call-b'));
  assert.equal(dc.activeCount('root-session'), 2, 'both slots are held while running');

  // Both finish. Before the fix this is where the session locked itself for
  // two hours while `list_agents` reported nothing running.
  dc.settleLaunch({ callId: 'call-a', result: { isError: false, kind: 'foreground', output: 'a' } });
  dc.settleLaunch({ callId: 'call-b', result: { isError: false, kind: 'foreground', output: 'b' } });

  assert.equal(dc.activeCount('root-session'), 0, 'both slots are released');
  assert.equal(fire(packet('call-c')), undefined, 'a fresh dispatch is admitted again');
});

// ---------------------------------------------------------------------------
// State-file growth: `reservations` must not accumulate duplicates on merge.
//
// Measured on the live install: 16,049 rows for 123 unique keys, a 1.4 MB file
// rewritten on every guard evaluation. The cause is the cross-process merge,
// which appends this process's rows to every FOREIGN row already on disk and
// never collapses them; `writes`/`reviews` go through `dedupeCounters`, but
// `reservations` did not.

import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StateStore } from '../v3/plugin/persistence.mjs';

test('a merged state file collapses duplicate reservations instead of growing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'routing-resv-'));
  const path = join(dir, 'state.json');
  try {
    // A peer process landed the same reservation keys many times over.
    const dupes = [];
    for (let i = 0; i < 50; i += 1) dupes.push({ key: 'other-root|1', at: 1000 });

    writeFileSync(path, JSON.stringify({
      version: 1,
      savedAt: 1000,
      slots: [], children: [],
      reservations: dupes,
      writes: [], reviews: []
    }));

    // This process flushes its own snapshot; the merge keeps foreign rows.
    const store = new StateStore(path);
    store.save({ version: 1, savedAt: 2000, slots: [], children: [], reservations: [{ key: 'mine|1', at: 2000 }], writes: [], reviews: [] });
    store.flush();

    const after = JSON.parse(readFileSync(path, 'utf8'));
    const keys = after.reservations.map((row) => row.key);
    assert.equal(new Set(keys).size, keys.length, `duplicate reservation keys survived: ${keys.length} rows, ${new Set(keys).size} unique`);
    assert.ok(keys.includes('mine|1'), 'this process\'s own reservation is kept');
    assert.ok(keys.includes('other-root|1'), 'the foreign reservation is still carried, once');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// B1: a FOREGROUND review that completed must close the parent's work cycle.
//
// `settleLaunch` released the slot but never ran the review-completion block
// that `endSession` runs (`child.isReview` -> decrement pendingReviews, reset
// writesByRoot). A foreground child is never bound to a session id, so
// `subagent/end` can only buffer it — meaning the block was unreachable for
// every review on this machine. Measured: writesSince stayed 1 after the
// review settled, so the parent's own output stayed "unreviewed" forever.

test('B1: a completed foreground REVIEW closes the work cycle', () => {
  const { dc, fire } = harness();

  // The parent has produced something worth reviewing.
  fire({
    callId: 'w1', name: 'write', arguments: { file_path: '/tmp/x' }, agent: rootAgent()
  });
  assert.equal(dc.writesSince('root-session'), 1, 'the write is counted');

  const refused = fire(packet('call-review'));
  assert.equal(refused, undefined, 'a cross-family review is admitted');
  assert.equal(dc.writesSince('root-session'), 1, 'still unreviewed while it runs');

  dc.settleLaunch({
    callId: 'call-review',
    result: { isError: false, kind: 'foreground', runId: 'run-1', output: 'the report' }
  });

  assert.equal(dc.writesSince('root-session'), 0,
    'a completed review closes the cycle; writesSince must return to 0');
});

test('B1: a review that ERRORED must NOT close the work cycle', () => {
  const { dc, fire } = harness();

  fire({ callId: 'w1', name: 'write', arguments: { file_path: '/tmp/x' }, agent: rootAgent() });
  fire(packet('call-review'));
  dc.settleLaunch({ callId: 'call-review', result: { isError: true } });

  assert.equal(dc.writesSince('root-session'), 1,
    'a failed review leaves the evidence intact — the work is still unreviewed');
});

test('B1: a completed foreground WORKER must NOT close the cycle', () => {
  const { dc, fire } = harness();

  fire({ callId: 'w1', name: 'write', arguments: { file_path: '/tmp/x' }, agent: rootAgent() });
  // A plain worker packet, not classified as a review.
  fire({
    callId: 'call-worker',
    name: 'subagent',
    agent: rootAgent(),
    arguments: {
      description: 'Implement the parser module',
      provider: 'nine-router',
      model: GLM,
      prompt: '@workspace:demo\nImplement the parser module and report back'
    }
  });
  dc.settleLaunch({
    callId: 'call-worker',
    result: { isError: false, kind: 'foreground', output: 'done' }
  });

  assert.equal(dc.writesSince('root-session'), 1,
    'only a REVIEW closes the cycle; a worker finishing must not');
});

// ---------------------------------------------------------------------------
// B2: `_merge()` must not resurrect state this process has released.
//
// `rootOf` splits on `#`, but reservation keys are `${root}|${seq}`. So
// `keepForeign` never recognised this process's own reservations and wrote
// every released one straight back to disk. Same class of bug for a root that
// has just released its last child with no writes/reviews to keep it in `mine`.

test('B2: a released reservation is not resurrected on flush', () => {
  const dir = mkdtempSync(join(tmpdir(), 'routing-resv2-'));
  const path = join(dir, 'state.json');
  try {
    // A peer left a reservation that THIS process has already released.
    writeFileSync(path, JSON.stringify({
      version: 1, savedAt: 1000, slots: [], children: [],
      reservations: [{ key: 'rootA|1', at: 1000 }], writes: [], reviews: []
    }));

    const store = new StateStore(path);
    // This process holds only `rootA|2`; `rootA|1` was released and must stay gone.
    store.save({
      version: 1, savedAt: 2000, slots: [], children: [],
      reservations: [{ key: 'rootA|2', at: 2000 }], writes: [], reviews: []
    });
    store.flush();

    const after = JSON.parse(readFileSync(path, 'utf8'));
    const keys = after.reservations.map((r) => r.key);
    assert.ok(!keys.includes('rootA|1'),
      `released reservation came back from disk: ${JSON.stringify(keys)}`);
    assert.ok(keys.includes('rootA|2'), 'the live reservation is kept');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('B2: a released slot and child are not resurrected on flush', () => {
  const dir = mkdtempSync(join(tmpdir(), 'routing-resv3-'));
  const path = join(dir, 'state.json');
  try {
    // A peer's view still shows rootB holding a child and a slot.
    writeFileSync(path, JSON.stringify({
      version: 1, savedAt: 1000,
      slots: [{ rootId: 'rootB', count: 1 }],
      children: [{ id: 'rootB#1', startedAt: 1000, model: GLM, aborted: null, callId: 'c', sessionId: null, tool: 'subagent' }],
      reservations: [{ key: 'rootB|1', at: 1000 }], writes: [], reviews: []
    }));

    // This process released rootB's last child, so rootB appears in NONE of the
    // per-state arrays. Ownership therefore has to be stated explicitly: a root
    // this process owns stays owned for the life of the process, otherwise every
    // release would look like "rootB is somebody else's" and its rows would come
    // straight back from disk.
    const store = new StateStore(path);
    store.save({
      version: 1, savedAt: 2000,
      slots: [], children: [], reservations: [],
      writes: [], reviews: [],
      roots: ['rootB']
    });
    store.flush();

    const after = JSON.parse(readFileSync(path, 'utf8'));
    assert.deepEqual(after.children ?? [], [], `released child resurrected: ${JSON.stringify(after.children)}`);
    assert.deepEqual(after.slots ?? [], [], `released slot resurrected: ${JSON.stringify(after.slots)}`);
    assert.deepEqual(after.reservations ?? [], [], `released reservation resurrected: ${JSON.stringify(after.reservations)}`);

    // A root this process does NOT own must still be carried over untouched.
    const peer = JSON.parse(readFileSync(path, 'utf8'));
    peer.slots = [{ rootId: 'rootC', count: 1 }];
    peer.children = [{ id: 'rootC#1', startedAt: 1, model: GLM, aborted: null, callId: 'x', sessionId: null, tool: 'subagent' }];
    writeFileSync(path, JSON.stringify(peer));
    const store2 = new StateStore(path);
    store2.save({ version: 1, savedAt: 3000, slots: [], children: [], reservations: [], writes: [], reviews: [], roots: ['rootB'] });
    store2.flush();
    const after2 = JSON.parse(readFileSync(path, 'utf8'));
    assert.equal((after2.children ?? []).length, 1, 'a genuinely foreign child is preserved');
    assert.equal((after2.children ?? [])[0].id, 'rootC#1');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
