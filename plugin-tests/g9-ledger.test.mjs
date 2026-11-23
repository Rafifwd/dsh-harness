/**
 * The guard ledger — the evidence a warn-mode rollout needs.
 *
 * ## The defect this catches
 *
 * `apply()` never passed a `record` sink, so `record` fell back to a no-op and
 * EVERY guard decision was discarded. `path guard` ships in `warn` mode
 * precisely to collect false-positive data before switching to `block`; with no
 * ledger there was no data, so the switch could never be justified and the guard
 * stayed permanently inert.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { LedgerStore, defaultLedgerPath } = await import(
  new URL('../v3/plugin/persistence.mjs', import.meta.url)
);

function inTemp(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a ledger entry is appended as one JSON line', () => {
  inTemp((dir) => {
    const path = join(dir, 'ledger.jsonl');
    const ledger = new LedgerStore(path);
    assert.equal(ledger.write({ kind: 'review-gate', code: 'SAME_FAMILY' }), true);

    const lines = readFileSync(path, 'utf8').trim().split('\n');
    assert.equal(lines.length, 1, 'exactly one line per record');
    const parsed = JSON.parse(lines[0]);
    assert.equal(parsed.kind, 'review-gate');
    assert.equal(parsed.code, 'SAME_FAMILY');
    assert.ok(parsed.ts, 'every entry is timestamped');
    assert.equal(parsed.pid, process.pid, 'the writing process is recorded');
  });
});

test('entries accumulate rather than replacing each other', () => {
  inTemp((dir) => {
    const path = join(dir, 'ledger.jsonl');
    const ledger = new LedgerStore(path);
    for (let i = 0; i < 5; i += 1) ledger.write({ kind: 'path', n: i });

    const lines = readFileSync(path, 'utf8').trim().split('\n');
    assert.equal(lines.length, 5, 'the ledger is a history, not a snapshot');
    assert.deepEqual(lines.map((l) => JSON.parse(l).n), [0, 1, 2, 3, 4],
      'order is preserved');
  });
});

test('an oversized field is truncated, not copied whole', () => {
  inTemp((dir) => {
    const path = join(dir, 'ledger.jsonl');
    const ledger = new LedgerStore(path);
    ledger.write({ kind: 'prompt', prompt: 'x'.repeat(5000) });

    const parsed = JSON.parse(readFileSync(path, 'utf8').trim());
    assert.ok(parsed.prompt.length <= 401,
      `a ledger entry is a breadcrumb, got ${parsed.prompt.length} chars`);
    assert.ok(parsed.prompt.endsWith('…'), 'truncation is visible');
  });
});

test('null and undefined fields are dropped, not written as junk', () => {
  inTemp((dir) => {
    const path = join(dir, 'ledger.jsonl');
    const ledger = new LedgerStore(path);
    ledger.write({ kind: 'x', a: null, b: undefined, c: 0, d: false });

    const parsed = JSON.parse(readFileSync(path, 'utf8').trim());
    assert.ok(!('a' in parsed), 'null is omitted');
    assert.ok(!('b' in parsed), 'undefined is omitted');
    assert.equal(parsed.c, 0, 'zero is a real value and is kept');
    assert.equal(parsed.d, false, 'false is a real value and is kept');
  });
});

test('a write failure is reported, never thrown', () => {
  // A guard that cannot log must still guard.
  //
  // The failure is induced by making the PARENT a regular file (ENOTDIR/EEXIST)
  // rather than by using an unwritable system path: a path under /proc makes the
  // syscall block instead of failing, which hangs the suite rather than testing
  // anything.
  inTemp((dir) => {
    const blocker = join(dir, 'blocker');
    writeFileSync(blocker, 'x');
    const ledger = new LedgerStore(join(blocker, 'ledger.jsonl'));
    assert.doesNotThrow(() => ledger.write({ kind: 'x' }));
    assert.equal(ledger.write({ kind: 'x' }), false, 'failure is reported as false');
    assert.ok(ledger.lastError, 'the reason is kept for inspection');
  });
});

test('the file rotates instead of growing without bound', () => {
  inTemp((dir) => {
    const path = join(dir, 'ledger.jsonl');
    writeFileSync(path, 'x'.repeat(2048));
    const ledger = new LedgerStore(path);
    assert.equal(ledger.rotateIfNeeded(1024), true, 'an oversized file rotates');
    assert.ok(existsSync(`${path}.1`), 'the previous generation is kept');
    assert.equal(existsSync(path), false, 'the live file starts fresh');
  });
});

test('a small file is left alone', () => {
  inTemp((dir) => {
    const path = join(dir, 'ledger.jsonl');
    const ledger = new LedgerStore(path);
    ledger.write({ kind: 'small' });
    assert.equal(ledger.rotateIfNeeded(1024 * 1024), false, 'no rotation under the limit');
    assert.ok(existsSync(path));
  });
});

test('the default ledger path lives outside any workspace', () => {
  const path = defaultLedgerPath();
  assert.ok(path.endsWith('.jsonl'), `expected a jsonl path, got ${path}`);
  assert.ok(!path.includes('/Projects/'), 'it must not live in a project workspace');
});

test('the controller exposes a settable sink, and apply() installs one', async () => {
  // The actual defect: no sink was ever passed, so `record` was a no-op.
  const { makeGuard } = await import('./harness.mjs');
  const g = await makeGuard({ profile: 'default', statePath: null });
  assert.equal(typeof g.controller.setRecordSink, 'function',
    'the controller must let apply() attach the ledger after construction');

  const seen = [];
  g.controller.setRecordSink((entry) => seen.push(entry));

  // A warn-mode violation must reach the sink.
  const warn = await makeGuard({ profile: 'default', statePath: null, enforce: 'warn', pathEnforce: 'warn' });
  const collected = [];
  warn.controller.setRecordSink((entry) => collected.push(entry));
  const agent = { session: { id: 'root-ledger', header: { origin: 'user', parentSession: null } }, options: { model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' } };
  warn.evaluate({ name: 'write', arguments: { path: '/etc/passwd' }, agent });

  assert.ok(collected.length > 0,
    'a warn-mode decision must reach the sink, or the rollout has no evidence');
  assert.ok(seen.length === 0, 'and it must not leak into another controller');
});

test('apply() sends a warn-mode decision all the way to a ledger file', async () => {
  // End-to-end through the REAL plugin: guard -> controller -> ledger file.
  // Everything before this tested pieces; the production defect was that the
  // pieces were never connected, so every decision was silently dropped.
  const fs = await import('node:fs');
  const { mkdtempSync, readFileSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'ledger-e2e-'));
  const ledgerPath = join(dir, 'ledger.jsonl');

  const previous = process.env.ROUTING_GUARD_LEDGER;
  process.env.ROUTING_GUARD_LEDGER = ledgerPath;
  try {
    const { PLUGIN_PATH } = await import('./harness.mjs');
    // Fresh module instance so apply() reads the env var.
    const mod = await import(`${PLUGIN_PATH}?ledger-e2e=${Date.now()}`);

    let guardFn = null;
    const ctx = {
      tools: { guard(fn) { guardFn = fn; return () => {}; } },
      sessions: { get: () => undefined, list: () => [] },
      tuiCommandTrees: { register() {} },
      commands: { register() {} },
      systemPrompt: { section() {} },
      effect(fn) { const r = fn(); return r; },
      on() { return () => {}; }
    };
    await mod.apply(ctx, {});
    assert.equal(typeof guardFn, 'function', 'apply() must register the guard');

    const agent = {
      session: { id: 'ledger-e2e', header: { origin: 'user', parentSession: null } },
      options: { model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' }
    };
    // A write outside the workspace: allowed in warn mode, but RECORDED.
    guardFn({ name: 'write', arguments: { path: '/etc/passwd' }, agent });

    assert.equal(fs.existsSync(ledgerPath), true,
      'the ledger file must exist after a warn-mode decision');
    const entries = readFileSync(ledgerPath, 'utf8').trim().split('\n').filter(Boolean);
    assert.ok(entries.length >= 1, 'at least one entry must be written');
    const first = JSON.parse(entries[0]);
    assert.ok(first.code || first.kind, 'the entry names the rule that fired');
  } finally {
    if (previous === undefined) delete process.env.ROUTING_GUARD_LEDGER;
    else process.env.ROUTING_GUARD_LEDGER = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});
