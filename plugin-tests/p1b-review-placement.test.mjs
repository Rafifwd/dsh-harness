/**
 * Fase 5 — the review-placement steer.
 *
 * ## Why placement, and not "more review"
 *
 * The evidence in the corpus is explicit that WHERE the second look happens
 * matters more than who takes it (Stepsons, 183 replays: a second look after the
 * whole feature found real missed bugs in more than half of 30 features; the
 * same look at other checkpoints did not pay). The audit's own numbers point the
 * same way: 10 of 25 sessions made 100+ mutations with 0–1 delegations, i.e. the
 * work was finished before any independent look happened, if one happened.
 *
 * So the steer fires at the ONE placement the evidence supports: the parent is
 * about to stop, it has written a lot since the last completed review, and no
 * review is running. It does not fire for a parent that is still working, one
 * that already had a review, or one that already used its steer budget.
 *
 * ## What is asserted
 *
 *   1. writesSince >= 5 with no completed review and no pending review -> steer.
 *   2. The same state but a review is PENDING -> no steer (do not interrupt).
 *   3. Boundary: writesSince 4 -> no steer (below the threshold).
 *   4. Boundary: the turn budget still caps the number of steers.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const { MAX_STEERS_PER_TURN } = await import(
  new URL('../v3/plugin/protocol-router.mjs', import.meta.url)
);

/**
 * The decision predicate, extracted so the test asserts BEHAVIOUR rather than
 * reaching through the closure. It mirrors what `turnStopping` now calls.
 */
const { shouldSteerForReview } = await import(
  new URL('../v3/plugin/protocol-router.mjs', import.meta.url)
).catch(() => ({ shouldSteerForReview: null }));

function decide(state) {
  assert.ok(
    typeof shouldSteerForReview === 'function',
    'protocol-router must export shouldSteerForReview — the steer logic must be testable '
    + 'without building a whole host'
  );
  return shouldSteerForReview(state);
}

test('a parent that wrote a lot with no review is steered to place one', () => {
  assert.equal(
    decide({ writesSince: 5, pendingReviews: 0, steersUsed: 0 }),
    true,
    'writesSince 5 with no review and budget left must steer'
  );
});

test('a pending review suppresses the steer — do not interrupt a running reviewer', () => {
  assert.equal(
    decide({ writesSince: 9, pendingReviews: 1, steersUsed: 0 }),
    false,
    'a review already in flight is placement enough; steering would duplicate it'
  );
});

test('boundary: writesSince 4 is below the threshold', () => {
  assert.equal(decide({ writesSince: 4, pendingReviews: 0, steersUsed: 0 }), false);
});

test('boundary: writesSince 5 is at the threshold', () => {
  assert.equal(decide({ writesSince: 5, pendingReviews: 0, steersUsed: 0 }), true);
});

test('the steer budget is respected', () => {
  assert.equal(
    decide({ writesSince: 20, pendingReviews: 0, steersUsed: MAX_STEERS_PER_TURN }),
    false,
    'the existing hard cap must also bound this steer'
  );
});

test('a session with no writes is never steered', () => {
  assert.equal(decide({ writesSince: 0, pendingReviews: 0, steersUsed: 0 }), false);
});

/**
 * Regression for a real defect caught in cross-family review (2026-11-12).
 *
 * `pendingReviews` was incremented at dispatch and NEVER decremented, so after
 * the first review of a session the predicate returned false forever and the
 * steer was dead after one use. A guard that looks wired and is inert is the
 * failure mode this repo has already paid for twice.
 *
 * The test asserts on the ROUTER's real record lifecycle, not on the pure
 * predicate, because the defect lived in the wiring, not in the predicate.
 */
test('pendingReviews is decremented when a review ends (would have caught the dead steer)', async () => {
  const mod = await import(new URL('../v3/plugin/protocol-router.mjs', import.meta.url));
  const { makeSessions } = await import('./harness.mjs');

  const posts = [];
  let captured = null;
  const ctx = {
    on(event, fn) { posts.push({ event, fn }); return () => {}; },
    // The child session knows its parent; that is how the handler finds the root.
    sessions: makeSessions({
      'root-s': { origin: 'user', parentSession: null },
      'child-s': { origin: 'subagent', parentSession: 'root-s' }
    }),
    commands: { register() {} },
    systemPrompt: { section() { return () => {}; } }
  };

  const router = mod.protocolRouter(ctx, {});
  captured = router;

  const agent = { session: { id: 'root-s', header: { origin: 'user', parentSession: null } } };
  const steerTexts = [];
  agent.steer = (msg) => steerTexts.push(msg);

  // Drive a dispatch result so the counter increments.
  const onResult = posts.filter((p) => p.event === 'tools/result').map((p) => p.fn);
  for (const fn of onResult) {
    await fn(
      { name: 'subagent', agent, callId: 'c1', arguments: { description: 'review it', model: 'hive/zai-org/glm-5.3-flash' } },
      // The REAL result carries the child session id; without it the router
      // cannot relate the later subagent/end to this dispatch.
      { isError: false, subagentId: 'child-s' }
    );
  }
  const findRoot = (id) => (captured.snapshot?.()?.roots || []).find((r) => r.rootSessionId === id);
  assert.equal(
    findRoot('root-s')?.pendingReviews, 1,
    'the dispatch must count as one pending review'
  );

  // Now end that child. The counter MUST fall back to zero.
  const onEnd = posts.filter((p) => p.event === 'subagent/end').map((p) => p.fn);
  assert.ok(onEnd.length > 0, 'the router must subscribe to subagent/end, or the counter can never fall');
  for (const fn of onEnd) await fn({ id: 'child-s', stopReason: 'completed' });

  const after = findRoot('root-s')?.pendingReviews;
  assert.equal(after, 0, 'a finished review must decrement pendingReviews, or the steer dies after one use');
});

/**
 * MUST-FIX 2 (found by cross-family review).
 *
 * `onSubagentEnd` decremented `pendingReviews` for EVERY child end, worker or
 * reviewer. A finishing WORKER therefore zeroed the review counter and cleared
 * `writesSinceReview` — killing the steer in exactly the 100+-writes/0-reviews
 * sessions Fase 5 exists for, and crediting a "completed review" that never ran.
 *
 * This test drives a WORKER through the same lifecycle and asserts the counters
 * are untouched.
 */
test('a WORKER ending does not consume a review slot or clear the write count', async () => {
  const mod = await import(new URL('../v3/plugin/protocol-router.mjs', import.meta.url));
  const { makeSessions } = await import('./harness.mjs');

  const posts = [];
  const ctx = {
    on(event, fn) { posts.push({ event, fn }); return () => {}; },
    sessions: makeSessions({
      'root-s': { origin: 'user', parentSession: null },
      'reviewer-child': { origin: 'subagent', parentSession: 'root-s' },
      'worker-child': { origin: 'subagent', parentSession: 'root-s' }
    }),
    commands: { register() {} },
    systemPrompt: { section() { return () => {}; } }
  };
  const router = mod.protocolRouter(ctx, {});
  const agent = { session: { id: 'root-s', header: { origin: 'user', parentSession: null } }, steer() {} };
  const findRoot = () => (router.snapshot().roots || []).find((r) => r.rootSessionId === 'root-s');

  const results = posts.filter((p) => p.event === 'tools/result').map((p) => p.fn);
  const endFns = posts.filter((p) => p.event === 'subagent/end').map((p) => p.fn);

  // 5 writes, then ONE review dispatch.
  for (let i = 0; i < 5; i += 1) {
    for (const fn of results) await fn({ name: 'edit', agent, callId: `e${i}`, arguments: { path: `src/f${i}.mjs` } }, { isError: false });
  }
  for (const fn of results) {
    await fn(
      { name: 'subagent', agent, callId: 'call-review', arguments: { description: 'Review it', model: 'hive/zai-org/glm-5.3-flash' } },
      { isError: false, subagentId: 'reviewer-child' }
    );
  }
  assert.equal(findRoot().pendingReviews, 1, 'the review dispatch counts as pending');

  // A WORKER ends. It was never a review and must not touch the counters.
  for (const fn of endFns) await fn({ id: 'worker-child', stopReason: 'completed' });
  assert.equal(
    findRoot().pendingReviews, 1,
    'a WORKER ending must NOT decrement pendingReviews'
  );
  assert.equal(
    findRoot().writesSinceReview, 5,
    'a WORKER ending must NOT clear writesSinceReview'
  );

  // The REVIEWER ends: now the counters move.
  for (const fn of endFns) await fn({ id: 'reviewer-child', stopReason: 'completed' });
  assert.equal(findRoot().pendingReviews, 0, 'the reviewer ending must decrement');
  assert.equal(findRoot().writesSinceReview, 0, 'and a COMPLETED review clears the write count');
});

test('a WORKER launched through tools/result and then ending does NOT increment pendingReviews or clear writesSinceReview', async () => {
  const mod = await import(new URL('../v3/plugin/protocol-router.mjs', import.meta.url));
  const { makeSessions } = await import('./harness.mjs');

  const posts = [];
  const ctx = {
    on(event, fn) { posts.push({ event, fn }); return () => {}; },
    sessions: makeSessions({
      'root-s': { origin: 'user', parentSession: null },
      'worker-real': { origin: 'subagent', parentSession: 'root-s' }
    }),
    commands: { register() {} },
    systemPrompt: { section() { return () => {}; } }
  };
  const router = mod.protocolRouter(ctx, {});
  const agent = { session: { id: 'root-s', header: { origin: 'user', parentSession: null } }, steer() {} };
  const findRoot = () => (router.snapshot().roots || []).find((r) => r.rootSessionId === 'root-s');

  const results = posts.filter((p) => p.event === 'tools/result').map((p) => p.fn);
  const endFns = posts.filter((p) => p.event === 'subagent/end').map((p) => p.fn);

  for (let i = 0; i < 5; i += 1) {
    for (const fn of results) await fn({ name: 'edit', agent, callId: `e${i}`, arguments: { path: `src/f${i}.mjs` } }, { isError: false });
  }
  assert.equal(findRoot().writesSinceReview, 5);

  for (const fn of results) {
    await fn(
      { name: 'subagent', agent, callId: 'call-worker', arguments: { description: 'Implement the parser slice', model: 'ag/gemini-4-hydrogen-high' } },
      { isError: false, subagentId: 'worker-real' }
    );
  }
  assert.equal(
    findRoot().pendingReviews, 0,
    'a WORKER dispatch must NOT increment pendingReviews'
  );

  for (const fn of endFns) await fn({ id: 'worker-real', stopReason: 'completed' });
  assert.equal(findRoot().pendingReviews, 0, 'pendingReviews must remain 0 after worker ends');
  assert.equal(
    findRoot().writesSinceReview, 5,
    'writesSinceReview must remain 5 after a WORKER ends'
  );
  assert.equal(
    decide({ writesSince: findRoot().writesSinceReview, pendingReviews: findRoot().pendingReviews, steersUsed: 0 }),
    true,
    'shouldSteerForReview must remain true because no review has run'
  );
});

test('a REVIEW result carrying no child id does NOT wedge pendingReviews above zero', async () => {
  const mod = await import(new URL('../v3/plugin/protocol-router.mjs', import.meta.url));
  const { makeSessions } = await import('./harness.mjs');

  const posts = [];
  const ctx = {
    on(event, fn) { posts.push({ event, fn }); return () => {}; },
    sessions: makeSessions({
      'root-s': { origin: 'user', parentSession: null }
    }),
    commands: { register() {} },
    systemPrompt: { section() { return () => {}; } }
  };
  const router = mod.protocolRouter(ctx, {});
  const agent = { session: { id: 'root-s', header: { origin: 'user', parentSession: null } }, steer() {} };
  const findRoot = () => (router.snapshot().roots || []).find((r) => r.rootSessionId === 'root-s');
  const results = posts.filter((p) => p.event === 'tools/result').map((p) => p.fn);

  for (let i = 0; i < 5; i += 1) {
    for (const fn of results) await fn({ name: 'edit', agent, callId: `e${i}`, arguments: { path: `src/f${i}.mjs` } }, { isError: false });
  }
  for (const fn of results) {
    await fn(
      { name: 'subagent', agent, callId: 'call-unbound', arguments: { description: 'Review it', model: 'hive/zai-org/glm-5.3-flash' } },
      { isError: false }
    );
  }
  assert.equal(
    findRoot().pendingReviews, 0,
    'an unbound review result (no subagentId) cannot be decremented on subagent/end and must not wedge pendingReviews'
  );
  assert.equal(
    decide({ writesSince: findRoot().writesSinceReview, pendingReviews: findRoot().pendingReviews, steersUsed: 0 }),
    true,
    'Fase-5 review-placement steer must remain alive when a result carries no child id'
  );
});
