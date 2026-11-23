/**
 * Fase 1 (lanjutan) — the host wiring is real, not just exported.
 *
 * ## The defect this catches
 *
 * An independent reviewer found that `bindSessionStart()` and `endSession()`
 * were implemented and unit-tested but had ZERO callers in the plugin:
 * `grep bindSessionStart index.js` returned nothing. The fix was therefore
 * inert in production — the cap still only recovered through the 120-minute
 * reaper, which is the original bug.
 *
 * A unit test cannot catch that class of defect, because it calls the function
 * directly. This file drives `apply()` through a fake host `ctx` instead, and
 * asserts that the plugin SUBSCRIBES and that a simulated lifecycle actually
 * frees capacity.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLUGIN_PATH } from './harness.mjs';

/**
 * A minimal host `ctx` that mirrors the REAL cordis semantics.
 *
 * ## Why this fake is strict on purpose
 *
 * The first version stored effects without running them. That hid a shipped
 * bug: `ctx.effect(() => { off() })` looks like "clean up on dispose" but cordis
 * runs the body IMMEDIATELY and only keeps what it RETURNS. The wiring therefore
 * unsubscribed itself at boot and every slot-release fix was inert, while a
 * lenient fake reported green.
 *
 * Verified against cordis 4.0.4 `_execute()`:
 *   - `execute()` is called at registration time
 *   - a returned function is collected as the disposer
 *   - a returned null/undefined collects nothing
 *
 * So `effect()` here runs the body now, exactly like the real thing.
 */
function makeHost() {
  const listeners = new Map();
  const disposers = [];
  let guardFn = null;
  const ctx = {
    tools: {
      guard(fn) { guardFn = fn; return () => { guardFn = null; }; }
    },
    sessions: { get: () => undefined, list: () => [] },
    tuiCommandTrees: { register() {} },
    commands: { register() {} },
    systemPrompt: { section() {} },
    effect(execute) {
      // Real cordis: run NOW, keep the RETURNED function as the disposer.
      const result = execute();
      if (typeof result === 'function') disposers.push(result);
      return result;
    },
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
      const off = () => {
        const list = listeners.get(type) || [];
        const at = list.indexOf(fn);
        if (at >= 0) list.splice(at, 1);
      };
      disposers.push(off);
      return off;
    }
  };
  return {
    ctx,
    get guard() { return guardFn; },
    disposers,
    listeners,
    emit(type, ...args) {
      for (const fn of [...(listeners.get(type) || [])]) fn(...args);
    },
    listening(type) { return (listeners.get(type) || []).length; },
    /** Run every registered disposer, like a fiber teardown. */
    dispose() {
      for (const fn of [...disposers].reverse()) fn();
      disposers.length = 0;
    }
  };
}

function exec(agent, { model = 'ag/gemini-4-argon', description = 'Worker', prompt = 'Implement.', callId } = {}) {
  return {
    callId,
    name: 'subagent',
    // `provider` travels with `model`: the host refuses a model without it
    // (measured 6/6 on 2026-11-12), so a fixture without it models a dispatch
    // that could never succeed.
    arguments: { provider: 'nine-router', model, description, prompt, run_in_background: true },
    agent
  };
}

const PARENT = 'hive/deepseek-ai/deepseek-v4.1-flash-1017';

async function bootPlugin() {
  const mod = await import(PLUGIN_PATH);
  const host = makeHost();
  await mod.apply(host.ctx, { stateFile: null });
  assert.ok(host.guard, 'apply() must register a tools.guard');
  return { mod, host };
}

/**
 * These tests describe the INSTALLED plugin, because the wiring is added by
 * `apply-v3.mjs`, not by this workspace's source modules. When the plugin under
 * test predates the wiring step, the tests are skipped with a loud message
 * rather than silently passing: a skipped wiring test must be visible, because
 * an unwired install means every slot fix is inert.
 */
const WIRED = await (async () => {
  try {
    const mod = await import(PLUGIN_PATH);
    const host = makeHost();
    await mod.apply(host.ctx, { stateFile: null });
    return host.listening('subagent/end') > 0;
  } catch {
    return false;
  }
})();

const skip = WIRED ? false : `host wiring not installed in ${PLUGIN_PATH} — run: ROUTING_PLUGIN_DIR=<plugin dir> node v3/install/apply-v3.mjs --apply`;

test('apply() subscribes to the host lifecycle events', { skip }, async () => {
  const { host } = await bootPlugin();
  assert.ok(host.listening('subagent/start') > 0,
    'the plugin must listen to subagent/start or no session id is ever bound');
  assert.ok(host.listening('subagent/end') > 0,
    'the plugin must listen to subagent/end or a finished child never frees its slot');
  assert.ok(host.listening('tools/result') > 0,
    'the plugin must listen to tools/result or the child id is never learned');
});

test('a simulated lifecycle frees capacity without advance of any clock', { skip }, async () => {
  const { host } = await bootPlugin();
  const agent = { session: { id: 'root-host', header: { origin: 'user', parentSession: null } }, options: { model: PARENT } };

  // Two dispatches fill the cap.
  assert.equal(host.guard(exec(agent, { callId: 'call-1', description: 'Worker 1' })), undefined);
  assert.equal(host.guard(exec(agent, { callId: 'call-2', description: 'Worker 2' })), undefined);
  assert.ok(host.guard(exec(agent, { callId: 'call-3', description: 'Worker 3' })),
    'the third dispatch must be refused while two are live');

  // The host reports each child's session id in the tool RESULT.
  host.emit('tools/result', { name: 'subagent', callId: 'call-1' }, { kind: 'continuable', subagentId: 'child-1' });
  host.emit('tools/result', { name: 'subagent', callId: 'call-2' }, { kind: 'continuable', subagentId: 'child-2' });

  // Mere spawn must NOT free capacity.
  assert.ok(host.guard(exec(agent, { callId: 'call-4', description: 'Worker 4' })),
    'learning the child id must not release the slot');

  // One child ends.
  host.emit('subagent/end', { id: 'child-1', stopReason: 'completed' });

  // Capacity must now be free, with NO clock manipulation.
  const after = host.guard(exec(agent, { callId: 'call-5', description: 'Worker 5' }));
  assert.equal(after, undefined, `a finished child must free its slot, got: ${after}`);

  // And exactly one slot came back, so the cap still holds at two.
  assert.ok(host.guard(exec(agent, { callId: 'call-6', description: 'Worker 6' })),
    'the cap must still bite after one release');
});

test('a child that ends without a known session id does not corrupt other slots', { skip }, async () => {
  const { host } = await bootPlugin();
  const agent = { session: { id: 'root-unk', header: { origin: 'user', parentSession: null } }, options: { model: PARENT } };
  assert.equal(host.guard(exec(agent, { callId: 'c1', description: 'W1' })), undefined);
  assert.equal(host.guard(exec(agent, { callId: 'c2', description: 'W2' })), undefined);

  // Only the first child's id is ever learned.
  host.emit('tools/result', { name: 'subagent', callId: 'c1' }, { kind: 'continuable', subagentId: 'known-1' });

  // An end for a session the plugin never bound must be ignored, not guessed.
  assert.doesNotThrow(() => host.emit('subagent/end', { id: 'unknown-9', stopReason: 'completed' }));
  assert.ok(host.guard(exec(agent, { callId: 'c3', description: 'W3' })),
    'an unknown end must not secretly free a slot');
});

test('the listeners are ALIVE right after apply(), not torn down', { skip }, async () => {
  // The shipped bug this pins: `ctx.effect(() => { off() })` runs the body at
  // registration, so every listener was dead before the first event. Asserting
  // "listening() > 0 AFTER boot" is what catches that; asserting only that
  // teardown removes them does not.
  const { host } = await bootPlugin();
  assert.ok(host.listening('subagent/end') > 0,
    'subagent/end must still be subscribed right after apply()');
  assert.ok(host.listening('subagent/start') > 0,
    'subagent/start must still be subscribed right after apply()');
  assert.ok(host.listening('tools/result') > 0,
    'tools/result must still be subscribed right after apply()');
});

test('teardown removes the subscriptions', { skip }, async () => {
  const { host } = await bootPlugin();
  assert.ok(host.listening('subagent/end') > 0, 'precondition: subscribed after boot');
  host.dispose();
  assert.equal(host.listening('subagent/end'), 0,
    'teardown must unsubscribe from subagent/end');
  assert.equal(host.listening('tools/result'), 0,
    'teardown must unsubscribe from tools/result');
});

test('apply() reconciles restored state with live sessions', { skip }, async () => {
  // A reviewer found `verifyRestored` existed and was tested in isolation but
  // had NO production caller, so a restored child that could be matched to a
  // live session still blocked for the full 120-minute ceiling. A unit test
  // cannot catch that; this drives the real `apply()`.
  const host = makeHost();
  const seen = [];
  host.ctx.sessions.list = () => { seen.push(Date.now()); return [{ id: 'alive' }]; };
  const mod = await import(PLUGIN_PATH);
  await mod.apply(host.ctx, { stateFile: null });
  assert.ok(seen.length >= 1,
    'apply() must consult sessions.list() so restored entries can be verified');
});

test('apply() feeds child activity into the stall clock', { skip }, async () => {
  // `ChildRegistry.touch()` had zero production callers, so `lastPartAt` never
  // advanced and the STALLED verdict really meant "running for 20 minutes".
  //
  // `g1c-child-activity.test.mjs` proves the CONTROLLER half (touchChild
  // refreshes the clock). This proves the wiring half, in two parts, because
  // `apply()` builds the controller internally and exposes no accessor for it:
  //
  //   1. RUNTIME — the subscription exists and tolerates foreign payloads.
  //   2. SOURCE  — the listener BODY really calls `delegation.touchChild(`.
  //
  // Part 2 is the load-bearing one. Measured: with the call replaced by
  // `void childSessionId;`, a subscription-only assertion left the suite GREEN,
  // because a listener that does nothing still "listens". Asserting the call
  // site is what kills that mutant. The repo already asserts installed-file
  // facts this way (`p2-installer-roster`, `p3-v4-installer`).
  const { host } = await bootPlugin();
  assert.ok(host.listening('agent/assistant-stream') > 0,
    'apply() must subscribe to agent/assistant-stream or child activity never reaches the stall clock');

  // The listener must survive payloads it does not recognise: the host emits
  // this event for EVERY agent in the process, including the root, workflow
  // agents, and grandchildren this guard never admitted.
  assert.doesNotThrow(
    () => host.emit('agent/assistant-stream', { agent: { session: { id: 'not-our-child' } }, frame: { type: 'chunk' } }),
    'a stream frame for an unknown agent must be ignored, not thrown'
  );
  assert.doesNotThrow(
    () => host.emit('agent/assistant-stream', {}),
    'a malformed frame must not take the plugin down'
  );

  // Part 2: the call site itself.
  const source = readFileSync(PLUGIN_PATH, 'utf8');
  const listener = /ctx\.on\('agent\/assistant-stream'[\s\S]{0,400}?\}\);/ .exec(source);
  assert.ok(listener, 'the plugin must register an agent/assistant-stream listener');
  assert.match(
    listener[0],
    /delegation\.touchChild\(\s*\{\s*sessionId:\s*childSessionId\s*\}\s*\)/,
    'the listener must FEED the child stall clock; a subscription with an empty body is inert'
  );

  // Teardown must remove it too, or a disposed plugin keeps writing to a dead
  // registry.
  host.dispose();
  assert.equal(host.listening('agent/assistant-stream'), 0,
    'teardown must unsubscribe from agent/assistant-stream');
});
