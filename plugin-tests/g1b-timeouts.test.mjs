/**
 * G1b — child timeout behaviour, tested against a synthetic clock.
 *
 * ## Why this file exists
 *
 * The original G1 test asserted only that `childTimeoutGuard` existed. A
 * mutation that disabled the permission deadline, and another that disabled the
 * stall deadline, both passed the whole suite — the functions were present and
 * never exercised.
 *
 * A guard that is never asked to fire is not a guard. Every case here advances
 * an injected `now` instead of sleeping, so the suite stays fast while actually
 * driving each deadline past its limit.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPlugin } from './harness.mjs';

const mod = await loadPlugin();
const { ChildRegistry, CHILD_TIMEOUTS, childTimeoutGuard } = mod;

const T0 = 1_700_000_000_000;

function registry() {
  return new ChildRegistry(CHILD_TIMEOUTS);
}

test('the thresholds are a single object with named deadlines', () => {
  for (const key of ['stallMs', 'wallClockMs', 'permissionMs']) {
    assert.equal(typeof CHILD_TIMEOUTS[key], 'number', `CHILD_TIMEOUTS.${key} must be a number`);
    assert.ok(CHILD_TIMEOUTS[key] > 0, `CHILD_TIMEOUTS.${key} must be positive`);
  }
  // Sanity: a stall must be detected before the absolute ceiling, or the stall
  // rule can never fire on its own.
  assert.ok(CHILD_TIMEOUTS.stallMs < CHILD_TIMEOUTS.wallClockMs);
});

test('a fresh child is not expired', () => {
  const reg = registry();
  reg.start('c1', { now: T0 });
  assert.deepEqual(reg.expired({ now: T0 }), []);
});

test('a stalled child IS expired at the stall deadline', () => {
  const reg = registry();
  reg.start('c1', { now: T0 });
  const justBefore = T0 + CHILD_TIMEOUTS.stallMs - 1000;
  assert.deepEqual(reg.expired({ now: justBefore }), [], 'must not fire early');

  const justAfter = T0 + CHILD_TIMEOUTS.stallMs + 1000;
  const expired = reg.expired({ now: justAfter });
  assert.equal(expired.length, 1);
  assert.equal(expired[0].code, 'STALLED');
});

test('activity resets the stall clock', () => {
  const reg = registry();
  reg.start('c1', { now: T0 });
  // Touch well past the stall deadline, repeatedly: the child stays alive.
  let now = T0;
  for (let i = 0; i < 5; i += 1) {
    now += CHILD_TIMEOUTS.stallMs - 1000;
    reg.touch('c1', { now });
    assert.deepEqual(reg.expired({ now }), [], `must survive while producing parts (step ${i})`);
  }
});

test('a child waiting on a permission prompt IS expired at the permission deadline', () => {
  const reg = registry();
  reg.start('c1', { now: T0 });
  reg.waitForPermission('c1', { now: T0 });

  const justBefore = T0 + CHILD_TIMEOUTS.permissionMs - 1000;
  assert.deepEqual(reg.expired({ now: justBefore }), [], 'must not fire early');

  const justAfter = T0 + CHILD_TIMEOUTS.permissionMs + 1000;
  const expired = reg.expired({ now: justAfter });
  assert.equal(expired.length, 1);
  assert.equal(expired[0].code, 'PERMISSION_TIMEOUT');
  assert.match(expired[0].reason, /permission/i);
});

test('permission timeout beats the stall timeout', () => {
  // A child stuck on a prompt is also silent, so both rules qualify. The
  // permission answer is the actionable one, so it must win.
  const reg = registry();
  reg.start('c1', { now: T0 });
  reg.waitForPermission('c1', { now: T0 });
  const now = T0 + Math.max(CHILD_TIMEOUTS.permissionMs, CHILD_TIMEOUTS.stallMs) + 1000;
  const expired = reg.expired({ now });
  assert.equal(expired.length, 1, 'a child must be reported once, not twice');
  assert.equal(expired[0].code, 'PERMISSION_TIMEOUT');
});

test('a long but active child IS expired at the wall-clock ceiling', () => {
  const reg = registry();
  reg.start('c1', { now: T0 });
  // Keep it active, so only the absolute ceiling can fire.
  let now = T0;
  while (now < T0 + CHILD_TIMEOUTS.wallClockMs - CHILD_TIMEOUTS.stallMs) {
    now += CHILD_TIMEOUTS.stallMs - 1000;
    reg.touch('c1', { now });
  }
  assert.deepEqual(reg.expired({ now }), [], 'still active below the ceiling');

  now = T0 + CHILD_TIMEOUTS.wallClockMs + 1000;
  const expired = reg.expired({ now });
  assert.equal(expired.length, 1);
  assert.equal(expired[0].code, 'WALL_CLOCK_EXCEEDED');
});

test('childTimeoutGuard returns the reason and marks the child aborted once', () => {
  const reg = registry();
  reg.start('c1', { now: T0 });
  const now = T0 + CHILD_TIMEOUTS.stallMs + 1000;

  const reason = childTimeoutGuard(reg, 'c1', { now });
  assert.ok(reason, 'guard must return a reason when the child is expired');
  assert.match(String(reason), /nothing/i);

  // A second poll must not re-abort: one abort, one ledger entry.
  assert.equal(childTimeoutGuard(reg, 'c1', { now }), undefined,
    'an already-aborted child must not be reported again');
});

test('finishing a child removes it from the registry', () => {
  const reg = registry();
  reg.start('c1', { now: T0 });
  assert.equal(reg.size, 1);
  reg.finish('c1');
  assert.equal(reg.size, 0);
  assert.deepEqual(reg.expired({ now: T0 + CHILD_TIMEOUTS.wallClockMs * 2 }), []);
});

test('a child registered long ago and never finished is pruned', () => {
  const reg = registry();
  reg.start('c1', { now: T0 });
  const removed = reg.prune({ now: T0 + CHILD_TIMEOUTS.wallClockMs + CHILD_TIMEOUTS.forgetMs + 1000 });
  assert.equal(removed, 1);
  assert.equal(reg.size, 0);
});

test('an aborted child survives pruning so its abort is not retried', () => {
  const reg = registry();
  reg.start('c1', { now: T0 });
  reg.markAborted('c1', 'STALLED');
  const removed = reg.prune({ now: T0 + CHILD_TIMEOUTS.wallClockMs + CHILD_TIMEOUTS.forgetMs + 1000 });
  assert.equal(removed, 0, 'an aborted child must stay recorded until explicitly finished');
});

test('an unknown child id is handled without throwing', () => {
  const reg = registry();
  assert.equal(reg.touch('nope', { now: T0 }), null);
  assert.equal(reg.waitForPermission('nope', { now: T0 }), null);
  assert.equal(childTimeoutGuard(reg, 'nope', { now: T0 }), undefined);
});
