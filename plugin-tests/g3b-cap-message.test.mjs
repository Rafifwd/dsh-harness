/**
 * Fase 2b — the cap message must stop teaching the parent to poll.
 *
 * ## The defect this prevents
 *
 * The audit measured `list_agents` called **192 times** across 25 sessions. The
 * cap message said "Collect or interrupt one before dispatching another", which
 * reads as an instruction to go and CHECK on the children. The parent did
 * exactly that, in a loop, and each check is a wasted round-trip.
 *
 * The host already notifies the parent when a child settles, so the honest
 * message says: wait for the notification, and do not spend calls watching.
 *
 * ## What is asserted
 *
 *   1. The refusal still happens (the cap is not weakened).
 *   2. It no longer tells the parent to poll.
 *   3. It names the notification mechanism instead.
 *   4. Boundary: with capacity free, no refusal is produced at all.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { makeGuard, makeSessions, makeAgent, dispatchExec } from './harness.mjs';

function root() {
  return makeAgent({ sessionId: 'root-session' });
}

test('the cap refusal no longer instructs the parent to poll', async () => {
  // `makeGuard` derives the cap from the profile (eco -> 1), not from a `cap` option.
  const g = await makeGuard({
    profile: 'eco',
    sessions: makeSessions({ 'root-session': { origin: 'user', parentSession: null } })
  });
  const agent = root();
  assert.equal(
    g.evaluate(dispatchExec({ agent, description: 'Worker one', prompt: 'Do A.', model: 'hive/zai-org/glm-5.3-flash' })),
    undefined,
    'the first dispatch must be allowed'
  );

  const refusal = g.evaluate(dispatchExec({ agent, description: 'Worker two', prompt: 'Do B.', model: 'hive/zai-org/glm-5.3-flash' }));
  assert.ok(refusal, 'a second child against a cap of 1 must still be refused');
  assert.match(String(refusal), /cap|active/i, 'the reason must still name the cap');
  assert.doesNotMatch(
    String(refusal),
    /\bCollect\b/,
    'the old wording told the parent to go and collect, which is what produced 192 list_agents calls'
  );
});

test('the cap refusal points at the notification instead of a poll', async () => {
  const g = await makeGuard({
    profile: 'eco',
    sessions: makeSessions({ 'root-session': { origin: 'user', parentSession: null } })
  });
  const agent = root();
  g.evaluate(dispatchExec({ agent, description: 'Worker one', prompt: 'Do A.', model: 'hive/zai-org/glm-5.3-flash' }));
  const refusal = g.evaluate(dispatchExec({ agent, description: 'Worker two', prompt: 'Do B.', model: 'hive/zai-org/glm-5.3-flash' }));

  assert.match(
    String(refusal),
    /notif/i,
    'the message must say the parent is notified, so waiting is cheaper than polling'
  );
  assert.match(
    String(refusal),
    /do not poll|without polling|instead of polling/i,
    'the message must explicitly discourage polling'
  );
});

test('with free capacity there is no refusal at all (boundary)', async () => {
  const g = await makeGuard({
    profile: 'balanced',
    sessions: makeSessions({ 'root-session': { origin: 'user', parentSession: null } })
  });
  const agent = root();
  assert.equal(
    g.evaluate(dispatchExec({ agent, description: 'Worker one', prompt: 'Do A.', model: 'hive/zai-org/glm-5.3-flash' })),
    undefined
  );
  assert.equal(
    g.evaluate(dispatchExec({ agent, description: 'Worker two', prompt: 'Do B.', model: 'hive/zai-org/glm-5.3-flash' })),
    undefined,
    'a cap of 2 must allow exactly 2'
  );
});

/**
 * A cross-family review noted that nothing pinned the NEW wording: the two tests
 * above assert semantic properties (`/notif/i`, no `Collect`), so a rewrite that
 * keeps those words but re-introduces a list-and-wait instruction would pass.
 * This pins the two load-bearing sentences literally.
 */
test('the cap wording is pinned literally, so a revert cannot be silent', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(
    new URL('../v3/plugin/controller.mjs', import.meta.url), 'utf8'
  );
  assert.match(
    source,
    /Do not poll for them — you are notified when a child settles\./,
    'the de-polling instruction must exist verbatim; the 192 list_agents calls are why'
  );
  assert.doesNotMatch(
    source,
    /Collect or interrupt one before dispatching another/,
    'the old wording must not come back: it instructed the parent to go and check'
  );
});
