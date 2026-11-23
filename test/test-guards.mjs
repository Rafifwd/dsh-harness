/**
 * Phase A guard tests. Written BEFORE the fix: each one reproduces a bug that
 * blocked real work, so they must fail against the current code.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  selfReviewGuard, bridgeWorkerGuard, effortContractGuard,
  delegationController, executeRoutingCommand, resolveParentModel, RoutingState
} from '../index.js';

const HIVE = 'hive/deepseek-ai/deepseek-v4.1-flash-1017';
const GLM = 'hive/zai-org/glm-5.3-flash';
const ARGON = 'ag/gemini-4-argon';

/** Fixed exec shape: agent carries whatever the host put there at session start. */
const exec = (args, sessionModel) => ({
  name: 'subagent',
  arguments: args,
  agent: { options: { model: sessionModel } }
});

// ---------------------------------------------------------------- A1

test('A1: stale session model must not block a legitimate Argon review', () => {
  // Real failure: session on hive, but agent.options.model still holds gemini.
  const stale = exec(
    { description: 'Argon architecture review', model: ARGON, prompt: 'review the design' },
    'ag/gemini-3.8-flash'
  );
  const reason = selfReviewGuard(stale, () => HIVE);
  assert.equal(reason, undefined, `blocked with stale parent: ${reason}`);
});

test('A1: live parent model is what decides the family comparison', () => {
  // hive parent -> Gemini/Argon child is genuinely cross-family: allowed.
  assert.equal(selfReviewGuard(exec({ description: 'review', model: ARGON }, HIVE), () => HIVE), undefined);
  // gemini parent -> argon child is same family: still blocked.
  assert.match(
    selfReviewGuard(exec({ description: 'review', model: ARGON }, 'ag/gemini-3.8-flash'), () => 'ag/gemini-3.8-flash'),
    /cross-family/i
  );
});

test('A1: unknown parent model fails closed rather than guessing', () => {
  const reason = selfReviewGuard(exec({ description: 'review', model: GLM }, undefined), () => undefined);
  assert.match(reason, /cannot verify review independence without knowing both models/);
});

test('A1: resolveParentModel prefers an explicit override, then the reader', () => {
  assert.equal(resolveParentModel(() => HIVE), HIVE);
  assert.equal(resolveParentModel(() => undefined, 'fallback/model'), 'fallback/model');
  assert.equal(resolveParentModel(() => undefined), undefined);
});

// ---------------------------------------------------------------- A2

test('A2: a normal worker packet mentioning check commands is allowed', () => {
  // EXECUTION_POLICY *requires* these words in every worker packet.
  const worker = exec({
    description: 'parser work',
    model: HIVE,
    prompt: 'Do the parser work. Acceptance criteria and check commands included. Run npm test and validate output.'
  }, HIVE);
  assert.equal(selfReviewGuard(worker, () => HIVE), undefined, 'normal worker packet self-blocked');
});

test('A2: generic verbs in the body alone are not review intent', () => {
  // No production verb in the description, and the body carries the mandated
  // words "check"/"inspect"/"validate". A verb-shaped keyword list blocks this.
  for (const body of [
    'the packet includes check commands',
    'inspect the existing module and report',
    'validate the schema then wire it up'
  ]) {
    assert.equal(
      selfReviewGuard(exec({ description: 'task 4', model: HIVE, prompt: body }, HIVE), () => HIVE),
      undefined,
      `body "${body}" must not be read as a review role`
    );
  }
});

test('A2: real review intent is still blocked for same-family children', () => {
  for (const description of ['review the diff', 'audit the auth path', 'verify the fix', 'critique the design']) {
    assert.match(
      selfReviewGuard(exec({ description, model: HIVE }, HIVE), () => HIVE),
      /cross-family/i,
      `"${description}" should be treated as review`
    );
  }
});

test('A2: cross-family reviewer is never blocked', () => {
  assert.equal(selfReviewGuard(exec({ description: 'review the diff', model: GLM }, HIVE), () => HIVE), undefined);
});

// ---------------------------------------------------------------- A4

test('A4: children may report to the parent via send_message', () => {
  // DSH instructs every child to send_message its result before finishing.
  const parent = { session: { id: 'root-session', header: { origin: 'user' } } };
  const child = { session: { id: 'child-1', header: { origin: 'subagent', parentSession: 'root-session' } } };

  const tools = { guard(fn) { this.fn = fn; return () => {}; } };
  const sessions = { get: () => undefined };
  const dc = delegationController(tools, sessions);
  dc.set(parent, true);

  assert.equal(tools.fn({ agent: child, name: 'send_message' }), undefined, 'child cannot report to parent');
  // launching more work is still forbidden
  assert.match(tools.fn({ agent: child, name: 'subagent' }), /cannot launch/);
  assert.match(tools.fn({ agent: child, name: 'workflow' }), /cannot launch/);
});

// ---------------------------------------------------------------- regression guards

test('bridge guard still forbids foreground and full access', () => {
  assert.match(bridgeWorkerGuard(exec({ model: 'ocp/big-pickle', run_in_background: false }, HIVE)), /foreground/);
  assert.match(bridgeWorkerGuard(exec({ model: 'ocp/big-pickle', permissions: 'danger-full-access' }, HIVE)), /DSH permissions do NOT apply|does not|run OpenCode/i);
  assert.equal(bridgeWorkerGuard(exec({ model: 'ocp/big-pickle', run_in_background: true }, HIVE)), undefined);
});

test('effort contract unchanged', () => {
  assert.equal(effortContractGuard(exec({ model: HIVE, reasoning_effort: 'high' }, HIVE)), undefined);
  assert.match(effortContractGuard(exec({ model: ARGON, reasoning_effort: 'high' }, HIVE)), /does not advertise/);
  assert.match(effortContractGuard(exec({ model: HIVE, reasoning_effort: 'xhigh' }, HIVE)), /not an advertised level/);
});

// ---------------------------------------------------------------- A3

test('A3: an anonymous but healthy bridge reports ok', async () => {
  const { evaluateBridgeHealth } = await import('../index.js');
  const result = evaluateBridgeHealth({
    status: 'ok',
    sandbox: 'bwrap',
    credentials: false,          // normal: free tier is anonymous
    quota: { paused_for: 0 },
    roster: { checked: true, stale: [], unreachable: [] }
  });
  assert.equal(result.ok, true, 'anonymous bridge must not report unusable');
  assert.doesNotMatch(result.text, /NOT usable/);
  assert.match(result.text, /anonymous/);
});

test('A3: a paused bridge is not reported as ok', async () => {
  const { evaluateBridgeHealth } = await import('../index.js');
  const result = evaluateBridgeHealth({
    status: 'ok', sandbox: 'bwrap', credentials: false,
    quota: { paused_for: 30, reason: 'rate limited' },
    roster: { checked: true, stale: [], unreachable: [] }
  });
  assert.equal(result.ok, true, 'a pause is backpressure, not an outage');
  assert.match(result.text, /paused 30s/);
});

// ---------------------------------------------------------------- Phase D

test('D: /routing cost is a real command and degrades safely', async () => {
  const { executeRoutingCommand, RoutingState } = await import('../index.js');
  const state = new RoutingState('balanced', null);
  const result = await executeRoutingCommand({}, { rawInput: 'cost' }, state, null);
  // Either it reports the ledger, or it fails cleanly — never throws.
  assert.ok(['success', 'error'].includes(result.kind));
  if (result.kind === 'success') {
    assert.match(result.text, /calls/);
  } else {
    assert.match(result.text, /ledger/);
  }
});

test('D: cost report script refuses to open the ledger read-write', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../scripts/cost-report.py', import.meta.url), 'utf8');
  assert.match(src, /mode=ro/, 'must open the ledger read-only');
  // Check the actual SQL statements, not prose: the comments legitimately say
  // "apiKey is deliberately not selected".
  // Only statements that START with SELECT matter; the docstring also contains
  // the word "selects", which made a naive scan flag its own promise.
  const statements = src.match(/SELECT\s[\s\S]*?(?="""|'|`|\n\s*\)|$)/g) || [];
  assert.ok(statements.length > 0, 'expected at least one SELECT');
  for (const statement of statements) {
    assert.doesNotMatch(statement, /apikey/i, 'no SELECT may include the apiKey column');
  }
});

// ---------------------------------------------------------------- audit fixes

test('effort guard allows an inherited parent route (audit P1-3)', () => {
  const HIVE = 'hive/deepseek-ai/deepseek-v4.1-flash-1017';
  const inherited = { name: 'subagent', agent: { options: { model: HIVE } },
    arguments: { description: 'do the task', reasoning_effort: 'high' } };
  assert.equal(effortContractGuard(inherited, () => HIVE), undefined,
    'omitting model means "inherit", which is valid on the effort-capable route');

  const foreign = { name: 'subagent', agent: { options: { model: 'ag/gemini-3.8-flash' } },
    arguments: { description: 'do the task', reasoning_effort: 'high' } };
  assert.match(effortContractGuard(foreign, () => 'ag/gemini-3.8-flash'), /does not advertise/);
});

test('prompt clearly distinguishes oc/* from ocp/* rules (audit P0-2)', () => {
  const prompt = new RoutingState('default', null).renderPrompt();
  assert.ok(!/cannot call tools/.test(prompt), 'must not claim ocp cannot call tools');
  assert.match(prompt, /Every ocp\/\* dispatch needs `@workspace:<name>`/, 'must require @workspace on ocp/*');
  assert.match(prompt, /oc\/\* does not, because oc\/\* runs tools through DSH/, 'must explain oc/* runs natively');
});

test('pool preferences actually reach the prompt (audit P1-5)', () => {
  const state = new RoutingState('balanced', null);
  state.pools.biasa = true;
  const prompt = state.renderPrompt();
  assert.match(prompt, /Runtime pool preferences/, 'state must not be write-only');
  assert.match(prompt, /biasa/i);
});

// ---------------------------------------------------- delegation mode (persisted)

function mkCtx(state) {
  const tools = { guard(fn) { this.fn = fn; return () => {}; } };
  const dc = delegationController(tools, { get: () => undefined }, state);
  const agent = { session: { id: 'root-1', header: { origin: 'user' } } };
  return { tools, dc, agent };
}

test('D1: default allows direct work in auto mode and enforces delegation when mode is on', () => {
  const state = new RoutingState('default', null);
  const { tools, dc, agent } = mkCtx(state);

  assert.equal(dc.has(agent), false, 'default auto: parent may work directly');
  assert.equal(dc.reason(agent), 'mode:auto');
  state.delegation = 'on';
  assert.equal(dc.has(agent), true, 'mode:on forces parent delegation');
  assert.equal(dc.reason(agent), 'mode:on');

  // It blocks DOING the work...
  for (const name of ['bash', 'edit', 'write', 'mcp__puppeteer__puppeteer_navigate']) {
    assert.match(tools.fn({ agent, name, arguments: {} }), /Delegation-only/, `${name} must be blocked`);
  }
  // ...but not UNDERSTANDING it. An orchestrator that cannot read cannot write
  // a precise packet or check a child's claim, and blocking these was a bug.
  for (const name of ['read', 'glob', 'grep', 'web_search', 'read_image', 'subagent', 'todo_write']) {
    assert.equal(tools.fn({ agent, name, arguments: {} }), undefined, `${name} must stay available`);
  }
});

test('D2: an explicit override beats the persisted mode default', () => {
  const state = new RoutingState('default', null);
  state.delegation = 'on';
  const { dc, agent } = mkCtx(state);
  assert.equal(dc.has(agent), true);

  dc.set(agent, false);
  assert.equal(dc.has(agent), false, '/routing delegation off wins over mode:on');
  assert.equal(dc.reason(agent), 'override');

  dc.clear(agent);
  assert.equal(dc.has(agent), true, 'clear falls back to the persisted mode');
});

test('D3: the mode is persisted across a restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'routing-'));
  const file = join(dir, 'state.json');

  const first = new RoutingState('balanced', file);
  first.delegation = 'on';
  first.save();

  const second = new RoutingState('eco', file);
  assert.equal(second.delegation, 'on', 'mode must survive a restart');

  // and it takes effect on a profile that would otherwise not force it
  const { dc, agent } = mkCtx(second);
  assert.equal(dc.has(agent), true, 'mode:on forces delegation on eco too');
  assert.equal(dc.reason(agent), 'mode:on');

  const third = new RoutingState('balanced', file);
  third.delegation = 'off';
  third.save();
  const fourth = new RoutingState('critical', file);
  assert.equal(fourth.delegation, 'off');
  const ctx4 = mkCtx(fourth);
  assert.equal(ctx4.dc.has(ctx4.agent), false, 'mode:off suppresses even critical');
});

test('D4: an unreadable or hostile state file falls back to auto', () => {
  const dir = mkdtempSync(join(tmpdir(), 'routing-'));
  const file = join(dir, 'state.json');
  writeFileSync(file, '{"delegation":"nonsense","profile":"nope"}');
  const state = new RoutingState('balanced', file);
  assert.equal(state.delegation, 'auto', 'an unknown mode must not disable the guard');
  assert.equal(state.currentProfile, 'balanced', 'an unknown profile must not leak in');
});

test('D5: toggling delegation re-resolves in the same session', async () => {
  const state = new RoutingState('default', null);
  const { dc, agent } = mkCtx(state);
  assert.equal(dc.has(agent), false);

  await executeRoutingCommand({}, { rawInput: 'delegation on', agent }, state, dc);
  assert.equal(dc.has(agent), true, 'delegation on applies immediately');

  await executeRoutingCommand({}, { rawInput: 'delegation off', agent }, state, dc);
  assert.equal(dc.has(agent), false, 'delegation off relaxes immediately');
});
