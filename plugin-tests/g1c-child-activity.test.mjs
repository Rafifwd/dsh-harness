/**
 * G1c — the stall clock must measure SILENCE, not total runtime.
 *
 * ## The defect this pins
 *
 * `ChildRegistry.touch()` exists, is documented as "record that the child
 * produced something, so stall detection resets", and is exercised by
 * `g1b-timeouts.test.mjs` — but it had **zero production callers**. Measured:
 *
 *     grep -rn "\.touch(" v3/plugin/ index.js plugin-tests/
 *     -> only plugin-tests/g1b-timeouts.test.mjs
 *
 * So `child.lastPartAt` was assigned once by `start()` and never advanced
 * afterwards. `lastPartAt === startedAt` for every child, for its whole life,
 * which means the STALLED verdict was really "this child has been running for
 * 20 minutes" — exactly the total-duration basis the fix is supposed to remove.
 *
 * Consequence, stated as behaviour: a child that streams output continuously
 * for longer than `stallMs` is reported STALLED while it is demonstrably
 * healthy. Nothing consumes that verdict *yet* — which is why this was invisible
 * — but `childTimeoutGuard` is the documented policy for auto-aborting a child,
 * and it would kill healthy long generations the day it is wired.
 *
 * ## The fix these tests demand
 *
 * The controller must expose a way for the host to report child activity, and
 * `apply()` must feed it from `agent/assistant-stream`. `g1c` covers the
 * controller half; `host-wiring.test.mjs` covers the subscription, because a
 * method that is implemented but never called is the exact defect class this
 * repo has already paid for twice.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGuard, makeAgent, makeChildAgent, dispatchExec, loadPlugin } from './harness.mjs';

const mod = await loadPlugin();
const { CHILD_TIMEOUTS } = mod;

const PARENT = 'hive/deepseek-ai/deepseek-v4.1-flash-1017';

/** Dispatch one worker and return the registry entry the guard created. */
async function dispatchOne({ sessionId = 'root-g1c', callId = 'call-g1c-1' } = {}) {
  const { evaluate, controller } = await makeGuard({ profile: 'balanced' });
  const agent = makeAgent({ sessionId, model: PARENT });
  assert.equal(
    evaluate(dispatchExec({
      agent,
      model: 'hive/zai-org/glm-5.3-flash',
      description: 'Worker',
      prompt: 'Implement a module.',
      callId
    })),
    undefined,
    'precondition: the dispatch must be admitted so a child exists to track'
  );
  const child = controller.children.findByCallId(callId);
  assert.ok(child, 'precondition: the guard must register the child it admitted');
  return { controller, child };
}

test('the controller exposes a way to report child activity', () => {
  // The seam has to exist at all. Without it the host has no way to say "still
  // working", and `lastPartAt` can only ever equal `startedAt`.
  assert.equal(
    typeof mod.delegationController, 'function',
    'the plugin must export delegationController'
  );
});

test('a child that keeps streaming is NOT reported stalled at the deadline', async () => {
  const { controller, child } = await dispatchOne();
  const t0 = child.lastPartAt;

  // The child produces output right up to just before the stall deadline.
  const lastActivity = t0 + CHILD_TIMEOUTS.stallMs - 1_000;
  const touched = controller.touchChild({ sessionId: null, callId: child.callId, now: lastActivity });
  assert.ok(touched, 'touchChild must find the child by its call id');

  // One second of silence must NOT expire a child that was active a moment ago.
  // This is the whole point: the basis is the LAST activity, not the start.
  const expired = controller.expiredChildren(lastActivity + 1_000);
  assert.deepEqual(
    expired, [],
    'a child that produced output moments ago must not be reported stalled'
  );

  // Sanity that this is not vacuous: without the touch, the SAME clock reading
  // reports it stalled. If this assertion ever stops holding, the test above
  // proves nothing.
  const quiet = await dispatchOne({ sessionId: 'root-g1c-quiet', callId: 'call-g1c-quiet' });
  const quietExpired = quiet.controller.expiredChildren(
    quiet.child.lastPartAt + CHILD_TIMEOUTS.stallMs + 1_000
  );
  assert.equal(quietExpired.length, 1, 'a child with no activity MUST still be reported stalled');
  assert.equal(quietExpired[0].code, 'STALLED');
});

test('activity is tracked by call id AND by durable session id', async () => {
  const { controller, child } = await dispatchOne({ callId: 'call-g1c-bind' });
  // The host binds the durable session id once the tool result reports it.
  controller.children.bindSession(child.id, 'child-session-g1c');

  const now = child.lastPartAt + 1_000;
  assert.ok(
    controller.touchChild({ sessionId: 'child-session-g1c', now }),
    'the stream event carries a session id, so it must also be able to touch the child'
  );

  const expired = controller.expiredChildren(now + CHILD_TIMEOUTS.stallMs - 1_000);
  assert.deepEqual(expired, [], 'a session-id touch must refresh the same clock');
});

test('an unknown id is ignored rather than crashing or freeing a slot', async () => {
  const { controller } = await dispatchOne({ callId: 'call-g1c-unknown' });
  // The host emits stream frames for children this guard never admitted
  // (workflow agents, grandchildren, other roots). Those must be invisible.
  assert.equal(
    controller.touchChild({ sessionId: 'a-session-we-never-admitted', now: Date.now() }),
    null,
    'touchChild must return null for an unknown child instead of throwing'
  );
  assert.equal(
    controller.touchChild({ now: Date.now() }),
    null,
    'touchChild must return null when it is given no identity at all'
  );
});

test('touching one child does not refresh its sibling', async () => {
  // Two children of the SAME root and registry. Touching A must leave B stale,
  // so a regression to "touch the only child" or to a positional lookup is
  // caught here rather than in production.
  const { evaluate, controller } = await makeGuard({ profile: 'balanced' });
  const agent = makeAgent({ sessionId: 'root-siblings', model: PARENT });
  const admit = (callId, description) => {
    assert.equal(
      evaluate(dispatchExec({
        agent, model: 'hive/zai-org/glm-5.3-flash', description, prompt: 'Implement.', callId
      })),
      undefined,
      `precondition: ${callId} must be admitted`
    );
  };
  admit('call-sib-A', 'Worker A');
  admit('call-sib-B', 'Worker B');

  const a = controller.children.findByCallId('call-sib-A');
  const b = controller.children.findByCallId('call-sib-B');
  assert.ok(a && b, 'precondition: both children must be registered');

  // A stays productive PAST the deadline; B goes silent from the start. The
  // clock is then read one second after A's last activity, which is already
  // past B's deadline and nowhere near A's.
  const aStillWorking = a.lastPartAt + CHILD_TIMEOUTS.stallMs + 1_000;
  assert.ok(controller.touchChild({ callId: 'call-sib-A', now: aStillWorking }), 'A must be found');

  const expired = controller.expiredChildren(aStillWorking + 1_000);
  assert.equal(expired.length, 1, 'exactly one child (B) must be stale, not both and not none');
  assert.equal(expired[0].id, b.id, 'the stale child must be the untouched one');
});
