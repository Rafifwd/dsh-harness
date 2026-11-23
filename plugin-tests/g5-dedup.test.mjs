/**
 * G5 (narrowing) — counter dedup, idle prune, and a hash-checked merge.
 *
 * ## The measured problem
 *
 * A live guard state file held 73,213 `writes` entries across 43 distinct
 * sessions (max 3,220 for one session, median 1,448) — 5.8 MB of the same 43
 * rows, over and over. `_merge` appends this process's rows to the file's rows
 * on every flush, and nothing ever collapsed them, so the file grew with every
 * debounce window and every restart read all of it back.
 *
 * ## The trap in the fix
 *
 * Dropping rows is only safe for rows that cannot still matter. A `writes`
 * counter is the EVIDENCE a review gate uses: `classifyDispatch` only asks a
 * packet to be examined when `writesSince > 0`. Reset that counter to 0 and the
 * parent's own output becomes reviewable by its own family — the gate silently
 * lets a self-review through. So a prune must be told which roots are currently
 * active and must leave those rows exactly as they are, however old they look.
 *
 * ## Why a content hash
 *
 * `_merge` reads the file, combines, writes. Two processes finishing in the same
 * millisecond can both read the pre-write content and the later one erases the
 * earlier one's rows. The merge is not a transaction, but it can DETECT that the
 * file moved between its read and its write and merge again instead of
 * clobbering. That is what the SHA-256 below buys, and it is tested by rewriting
 * the file from inside the flush.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Imported directly, not through ROUTING_PLUGIN: these are new exports of one
// module, and the shim's export list belongs to another worker's packet.
const {
  StateStore, STATE_VERSION, snapshot, pruneSnapshot, dedupeCounters, COUNTER_IDLE_MS
} = await import(new URL('../v3/plugin/persistence.mjs', import.meta.url));

const T0 = 1_700_000_000_000;
const HOUR = 60 * 60 * 1000;

function tmpDir(prefix = 'g5dedup-') {
  return mkdtempSync(join(tmpdir(), prefix));
}

function statePathIn(dir) {
  return join(dir, 'guard-state.json');
}

/** A hand-built state file body, so a test controls every row. */
function stateWith({ writes = [], reviews = [], now = T0 } = {}) {
  return {
    version: STATE_VERSION,
    savedAt: now,
    slots: [],
    reservations: [],
    children: [],
    writes,
    reviews
  };
}

/** Root id of a counter row, tolerant of arity. */
const rootOf = (row) => (Array.isArray(row) ? row[0] : undefined);
/** Count of a counter row, tolerant of arity. */
const countOf = (row) => (Array.isArray(row) ? row[1] : undefined);
/** Timestamp of a 3-element counter row. */
const atOf = (row) => (Array.isArray(row) ? row[2] : undefined);

// --- dedupeCounters ----------------------------------------------------------

test('5,000 duplicate rows across 3 roots collapse to exactly 3, keeping the MAX', () => {
  const rows = [];
  for (let i = 0; i < 5000; i += 1) {
    // Same three roots, over and over, with a growing count. Timestamps are
    // mixed in so both arities are exercised by the same run.
    const root = `root-${i % 3}`;
    rows.push(i % 2 === 0 ? [root, i] : [root, i, T0 + i]);
  }

  const deduped = dedupeCounters(rows);

  assert.equal(deduped.length, 3, `expected one row per root, got ${deduped.length}`);
  const byRoot = new Map(deduped.map((row) => [rootOf(row), row]));
  assert.deepEqual([...byRoot.keys()].sort(), ['root-0', 'root-1', 'root-2']);

  // Max of each residue class over 0..4999.
  assert.equal(countOf(byRoot.get('root-0')), 4998, 'root-0 must carry the MAX count, not the last seen');
  assert.equal(countOf(byRoot.get('root-1')), 4999, 'root-1 must carry the MAX count');
  assert.equal(countOf(byRoot.get('root-2')), 4997, 'root-2 must carry the MAX count');
});

test('legacy 2-element and new 3-element rows coexist and both reduce correctly', () => {
  const deduped = dedupeCounters([
    ['root-a', 2],
    ['root-a', 5, T0 + 10],
    ['root-b', 1, T0 + 5],
    ['root-b', 9],
    ['root-c', 4]
  ]);

  assert.equal(deduped.length, 3);
  const byRoot = new Map(deduped.map((row) => [rootOf(row), row]));

  assert.equal(countOf(byRoot.get('root-a')), 5, 'the larger 3-element row wins on count');
  assert.equal(countOf(byRoot.get('root-b')), 9, 'the larger 2-element row wins on count');
  assert.equal(countOf(byRoot.get('root-c')), 4);

  // updatedAt survives where it existed, and is the MAX of the timestamps seen.
  assert.equal(atOf(byRoot.get('root-a')), T0 + 10, 'the newest timestamp must be kept');
});

test('dedupeCounters never throws and skips malformed rows', () => {
  assert.deepEqual(dedupeCounters([]), [], 'empty input must be empty output');
  assert.deepEqual(dedupeCounters(undefined), [], 'undefined must not throw');
  assert.deepEqual(dedupeCounters(null), [], 'null must not throw');

  const deduped = dedupeCounters([
    null,
    undefined,
    'root-x',
    {},
    ['root-missing-count'],
    ['root-bad-count', '3'],
    ['root-nan', Number.NaN],
    ['', 7],
    ['root-ok', 3]
  ]);
  assert.deepEqual(deduped, [['root-ok', 3]], `only the valid row may survive, got ${JSON.stringify(deduped)}`);
});

test('dedupeCounters does not mutate its input', () => {
  const rows = [['root-a', 1], ['root-a', 2]];
  dedupeCounters(rows);
  assert.deepEqual(rows, [['root-a', 1], ['root-a', 2]], 'the caller\'s array must be untouched');
});

// --- pruneSnapshot: idle drop and the active-session guarantee ---------------

test('a counter row older than 24 h is dropped, a newer one is kept', () => {
  const pruned = pruneSnapshot(stateWith({
    writes: [
      ['root-idle', 12, T0 - (25 * HOUR)],
      ['root-fresh', 4, T0 - HOUR]
    ],
    now: T0
  }), { now: T0 });

  const roots = pruned.writes.map(rootOf).sort();
  assert.deepEqual(roots, ['root-fresh'], `the idle row must be dropped, got ${JSON.stringify(roots)}`);
  assert.equal(countOf(pruned.writes[0]), 4, 'the kept row keeps its count');
});

test('the idle threshold is 24 h, not something tighter', () => {
  // 23 hours old is NOT idle. A tighter default would reset counters for a
  // session that is merely paused, which is the self-review hole again.
  const pruned = pruneSnapshot(stateWith({
    writes: [['root-23h', 6, T0 - (23 * HOUR)]],
    now: T0
  }), { now: T0 });
  assert.equal(pruned.writes.length, 1, `a 23-hour-old row must survive, got ${JSON.stringify(pruned.writes)}`);
  assert.equal(COUNTER_IDLE_MS, 24 * HOUR, 'the documented idle window is 24 hours');
});

test('AN ACTIVE SESSION\'S ROW IS NEVER DROPPED, however old it looks', () => {
  // The sharpest case in the packet. `writesSince > 0` is the only reason a
  // packet is examined at all; reset this counter and the parent may send its
  // own output to its own family for "review".
  const stale = T0 - (30 * 24 * HOUR);
  const pruned = pruneSnapshot(stateWith({
    writes: [
      ['root-active', 220, stale],
      ['root-dead', 41, stale]
    ],
    reviews: [['root-active', 3, stale]],
    now: T0
  }), { now: T0, activeRootIds: new Set(['root-active']) });

  const byRoot = new Map(pruned.writes.map((row) => [rootOf(row), row]));
  assert.ok(byRoot.has('root-active'),
    'dropping an ACTIVE session\'s write counter resets it to 0 and lets a self-review through');
  assert.equal(countOf(byRoot.get('root-active')), 220, 'the count must survive verbatim, not be reset');
  assert.equal(
    pruned.reviews.filter((row) => rootOf(row) === 'root-active').length, 1,
    'the active session\'s review counter must survive too'
  );

  // The inactive one is still allowed to go — this is a prune, not a no-op.
  assert.equal(byRoot.has('root-dead'), false, 'an inactive idle row is still dropped');
});

test('activeRootIds defaults to empty, so a caller that says nothing gets the prune', () => {
  const stale = T0 - (25 * HOUR);
  const pruned = pruneSnapshot(stateWith({ writes: [['root-x', 5, stale]], now: T0 }), { now: T0 });
  assert.deepEqual(pruned.writes, [], 'the documented default drops idle rows');
});

test('pruneSnapshot dedupes writes and reviews, not just filters them', () => {
  const pruned = pruneSnapshot(stateWith({
    writes: [['root-a', 1, T0], ['root-a', 2, T0], ['root-a', 3, T0]],
    reviews: [['root-a', 1, T0], ['root-a', 4, T0]],
    now: T0
  }), { now: T0 });

  assert.equal(pruned.writes.length, 1, `writes must collapse to one row, got ${JSON.stringify(pruned.writes)}`);
  assert.equal(countOf(pruned.writes[0]), 3);
  assert.equal(pruned.reviews.length, 1, 'reviews must collapse too');
  assert.equal(countOf(pruned.reviews[0]), 4);
});

test('pruneSnapshot output round-trips through JSON', () => {
  const pruned = pruneSnapshot(stateWith({
    writes: [['root-a', 3, T0], ['root-b', 1, T0 - (25 * HOUR)]],
    reviews: [['root-a', 2, T0]],
    now: T0
  }), { now: T0, activeRootIds: new Set() });

  const back = JSON.parse(JSON.stringify(pruned));
  assert.deepEqual(back, pruned, 'the pruned state must be plain JSON data, not class instances');
  assert.deepEqual(back.writes, pruned.writes);
});

test('the REAL case: 73,213 rows across 43 sessions serializes to at most 43 rows', () => {
  // The measured file: writes entries 73,213, distinct sessions 43, max 3,220
  // for one session, median 1,448. Rebuilt here at the measured shape.
  const ROOTS = 43;
  const rows = [];
  for (let i = 0; i < 73213; i += 1) {
    const root = `8b60269c-55b0-4837-b26e-cbd74dc9a8d${String(i % ROOTS).padStart(2, '0')}`;
    rows.push([root, 1 + (i % 3220), T0 + i]);
  }

  const pruned = pruneSnapshot(stateWith({ writes: rows, now: T0 }), { now: T0 });
  const serialized = JSON.parse(JSON.stringify(pruned));

  assert.ok(
    serialized.writes.length <= ROOTS,
    `43 sessions must serialize to at most 43 rows, got ${serialized.writes.length}`
  );
  assert.equal(serialized.writes.length, ROOTS, 'every root must still be represented');
  // The MAX count per session is what makes the counter monotone; losing it
  // would be the same reset the active-session test guards.
  const maxOverall = Math.max(...serialized.writes.map(countOf));
  assert.equal(maxOverall, 3220, 'the largest count seen for a session must be preserved');
});

// --- Hash-checked concurrency -------------------------------------------------

test('SHA-256: a foreign write between merge and commit is not clobbered', () => {
  const dir = tmpDir();
  const path = statePathIn(dir);
  try {
    const store = new StateStore(path, { debounceMs: 0 });
    store.save(snapshot({ writesByRoot: new Map([['root-mine', 4]]), now: T0 }));

    // Another process rewrites the file after our merge read it and before our
    // write lands. Without the hash check, this write is simply lost.
    let injected = false;
    store._beforeCommit = () => {
      if (injected) return;
      injected = true;
      writeFileSync(path, JSON.stringify(stateWith({
        writes: [['root-other', 7, T0]],
        now: T0
      }), null, 2));
    };

    assert.equal(store.flush(), true, 'flush must succeed');

    const finalText = readFileSync(path, 'utf8');
    const final = JSON.parse(finalText);
    const roots = final.writes.map(rootOf).sort();
    assert.deepEqual(
      roots, ['root-mine', 'root-other'],
      `both processes' rows must survive, got ${JSON.stringify(roots)} — the race ate one`
    );

    const expected = createHash('sha256').update(finalText).digest('hex');
    assert.equal(store._lastHash, expected,
      'the exposed hash must describe the content actually on disk');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the hash is exposed and changes with the content', () => {
  const dir = tmpDir();
  const path = statePathIn(dir);
  try {
    const store = new StateStore(path, { debounceMs: 0 });
    store.save(snapshot({ writesByRoot: new Map([['root-a', 1]]), now: T0 }));
    store.flush();
    const first = store._lastHash;
    assert.match(String(first), /^[0-9a-f]{64}$/, 'the hash must be a sha256 hex digest');
    assert.equal(first, createHash('sha256').update(readFileSync(path, 'utf8')).digest('hex'));

    store.save(snapshot({ writesByRoot: new Map([['root-a', 2]]), now: T0 + 1 }));
    store.flush();
    assert.notEqual(store._lastHash, first, 'a different file must produce a different hash');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('flush on a VANISHED file must not throw', () => {
  const dir = tmpDir();
  const path = statePathIn(dir);
  try {
    const store = new StateStore(path, { debounceMs: 0 });
    store.save(snapshot({ writesByRoot: new Map([['root-gone', 2]]), now: T0 }));
    store.flush();

    // Something removed the file between the save and the next flush.
    unlinkSync(path);
    store.save(snapshot({ writesByRoot: new Map([['root-gone', 3]]), now: T0 + 1 }));
    let result;
    assert.doesNotThrow(() => { result = store.flush(); }, 'a deleted file must not crash the flush');
    assert.equal(result, true, 'the flush must recreate the file');

    const after = JSON.parse(readFileSync(path, 'utf8'));
    assert.equal(countOf(after.writes[0]), 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a file that vanishes DURING the merge still writes cleanly', () => {
  const dir = tmpDir();
  const path = statePathIn(dir);
  try {
    const store = new StateStore(path, { debounceMs: 0 });
    store.save(snapshot({ writesByRoot: new Map([['root-a', 1]]), now: T0 }));
    store.flush();

    store.save(snapshot({ writesByRoot: new Map([['root-a', 5]]), now: T0 + 1 }));
    store._beforeCommit = () => {
      try { unlinkSync(path); } catch {}
    };
    assert.equal(store.flush(), true, 'a mid-flight unlink must not fail the write');
    const after = JSON.parse(readFileSync(path, 'utf8'));
    assert.equal(countOf(after.writes[0]), 5);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('flush on a file rewritten every attempt stops retrying instead of looping', () => {
  const dir = tmpDir();
  const path = statePathIn(dir);
  try {
    const store = new StateStore(path, { debounceMs: 0 });
    store.save(snapshot({ writesByRoot: new Map([['root-mine', 1]]), now: T0 }));

    // A pathological peer that rewrites on every commit attempt. The retry must
    // be BOUNDED, otherwise a busy peer turns one flush into a spin.
    let commits = 0;
    store._beforeCommit = () => {
      commits += 1;
      writeFileSync(path, JSON.stringify(stateWith({
        writes: [['root-peer', commits, T0]],
        now: T0
      }), null, 2));
    };

    assert.equal(store.flush(), true, 'a bounded retry must still commit');
    assert.ok(commits <= 4, `the retry must be bounded, saw ${commits} commit attempts`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the merge does not dedupe away a foreign root\'s row', () => {
  const dir = tmpDir();
  const path = statePathIn(dir);
  try {
    const mine = new StateStore(path, { debounceMs: 0 });
    const foreign = new StateStore(path, { debounceMs: 0 });

    foreign.save(snapshot({ writesByRoot: new Map([['root-foreign', 2]]), now: T0 }));
    foreign.flush();

    mine.save(snapshot({ writesByRoot: new Map([['root-mine', 1]]), now: T0 + 1 }));
    mine.flush();

    const after = JSON.parse(readFileSync(path, 'utf8'));
    const byRoot = new Map(after.writes.map((row) => [rootOf(row), row]));
    assert.equal(countOf(byRoot.get('root-foreign')), 2, 'the foreign counter must survive the merge');
    assert.equal(countOf(byRoot.get('root-mine')), 1);
    assert.equal(after.writes.length, 2, `one row per root, got ${JSON.stringify(after.writes)}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * The merge is where the REAL backlog gets collapsed.
 *
 * `dedupeCounters` on its own is well covered, but the measured problem is not
 * an in-memory array: it is a 5.8 MB file on disk holding 73,213 `writes` rows
 * for 43 sessions, written by many earlier processes. Nothing in the suite
 * proved that a merge against such a file actually collapses it — so a
 * regression that dropped the dedupe from `_merge` would leave every test green
 * while the operator's state file grew forever.
 *
 * This simulates exactly that file: a FOREIGN root (one this process does not
 * own, so it can only arrive from disk) repeated many times, then asserts the
 * merge reduces it to one row carrying the MAXIMUM count.
 */
test('the merge collapses a legacy bloated file for a foreign root', () => {
  const dir = tmpDir();
  const path = statePathIn(dir);
  try {
    const DUPLICATES = 3_000;
    const legacy = {
      version: STATE_VERSION,
      savedAt: T0,
      slots: [],
      reservations: [],
      children: [],
      // Counts vary on purpose: the surviving value must be the MAX, not the
      // first or the last row, so a broken comparator is visible.
      writes: Array.from({ length: DUPLICATES }, (_, i) => ['root-foreign', 1 + (i % 7)]),
      reviews: Array.from({ length: DUPLICATES }, () => ['root-foreign-reviewed', 3])
    };
    writeFileSync(path, JSON.stringify(legacy));

    const store = new StateStore(path, { debounceMs: 0 });
    store.save(snapshot({ writesByRoot: new Map([['root-mine', 2]]), now: T0 + 1 }));
    assert.equal(store.flush(), true, 'the merge must commit');

    const after = JSON.parse(readFileSync(path, 'utf8'));
    const writesByRoot = new Map(after.writes.map((row) => [rootOf(row), row]));
    const reviewsByRoot = new Map(after.reviews.map((row) => [rootOf(row), row]));

    // The merge preserves the row SHAPE it merged: `dedupeCounters` keeps a
    // 2-element row 2-element rather than inventing an `updatedAt` it never
    // measured. A legacy file therefore stays legacy-shaped, which is what the
    // restore path consumes. Asserting the count is the meaningful check.
    assert.equal(countOf(writesByRoot.get('root-foreign')), 7,
      'the collapsed row keeps the MAXIMUM count, not the first or last');
    assert.equal(countOf(writesByRoot.get('root-mine')), 2, 'the own counter survives');
    assert.equal(after.writes.length, 2,
      `3,000 duplicate rows must collapse to one per root, got ${after.writes.length}`);
    assert.equal(after.reviews.length, 1,
      `3,000 duplicate review rows must collapse to one, got ${after.reviews.length}`);
    // The whole point: the file must not keep the backlog.
    assert.ok(after.writes.length < DUPLICATES / 100,
      'the merge must reduce the backlog, not preserve it');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * The restore path must not drop a nonzero counter just because it looks idle.
 *
 * An independent cross-family review found this hole in the FIRST version of
 * this packet. `pruneSnapshot` drops a counter row idle for more than 24 h, and
 * `restore()` passed no `activeRootIds`, so protection depended on a slot or
 * child surviving its own TTL. Crash, restart a day later, no surviving
 * children -> the parent's `writesByRoot` row is gone -> `writesSince` reads 0 ->
 * `classifyDispatch` rule 3 sees "the parent produced nothing" -> the parent's
 * own output becomes reviewable by its own family.
 *
 * That is precisely what the idle window exists to prevent, reachable by restart
 * timing alone. The controller now marks every nonzero counter live before
 * pruning, and this test pins the decision at the prune boundary it depends on.
 */
test('a nonzero counter survives the idle window when its root is marked live', () => {
  const now = T0;
  const ANCIENT = T0 - 48 * HOUR;
  const data = {
    version: STATE_VERSION,
    savedAt: ANCIENT,
    slots: [],
    reservations: [],
    children: [],
    writes: [
      ['root-with-work', 7, ANCIENT],   // un-reviewed work: must survive
      ['root-idle-zero', 0, ANCIENT]    // nothing to lose: may be pruned
    ],
    reviews: []
  };

  // What the controller now does: collect roots with count > 0 from the FILE.
  const liveRoots = new Set(
    data.writes.filter((row) => Array.isArray(row) && row[1] > 0).map((row) => String(row[0]))
  );
  assert.deepEqual([...liveRoots], ['root-with-work'], 'only the nonzero root is protected');

  const pruned = pruneSnapshot(data, { now, activeRootIds: liveRoots });
  const byRoot = new Map(pruned.writes.map((row) => [row[0], row]));
  assert.equal(countOf(byRoot.get('root-with-work')), 7,
    'un-reviewed work must survive a restart after the idle window');
  assert.equal(byRoot.has('root-idle-zero'), false, 'a zero counter carries no evidence and may go');
});

test('without protection, the same ancient nonzero row IS dropped (the hole)', () => {
  const ANCIENT = T0 - 48 * HOUR;
  const data = {
    version: STATE_VERSION,
    savedAt: ANCIENT,
    slots: [], reservations: [], children: [],
    writes: [['root-with-work', 7, ANCIENT]],
    reviews: []
  };
  // The old behaviour, kept as an executable statement of what the fix prevents.
  const unprotected = pruneSnapshot(data, { now: T0 });
  assert.deepEqual(unprotected.writes, [],
    'this is the defect: an unprotected prune silently zeroes un-reviewed work');
});
