/**
 * Fase 2 — the dispatch failure tax.
 *
 * ## The defect this prevents
 *
 * The 2026-11-12 audit found 14 of 30 failed dispatches were deterministic and
 * refusable BEFORE the API call:
 *
 *   6  model supplied without `provider`  -> "child LLM `provider` and `model`
 *                                            must be supplied together"
 *   7  route not in the session allowlist  -> "is not allowed for this Session"
 *   1  malformed/unresolvable model id
 *
 * Measured on the transcripts (2026-11-08..12, 108 dispatches):
 *
 *   provider + model :  98 dispatches -> 76 ok
 *   model, no provider:   6 dispatches ->  0 ok   <-- every single one failed
 *
 * `dispatch-guard.mjs` deliberately allowed that shape. Its comment argued that
 * "refusing a correctly prefixed id for a missing `provider` would turn the
 * common, working dispatch into an error" — but the measurement says the
 * opposite: a prefixed id WITHOUT `provider` is exactly what the host rejects.
 * The comment was an argument, the number is evidence.
 *
 * ## What is asserted
 *
 *   1. model-without-provider is refused at preflight with a message that names
 *      the fix, so the parent pays one cheap round instead of a failed dispatch.
 *   2. `provider` without `model` is refused too (the mirror case).
 *   3. Omitting BOTH stays legal: that is route inheritance, the happy path.
 *   4. A repair is suggested when the id is a known-but-unprefixed alias.
 *   5. Boundary: a provider-only dispatch on a fork is still refused, and a
 *      valid provider+model pair is still ALLOWED (no false positive).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { makeGuard, makeSessions, makeAgent, dispatchExec, brokenDispatchExec } from './harness.mjs';

const { evaluateToolContractHints } = await import(
  new URL('../v3/plugin/dispatch-guard.mjs', import.meta.url)
);

function hints(args, name = 'subagent') {
  return evaluateToolContractHints({ name, arguments: args });
}

test('model without provider is refused at preflight, naming the fix', () => {
  const reason = hints({ model: 'ag/gemini-3.8-flash', prompt: 'do the thing' });
  assert.ok(reason, 'a model without provider must be refused BEFORE the API call');
  assert.match(String(reason), /provider/i, 'the message must name the missing field');
  assert.match(String(reason), /nine-router|together/i, 'the message must say what to supply');
});

test('provider without model is refused (mirror case)', () => {
  const reason = hints({ provider: 'nine-router', prompt: 'do the thing' });
  assert.ok(reason, 'a provider without model cannot resolve a route');
  assert.match(String(reason), /model/i);
});

test('omitting BOTH stays legal — that is route inheritance', () => {
  const reason = hints({ prompt: 'do the thing' });
  assert.equal(reason, undefined,
    'an absent model means "inherit the parent route"; refusing it would block the happy path');
});

test('a valid provider+model pair is allowed (no false positive)', () => {
  const reason = hints({ provider: 'nine-router', model: 'ag/gemini-3.8-flash', prompt: 'x' });
  assert.equal(reason, undefined, 'the correct shape must never be refused');
});

test('an unprefixed alias gets a repair suggestion', () => {
  const reason = hints({ provider: 'nine-router', model: 'gemini-3.8-flash', prompt: 'x' });
  assert.ok(reason, 'an unresolvable id must be refused at preflight');
  assert.match(String(reason), /ag\//, 'the message must suggest the prefixed id');
});

test('the guard chain refuses the shape end to end (integration)', async () => {
  const g = await makeGuard({
    sessions: makeSessions({ 'root-session': { origin: 'user', parentSession: null } })
  });
  const root = makeAgent({ sessionId: 'root-session' });
  // `dispatchExec` emits the healthy pair, so the broken shape comes from the
  // dedicated fixture — one definition, used by every negative test.
  const decision = g.evaluate(brokenDispatchExec({
    agent: root,
    description: 'Build the tokenizer',
    prompt: 'Write src/tokenizer.mjs.',
    callId: 'call-no-provider'
  }));
  assert.ok(decision, 'the chain must refuse a model without provider, not spend an API call on it');
  assert.match(String(decision), /provider/i);
});

test('a correct pair still passes the whole chain', async () => {
  const g = await makeGuard({
    sessions: makeSessions({ 'root-session': { origin: 'user', parentSession: null } })
  });
  const root = makeAgent({ sessionId: 'root-session' });
  const decision = g.evaluate(dispatchExec({
    agent: root,
    description: 'Build the tokenizer',
    prompt: 'Write src/tokenizer.mjs.',
    extra: { provider: 'nine-router', model: 'ag/gemini-3.8-flash' }
  }));
  assert.equal(decision, undefined, `a valid dispatch must be allowed, got: ${decision}`);
});
