/**
 * G1d — the injected policy must not promise a deadline no code enforces.
 *
 * ## The defect this pins
 *
 * `EXECUTION_POLICY` told every orchestrator:
 *
 *     "Children get a 20-minute stall deadline, a 5-minute permission deadline
 *      and a 120-minute ceiling."
 *
 * Measured on the installed plugin: `expiredChildren()` and `childTimeoutGuard()`
 * have **zero call sites**. `expired()` is never invoked, no `interrupt()` is
 * ever issued from a deadline, and the only periodic timer
 * (`index.js restoredSweep`) calls `verifyRestored`. So the sentence describes
 * enforcement that does not exist.
 *
 * Why that is a defect and not a cosmetic nit: it is an instruction to the
 * model, not documentation for a human. A parent told it has a 20-minute stall
 * deadline — with no tool that reports elapsed child time — must decide for
 * itself when a child is "stalled", and the measured incident shows what it did:
 * it interrupted a child that answered 302 ms later, at 111.5 s, nowhere near
 * any threshold in this file.
 *
 * The honest options were (a) enforce the deadlines, or (b) stop promising them.
 * The owner chose (b). This test locks that choice so the promise cannot return
 * without the enforcement returning with it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPlugin } from './harness.mjs';

const mod = await loadPlugin();

test('the policy does not promise an enforced stall deadline', () => {
  const prompt = String(mod.EXECUTION_POLICY || '') + '\n' + String(mod.DISCOVERY_POLICY || '');
  assert.ok(prompt.length > 0, 'the plugin must export its policy text');

  // A promise of automatic enforcement is what must not appear. Naming the
  // numbers as a REPORTING convention is fine; claiming the harness enforces
  // them is not.
  assert.ok(
    !/20-minute stall deadline/i.test(prompt),
    'the policy must not claim a 20-minute stall deadline while no code enforces it'
  );
  assert.ok(
    !/5-minute permission deadline/i.test(prompt),
    'the policy must not claim a 5-minute permission deadline while no code enforces it'
  );
});

test('the deadline numbers are still available to the guards as data', () => {
  // Removing the claim must not remove the THRESHOLDS: they remain the single
  // source for `expired()`, and a future enforcement change needs them intact.
  const { CHILD_TIMEOUTS } = mod;
  assert.equal(typeof CHILD_TIMEOUTS.stallMs, 'number');
  assert.equal(CHILD_TIMEOUTS.stallMs, 20 * 60 * 1000);
  assert.equal(CHILD_TIMEOUTS.wallClockMs, 120 * 60 * 1000);
  assert.equal(CHILD_TIMEOUTS.permissionMs, 5 * 60 * 1000);
});
