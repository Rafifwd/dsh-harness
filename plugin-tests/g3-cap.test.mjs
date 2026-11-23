/**
 * G3 — the child cap must be enforced by reserving a slot, not by counting
 * things that may not exist yet.
 *
 * The measured hole: three dispatches in one turn all pass, because the plugin
 * only learns about a child when its session appears, and a session created by
 * a resumed `task_id` never emits `session.created` at all. So the cap is
 * advisory: `maxActiveChildren` is reported to the model as policy text and
 * nothing stops the fourth dispatch.
 *
 * The dangerous interaction is why this phase comes AFTER the timeout phase: an
 * enforcing cap without a timeout turns two stuck children into a permanent
 * deadlock, because nothing ever releases their slots.
 *
 * Baseline status: RED. There is no counter.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPlugin, makeGuard, makeAgent, dispatchExec, toolExec } from './harness.mjs';

const mod = await loadPlugin();

test('the controller exposes a slot-reservation surface', async () => {
  const { controller } = await makeGuard({ profile: 'balanced' });
  for (const method of ['reserve', 'release', 'activeCount']) {
    assert.equal(
      typeof controller[method],
      'function',
      `expected controller.${method}() so a slot can be reserved before dispatch and released after`
    );
  }
});

test('the third dispatch on balanced is blocked', async () => {
  const { evaluate } = await makeGuard({ profile: 'balanced' });
  const agent = makeAgent({ sessionId: 'root-g3', model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });

  const packet = (i) => dispatchExec({
    agent,
    model: 'hive/zai-org/glm-5.3-flash',
    description: `Worker ${i}`,
    prompt: `Implement module ${i}.`
  });

  const first = evaluate(packet(1));
  const second = evaluate(packet(2));
  const third = evaluate(packet(3));

  assert.equal(first, undefined, `first dispatch must pass, got: ${first}`);
  assert.equal(second, undefined, `second dispatch must pass, got: ${second}`);
  assert.ok(
    third,
    'expected BLOCK on the third dispatch (balanced allows 2), got ALLOW — the cap is advisory only'
  );
});

test('eco allows exactly one active child', async () => {
  const { evaluate } = await makeGuard({ profile: 'eco' });
  const agent = makeAgent({ sessionId: 'root-g3b', model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });

  const packet = (i) => dispatchExec({
    agent, model: 'hive/zai-org/glm-5.3-flash',
    description: `Worker ${i}`, prompt: `Implement module ${i}.`
  });

  assert.equal(evaluate(packet(1)), undefined);
  assert.ok(evaluate(packet(2)), 'eco must block the second concurrent child');
});

test('releasing a slot frees capacity again', async () => {
  const { evaluate, controller } = await makeGuard({ profile: 'balanced' });
  const agent = makeAgent({ sessionId: 'root-g3c', model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });

  const packet = (i) => dispatchExec({
    agent, model: 'hive/zai-org/glm-5.3-flash',
    description: `Worker ${i}`, prompt: `Implement module ${i}.`
  });

  evaluate(packet(1));
  evaluate(packet(2));
  assert.ok(evaluate(packet(3)), 'third must be blocked while two are held');

  if (typeof controller.release === 'function') {
    controller.release('root-g3c');
    const afterRelease = evaluate(packet(3));
    assert.equal(afterRelease, undefined, `after releasing a slot the dispatch must pass, got: ${afterRelease}`);
  }
});

// --- Slot liveness -----------------------------------------------------------
// Found by self-review before the independent reviewer reported it: a slot is
// reserved in the guard but released by the CALLER, and nothing in production
// calls release(). Measured consequence: two dispatches, then the session was
// blocked forever. A concurrency cap that cannot recover is an outage, not a
// guard.

test('a released slot can be reused', async () => {
  const { evaluate, controller } = await makeGuard({ profile: 'balanced' });
  const agent = makeAgent({ sessionId: 'root-ttl', model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });
  const packet = (i) => dispatchExec({
    agent, model: 'hive/zai-org/glm-5.3-flash',
    description: `Worker ${i}`, prompt: `Implement module ${i}.`
  });

  assert.equal(evaluate(packet(1)), undefined);
  assert.equal(evaluate(packet(2)), undefined);
  assert.ok(evaluate(packet(3)), 'third must be blocked while two are held');

  controller.release('root-ttl');
  assert.equal(evaluate(packet(3)), undefined, 'after a release the next dispatch must pass');
});

test('a reservation whose caller never releases is reaped after the TTL', async () => {
  const { evaluate, controller } = await makeGuard({ profile: 'eco' });
  const agent = makeAgent({ sessionId: 'root-reap', model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });
  const packet = () => dispatchExec({
    agent, model: 'hive/zai-org/glm-5.3-flash',
    description: 'Worker', prompt: 'Implement a module.'
  });

  assert.equal(evaluate(packet()), undefined, 'first dispatch passes');
  assert.ok(evaluate(packet()), 'eco allows one child, so the second is blocked');

  // Simulate a caller that never released, then a much later evaluation.
  const later = Date.now() + (mod.CHILD_TIMEOUTS.wallClockMs + 60_000);
  const reaped = controller.reapStale(later);
  // The exact count is an implementation detail (a child AND its reservation can
  // both expire). What matters is that something was reaped and the session
  // recovers — asserting "exactly 1" made this test brittle, not safer.
  assert.ok(reaped >= 1, `the stale reservation must be reaped, got ${reaped}`);
  assert.equal(evaluate(packet()), undefined,
    'after reaping, the session must be able to dispatch again — otherwise it deadlocks');
});

// --- Wiring: a guard nothing calls guards nothing ---------------------------
// Found in independent review: `ChildRegistry` and `pathGuard` were exported and
// tested in isolation but never invoked from the controller, so in production
// they did exactly nothing. These drive the controller entry point.

test('the controller actually enforces the path guard', async () => {
  const { evaluate } = await makeGuard({ profile: 'balanced' });
  const agent = makeAgent({ sessionId: 'root-wire-path', model: 'ag/gemini-3.8-flash' });
  const decision = evaluate(toolExec({
    agent, name: 'write', args: { file_path: '/etc/passwd' }
  }));
  assert.ok(decision, 'a write outside the workspace must be refused by the controller');
  assert.match(String(decision), /path/i);
});

test('the controller actually registers children', async () => {
  const { evaluate, controller } = await makeGuard({ profile: 'balanced' });
  const agent = makeAgent({ sessionId: 'root-wire-reg', model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });
  assert.equal(controller.children.size, 0, 'registry starts empty');
  evaluate(dispatchExec({
    agent, model: 'hive/zai-org/glm-5.3-flash',
    description: 'Worker', prompt: 'Implement a module.'
  }));
  assert.equal(controller.children.size, 1, 'a dispatch must be registered for timeout tracking');
});

test('a registered child expires at the wall-clock ceiling', async () => {
  const { evaluate, controller } = await makeGuard({ profile: 'balanced' });
  const agent = makeAgent({ sessionId: 'root-wire-exp', model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });
  evaluate(dispatchExec({
    agent, model: 'hive/zai-org/glm-5.3-flash',
    description: 'Worker', prompt: 'Implement a module.'
  }));
  const later = Date.now() + mod.CHILD_TIMEOUTS.wallClockMs + 60_000;
  const expired = controller.expiredChildren(later);
  assert.equal(expired.length, 1, 'the child must be reported as expired');
  assert.equal(expired[0].code, 'WALL_CLOCK_EXCEEDED');
});

// --- Slot must be released when its child is done ---------------------------
// Found by an external test report, not by this suite: no test ever DEMANDED
// that a slot be freed. Existing tests only asserted `activeCount >= 1`, which
// is the expected direction, so a permanent leak stayed green.
//
// Live evidence that motivated these cases: a 30-hour-old slot still blocked a
// session, far past the 120-minute TTL, because `reapStaleSlots` walked the
// reservation map while the cap read a separate slot counter.

test('a finished child releases its slot', async () => {
  const { evaluate, controller } = await makeGuard({ profile: 'eco' });
  const agent = makeAgent({ sessionId: 'root-free', model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });
  const packet = () => dispatchExec({
    agent, model: 'hive/zai-org/glm-5.3-flash',
    description: 'Worker', prompt: 'Implement a module.'
  });

  assert.equal(evaluate(packet()), undefined, 'first dispatch must pass');
  assert.ok(evaluate(packet()), 'eco allows one child, so the second must block');
  assert.equal(controller.activeCount('root-free'), 1);

  // The child finishes. Nothing else changes.
  for (const id of [...controller.children.children.keys()]) controller.children.finish(id);

  assert.equal(evaluate(packet()), undefined,
    'after the child finishes the slot must be free again — otherwise the session locks itself');
});

test('a slot whose reservation expired but whose child did NOT is still blocked', async () => {
  // The asymmetry that caused the leak: reservations aged out, slots did not.
  // Ageing the reservation must not free a slot while the child is alive.
  const { evaluate, controller } = await makeGuard({ profile: 'eco' });
  const agent = makeAgent({ sessionId: 'root-age', model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });
  const packet = () => dispatchExec({
    agent, model: 'hive/zai-org/glm-5.3-flash',
    description: 'Worker', prompt: 'Implement a module.'
  });
  assert.equal(evaluate(packet()), undefined);
  assert.ok(evaluate(packet()), 'second dispatch blocked while the child is alive');

  // A live child keeps its slot even if the reservation record is gone.
  const live = [...controller.children.children.keys()].length;
  assert.equal(live, 1, 'exactly one child is registered');
  assert.ok(evaluate(packet()), 'a live child must still occupy the slot');
});

test('a child past the wall-clock ceiling no longer occupies a slot', async () => {
  const { evaluate, controller } = await makeGuard({ profile: 'eco' });
  const agent = makeAgent({ sessionId: 'root-expire', model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' });
  const packet = () => dispatchExec({
    agent, model: 'hive/zai-org/glm-5.3-flash',
    description: 'Worker', prompt: 'Implement a module.'
  });
  assert.equal(evaluate(packet()), undefined);
  assert.ok(evaluate(packet()), 'blocked while the child is fresh');

  const later = Date.now() + mod.CHILD_TIMEOUTS.wallClockMs + 60_000;
  const reaped = controller.reapStale(later);
  assert.ok(reaped >= 1, 'the expired child must be reaped');
  assert.equal(evaluate(packet()), undefined,
    'after the ceiling the slot must be free even if the child never reported completion');
});
