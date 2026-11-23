/**
 * G5 — guard state survives a restart without ever becoming a way to bypass a
 * guard.
 *
 * The chaos case is the one that matters: the process is killed while two
 * children are active, then restarted. After the restart the cap must still
 * hold and a double write must remain impossible.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPlugin } from './harness.mjs';

const mod = await loadPlugin();
const {
  StateStore, STATE_VERSION, snapshot, pruneSnapshot,
  restoredCapacity, verifyRestored, makeRestoredEntry, defaultStatePath
} = mod;

const T0 = 1_700_000_000_000;

async function tmpState() {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'g5-')));
  return join(dir, 'guard-state.json');
}

test('a snapshot round-trips through the store', async () => {
  const path = await tmpState();
  const store = new StateStore(path, { debounceMs: 0 });
  const slots = new Map([['root-a', 2]]);
  const reservedAt = new Map([['root-a|1', T0]]);
  const children = [{ id: 'c1', startedAt: T0, model: 'hive/x' }];

  store.save(snapshot({ slots, reservedAt, children, now: T0 }));
  store.flush();

  const raw = JSON.parse(await readFile(path, 'utf8'));
  assert.equal(raw.version, STATE_VERSION);
  assert.deepEqual(raw.slots, [{ rootId: 'root-a', count: 2 }]);
  assert.equal(raw.children[0].id, 'c1');
});

test('a corrupt file yields null instead of taking the plugin down', async () => {
  const path = await tmpState();
  await writeFile(path, '{ this is not json');
  const store = new StateStore(path, { debounceMs: 0 });
  assert.equal(store.load(), null, 'a corrupt file must not throw');
});

test('a wrong-version file is discarded, not misread', async () => {
  const path = await tmpState();
  await writeFile(path, JSON.stringify({ version: 99, slots: 'garbage' }));
  const store = new StateStore(path, { debounceMs: 0 });
  assert.equal(store.load(), null);
});

test('writing is atomic: no temp file is left behind', async () => {
  const path = await tmpState();
  const store = new StateStore(path, { debounceMs: 0 });
  store.save(snapshot({ now: T0 }));
  store.flush();
  const { readdir } = await import('node:fs/promises');
  const { dirname, basename } = await import('node:path');
  const files = await readdir(dirname(path));
  const litter = files.filter((f) => f.includes(basename(path)) && f.endsWith('.tmp'));
  assert.deepEqual(litter, [], 'an interrupted write must not leave a temp file visible');
});

test('a read-only location degrades to no persistence, not a crash', async () => {
  // Point the store at a path under a file, so mkdir fails.
  const path = join('/proc/self/cmdline', 'nested', 'state.json');
  const store = new StateStore(path, { debounceMs: 0 });
  store.save(snapshot({ now: T0 }));
  assert.equal(store.flush(), false, 'flush must report failure rather than throw');
  assert.ok(store.lastError, 'the failure must be inspectable');
});

// --- The chaos case ----------------------------------------------------------

test('CHAOS: killed with two children active, the cap still holds after restart', async () => {
  const path = await tmpState();

  // --- run 1: two children dispatched ---
  const store1 = new StateStore(path, { debounceMs: 0 });
  store1.save(snapshot({
    slots: new Map([['root-a', 2]]),
    children: [
      { id: 'child-1', startedAt: T0, model: 'hive/x' },
      { id: 'child-2', startedAt: T0, model: 'hive/x' }
    ],
    writesByRoot: new Map([['root-a', 3]]),
    now: T0
  }));
  store1.flush();
  // process dies here — no cleanup, no release

  // --- run 2: fresh process, same file ---
  const store2 = new StateStore(path, { debounceMs: 0 });
  const loaded = store2.load();
  const pruned = pruneSnapshot(loaded, { now: T0 + 1000 });
  const restored = {
    ...pruned,
    children: pruned.children.map((c) => makeRestoredEntry(c))
  };

  const capacity = restoredCapacity({ restored, maxActiveChildren: 2 });
  assert.equal(capacity.occupied, 2, 'both children must still be counted');
  assert.equal(restored.children.every((c) => c.verified === false), true,
    'nothing is verified until the host confirms it');

  // The cap must block the next dispatch regardless of verification.
  assert.equal(capacity.available, 0,
    'a restart must not silently free the slots it forgot about');

  // The write evidence also survives, so review detection still works.
  assert.deepEqual(pruned.writes, [['root-a', 3]]);
});

test('CHAOS: a restored child that the host does NOT confirm still blocks', async () => {
  const restored = {
    children: [makeRestoredEntry({ id: 'ghost', startedAt: T0 })]
  };
  // The host reports an empty session list: the child is gone from the daemon.
  const verified = verifyRestored(restored, []);
  assert.equal(verified.children[0].verified, false);
  const capacity = restoredCapacity({ restored: verified, maxActiveChildren: 2 });
  assert.equal(capacity.available, 1, 'an unverified entry still occupies a slot');
  assert.equal(capacity.unverified, 1, 'the caller must know it is unverified');
});

test('a restored child the host DOES confirm is verified', () => {
  const restored = { children: [makeRestoredEntry({ id: 'child-1', startedAt: T0 })] };
  const verified = verifyRestored(restored, ['child-1', 'other']);
  assert.equal(verified.children[0].verified, true);
});

test('stale reservations are pruned so a crash cannot deadlock the session', async () => {
  const stale = snapshot({
    slots: new Map([['root-a', 1]]),
    reservedAt: new Map([['root-a|1', T0]]),
    now: T0
  });
  // Three days later: the reservation cannot still be held.
  const pruned = pruneSnapshot(stale, {
    now: T0 + 3 * 24 * 60 * 60 * 1000,
    slotTtlMs: 120 * 60 * 1000
  });
  assert.deepEqual(pruned.reservations, [], 'an old reservation must be dropped');
});

test('a very old child is dropped entirely', () => {
  const old = snapshot({ children: [{ id: 'ancient', startedAt: T0 }], now: T0 });
  const pruned = pruneSnapshot(old, {
    now: T0 + 3 * 24 * 60 * 60 * 1000,
    wallClockMs: 120 * 60 * 1000,
    forgetMs: 60 * 1000
  });
  assert.deepEqual(pruned.children, []);
});

test('the default state path lives outside any workspace', () => {
  const path = defaultStatePath();
  assert.ok(path.includes('.dsh'), `expected a path under ~/.dsh, got ${path}`);
});

// --- Wiring: persistence must actually be used by the controller ------------
// The lesson from G1/G4: a module tested in isolation proves nothing if the
// controller never calls it.

test('the controller persists its children and can restore them', async () => {
  const path = await tmpState();
  const { delegationController } = mod;

  // --- process 1 ---
  let guard1 = null;
  const c1 = delegationController(
    { guard(fn) { guard1 = fn; return function () {}; } },
    { get() { return undefined; } },
    { delegation: 'auto', getProfile() { return { id: 'balanced', maxActiveChildren: 2 }; } },
    { statePath: path, pathEnforce: 'warn' }
  );
  const agent = { session: { id: 'root-p', header: { origin: 'user', parentSession: null } }, options: { model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' } };
  guard1({ name: 'subagent', arguments: { description: 'Worker', provider: 'nine-router', model: 'hive/zai-org/glm-5.3-flash', prompt: 'Go.' }, agent });
  c1.flushState();
  assert.equal(c1.children.size, 1);

  // --- process 2: fresh controller on the same file ---
  let guard2 = null;
  const c2 = delegationController(
    { guard(fn) { guard2 = fn; return function () {}; } },
    { get() { return undefined; } },
    { delegation: 'auto', getProfile() { return { id: 'balanced', maxActiveChildren: 2 }; } },
    { statePath: path, pathEnforce: 'warn' }
  );

  assert.equal(c2.restored.restoredChildren, 1,
    'the child from the previous process must be recovered');
  assert.equal(c2.children.size, 1);

  // And it must still occupy a slot: a restart is not an amnesty.
  assert.ok(c2.activeCount('root-p') >= 1,
    'the restored slot must still count against the cap');
});

test('a fresh start with no state file behaves normally', async () => {
  const path = await tmpState();
  const { delegationController } = mod;
  let guard = null;
  const c = delegationController(
    { guard(fn) { guard = fn; return function () {}; } },
    { get() { return undefined; } },
    { delegation: 'auto', getProfile() { return { id: 'balanced', maxActiveChildren: 2 }; } },
    { statePath: path, pathEnforce: 'warn' }
  );
  assert.equal(c.restored.restoredChildren, 0);
  assert.equal(c.children.size, 0);
});
