/**
 * Load test: apply() must register its surfaces against a realistic ctx without
 * throwing. A plugin that explodes in apply() takes the whole harness down, so
 * this is checked before any live profile points at it.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { apply, name, inject } from '../index.js';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function makeCtx() {
  const reg = { commands: [], trees: [], sections: [], effects: [], guards: [] };
  return {
    reg,
    tools: {
      guard(fn) {
        reg.guards.push(fn);
        return () => {};
      }
    },
    sessions: { get: () => undefined },
    commands: { register: cfg => reg.commands.push(cfg) },
    systemPrompt: { section: cfg => reg.sections.push(cfg) },
    tuiCommandTrees: { register: cfg => reg.trees.push(cfg) },
    tuiDialogs: undefined,
    on: () => () => {},
    effect: fn => reg.effects.push(fn)
  };
}

test('module exports the DSH contract', () => {
  assert.equal(name, 'dsh-routingV2');
  for (const surface of ['commands', 'systemPrompt', 'tuiDialogs', 'tuiCommandTrees', 'tools', 'sessions']) {
    assert.ok(inject.includes(surface), `must inject ${surface}`);
  }
});

test('apply registers command, prompt section, command tree, and guard', () => {
  const ctx = makeCtx();
  apply(ctx, { stateFile: null, ledgerFile: null });
  assert.ok(ctx.reg.commands.length >= 1);
  assert.ok(ctx.reg.commands.some(c => c.name === 'routing'));
  assert.equal(ctx.reg.sections.length, 1);
  assert.equal(ctx.reg.sections[0].name, 'routing:policy');
  assert.equal(ctx.reg.trees.length, 1);
  assert.equal(ctx.reg.trees[0].root, 'routing');
  assert.equal(ctx.reg.guards.length, 1);
  assert.ok(ctx.reg.effects.length >= 3);
});

test('prompt section renders policy text', () => {
  const ctx = makeCtx();
  apply(ctx, { stateFile: null, ledgerFile: null });
  const text = ctx.reg.sections[0].text();
  assert.match(text, /Adaptive Routing Policy/);
  assert.match(text, /W1 discover/);
});

test('command handler answers status through the real registration', async () => {
  const ctx = makeCtx();
  apply(ctx, { stateFile: null, ledgerFile: null });
  const routingCmd = ctx.reg.commands.find(c => c.name === 'routing');
  const result = await routingCmd.handler({ rawInput: 'status' });
  assert.equal(result.kind, 'success');
  assert.match(result.text, /Default/);
});

test('command tree offers profiles and bridge', () => {
  const ctx = makeCtx();
  apply(ctx, { stateFile: null, ledgerFile: null });
  const children = ctx.reg.trees[0].children(['routing']);
  const names = children.map(c => c.name);
  for (const expected of ['default', 'status', 'pools', 'pool', 'delegation', 'bridge', 'cost']) {
    assert.ok(names.includes(expected), `tree missing ${expected}`);
  }
});

test('apply refuses to run without the native guard surface', () => {
  const ctx = makeCtx();
  ctx.tools = {};
  assert.throws(() => apply(ctx, { stateFile: null, ledgerFile: null }), /tools\.guard/);
});

test('apply refuses to run without ctx.on', () => {
  const ctx = makeCtx();
  delete ctx.on;
  assert.throws(() => apply(ctx, { stateFile: null, ledgerFile: null }), /ctx\.on/);
});

test('registered guard enforces the effort contract end to end', () => {
  // Pin the parent route: the live resolver reads ~/.dsh-tui/model.json, so
  // without this the test's verdict changes when the user switches /model.
  // That is a genuine bug in the test, not in the guard — it broke the moment
  // the pinned model became ag/gemini-3.8-flash, a different family from the
  // DeepSeek child, which correctly makes the review ALLOWED.
  const prev = process.env.DSH_TUI_HOME;
  const dir = mkdtempSync(join(tmpdir(), 'dsh-tui-'));
  writeFileSync(join(dir, 'model.json'), JSON.stringify({
    provider: 'nine-router', model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017'
  }));
  process.env.DSH_TUI_HOME = dir;

  try {
  const ctx = makeCtx();
  apply(ctx, { stateFile: null, ledgerFile: null });
  const guard = ctx.reg.guards[0];
  const exec = (args) => ({ name: 'subagent', arguments: { provider: 'nine-router', ...args }, agent: { options: { model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' } } });
  assert.match(guard(exec({ model: 'ag/gemini-3.8-flash', reasoning_effort: 'high' })), /does not advertise/);
  assert.equal(guard(exec({ model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017', reasoning_effort: 'high' })), undefined);
  assert.match(guard(exec({ description: 'review the diff', model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' })), /cross-family/i);
  } finally {
    if (prev === undefined) delete process.env.DSH_TUI_HOME;
    else process.env.DSH_TUI_HOME = prev;
    rmSync(dir, { recursive: true, force: true });
  }
});
