/**
 * P0 — the repeat guard.
 *
 * ## The defect, from a measured regression
 *
 * A session (`b8ab8a8e`) called `update_goal` four times in a row. Each payload
 * differed in `blocked_reason`, so the model believed it was making progress,
 * and each call returned the SAME error text. Nothing looked at the sequence, so
 * the loop cost four round trips and ended with no goal state change. The fix is
 * not to watch the payload — that is what the model changes — but the ERROR
 * signature, which is what it cannot change by rewording.
 *
 * ## Why the whitelist is asserted
 *
 * `read`, `glob`, `grep`, `bash` and `web_fetch` must stay free. TDD itself runs
 * a suite that is red on purpose: a repeat guard over the tools used to observe
 * a failure would block the very loop that is supposed to turn it green.
 *
 * ## Why the LRU cap is asserted
 *
 * A hostile or merely confused session can produce unlimited distinct error
 * text. An unbounded map in a long-lived plugin process is a slow leak with the
 * same shape as the 5.8 MB state file this work is cleaning up.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGuard, makeAgent, makeSessions, toolExec, loadPlugin, WORKSPACE_ROOT } from './harness.mjs';
import { join } from 'node:path';

let rg = {};
let loadError = null;
try {
  rg = await import(new URL('../v3/plugin/repeat-guard.mjs', import.meta.url));
} catch (error) {
  loadError = error;
}

function requireModule() {
  if (!rg.RepeatTracker || !rg.normalizeErrorSignature) {
    assert.fail(
      'v3/plugin/repeat-guard.mjs must export RepeatTracker and normalizeErrorSignature'
      + (loadError ? ` (import failed: ${loadError.message})` : '')
    );
  }
}

function tracker(overrides = {}) {
  requireModule();
  return new rg.RepeatTracker(overrides);
}

const ERR = 'Error: Invalid update_goal payload: action "blocked" does not accept "objective"';

/** One call: the pre-execution check, then (if allowed) the recorded failure. */
function attempt(t, { sessionId = 'root-p0', toolName = 'update_goal', errorText = ERR } = {}) {
  const decision = t.check({ sessionId, toolName });
  if (decision === undefined) t.recordResult({ sessionId, toolName, isError: true, errorText });
  return decision;
}

// ─────────────────────────────────────────────────────────── the core behaviour

test('the 4th identical failure is blocked while 1-3 reach execution', () => {
  requireModule();
  const t = tracker();
  const decisions = [];
  for (let i = 1; i <= 4; i += 1) decisions.push(attempt(t));

  assert.equal(decisions[0], undefined, 'attempt 1 must reach execution');
  assert.equal(decisions[1], undefined, 'attempt 2 must reach execution');
  assert.equal(decisions[2], undefined, 'attempt 3 must reach execution');
  assert.ok(decisions[3], 'attempt 4 must be blocked');
});

test('regression b8ab8a8e: a differing payload with an identical error text still blocks', () => {
  requireModule();
  const t = tracker();
  // The model changes `blocked_reason` each time. The tracker never sees the
  // payload, only the error it produced, which is what makes this robust.
  for (let i = 0; i < 3; i += 1) {
    assert.equal(attempt(t), undefined, `attempt ${i + 1} with reason "${`r${i}`}" must pass`);
  }
  const blocked = attempt(t);
  assert.ok(blocked, 'the 4th call with the same error text must be blocked');
});

test('the block message names the tool, the count and the recovery', () => {
  requireModule();
  const t = tracker();
  for (let i = 0; i < 4; i += 1) {
    const decision = attempt(t);
    if (!decision) continue;
    const text = String(decision);
    assert.match(text, /update_goal/, 'the message must name the tool');
    assert.match(text, /3/, 'the message must state how many times it failed');
    assert.match(text, /<n>|change approach|fix the payload/i,
      `the message must name the recovery, got: ${text}`);
    assert.match(text, /change approach/i, `expected "change approach", got: ${text}`);
    return;
  }
  assert.fail('the 4th identical failure was never blocked');
});

test('a different error signature does not count toward the same key', () => {
  requireModule();
  const t = tracker();
  assert.equal(attempt(t), undefined);
  assert.equal(attempt(t), undefined);
  assert.equal(attempt(t, { errorText: 'Error: a completely different failure' }), undefined,
    'a new signature starts its own counter');
});

test('a success resets the counter for that tool', () => {
  requireModule();
  const t = tracker();
  attempt(t);
  attempt(t);
  t.recordResult({ sessionId: 'root-p0', toolName: 'update_goal', isError: false, errorText: '' });
  for (let i = 0; i < 3; i += 1) {
    assert.equal(attempt(t), undefined, `post-reset attempt ${i + 1} must pass`);
  }
  assert.ok(attempt(t), 'the 5th post-reset call must block again');
});

// ─────────────────────────────────────────────────────────────── the whitelist

test('tools outside the guarded set are never tracked', () => {
  requireModule();
  const t = tracker();
  for (const toolName of ['bash', 'read', 'grep', 'glob', 'web_fetch']) {
    for (let i = 0; i < 10; i += 1) {
      const decision = t.check({ sessionId: 'root-free', toolName });
      assert.equal(decision, undefined,
        `${toolName} must never be blocked, got: ${decision}`);
      t.recordResult({ sessionId: 'root-free', toolName, isError: true, errorText: ERR });
    }
  }
  assert.equal(t.size('root-free'), 0, 'an exempt tool must not occupy tracked memory');
  assert.ok(rg.REPEAT_GUARDED_TOOLS.has('update_goal'), 'update_goal is guarded');
  assert.ok(rg.REPEAT_GUARDED_TOOLS.has('write'), 'write is guarded');
  assert.ok(!rg.REPEAT_GUARDED_TOOLS.has('bash'), 'bash is exempt');
});

// ───────────────────────────────────────────────────────────── session isolation

test('sessions are isolated from each other', () => {
  requireModule();
  const t = tracker();
  for (let i = 0; i < 3; i += 1) {
    assert.equal(attempt(t, { sessionId: 'session-A' }), undefined);
    assert.equal(attempt(t, { sessionId: 'session-B' }), undefined);
  }
  const a = attempt(t, { sessionId: 'session-A' });
  const b = attempt(t, { sessionId: 'session-B' });
  assert.ok(a, "session-A's 4th failure must block");
  assert.ok(b, "session-B's 4th failure must also block, independently");
});

test("one session's failures never block another", () => {
  requireModule();
  const t = tracker();
  for (let i = 0; i < 3; i += 1) attempt(t, { sessionId: 'session-A' });
  assert.equal(attempt(t, { sessionId: 'session-B' }), undefined,
    'session-B has no history of its own and must pass');
});

/**
 * Build a guard whose tracker THIS test owns.
 *
 * `makeGuard` forwards a fixed option set and deliberately does not leak the
 * whole bag through, so the repeat-guard tests build the controller directly.
 * That is also the honest proof that `repeatTracker` is a supported option: the
 * construction below is exactly what a host does, minus the fakes.
 */
async function guardWith(trackerImpl, {
  sessions = makeSessions({ 'root-chain-p0': { origin: 'user', parentSession: null } }),
  statePath = null
} = {}) {
  const mod = await loadPlugin();
  let captured = null;
  const tools = {
    guard(fn) {
      captured = fn;
      return () => { captured = null; };
    }
  };
  const state = {
    currentProfile: 'default',
    delegation: 'auto',
    getProfile() { return { id: 'default', maxActiveChildren: 2 }; },
    save() {}
  };
  const controller = mod.delegationController(tools, sessions, state, {
    pathEnforce: 'block',
    workspaceRoot: process.cwd(),
    statePath,
    enforce: 'block',
    repeatTracker: trackerImpl
  });
  return { controller, evaluate: (exec) => captured(exec) };
}

// ──────────────────────────────────────────────────────────── bounded memory

test('the tracked-signature set is capped with LRU eviction', () => {
  requireModule();
  const cap = 200;
  const t = tracker({ maxTracked: cap });
  // Distinct LETTER suffixes, not numbers: `\b\d+\b` collapses every numeric
  // variant into `<n>`, so a numeric flood would be ONE signature — which is
  // correct normalisation and a useless memory test.
  const suffix = (i) => {
    let out = '';
    let n = i;
    do {
      out = String.fromCharCode(97 + (n % 26)) + out;
      n = Math.floor(n / 26) - 1;
    } while (n >= 0);
    return out;
  };
  for (let i = 0; i < 300; i += 1) {
    t.recordResult({
      sessionId: 'session-cap',
      toolName: 'write',
      isError: true,
      errorText: `Error: distinct failure ${suffix(i)} while writing`
    });
  }
  assert.ok(t.size('session-cap') <= cap,
    `memory must stay bounded at ${cap}, got ${t.size('session-cap')}`);

  // The NEWEST signatures still enforce: the cap must not evict what is live.
  // A signature created AFTER the 300-row flood must still reach its threshold.
  const fresh = 'Error: a brand new failure that appeared after the flood';
  const decisions = [];
  for (let i = 0; i < 4; i += 1) {
    decisions.push(t.check({ sessionId: 'session-cap', toolName: 'write' }));
    t.recordResult({
      sessionId: 'session-cap', toolName: 'write', isError: true, errorText: fresh
    });
  }
  assert.equal(decisions[0], undefined, 'a fresh signature must pass its 1st attempt');
  assert.equal(decisions[1], undefined, 'a fresh signature must pass its 2nd attempt');
  assert.equal(decisions[2], undefined, 'a fresh signature must pass its 3rd attempt');
  assert.ok(decisions[3], 'the newest signature must still block at its 4th failure');
});

// ────────────────────────────────────────────────────────── signature parity

test('uuid and integer substitution match the audit normaliser literally', () => {
  requireModule();
  const raw = 'Error: cannot read "/tmp/2d9c1f3a-1111-2222-3333-444455556666/out.txt"'
    + ': not found after 30 s (attempt 2, limit 30s)';
  const sig = rg.normalizeErrorSignature('read', raw);
  assert.ok(sig.includes('<uuid>'), `expected the <uuid> placeholder, got: ${sig}`);
  assert.ok(sig.includes('after <n> s'), `expected a standalone integer to become <n>, got: ${sig}`);
  assert.ok(sig.includes('attempt <n>'), `expected the attempt count to become <n>, got: ${sig}`);
  assert.ok(sig.includes('limit 30s'),
    `"30s" is not a standalone integer and must survive, got: ${sig}`);
  assert.ok(sig.startsWith('read::'), `expected the tool prefix, got: ${sig}`);

  // Two different runs of the same failure must collapse to one signature.
  const other = 'Error: cannot read "/tmp/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/out.txt"'
    + ': not found after 45 s (attempt 7, limit 30s)';
  assert.equal(
    rg.normalizeErrorSignature('read', other),
    sig,
    'the same failure with different ids and numbers must produce ONE signature'
  );

  assert.equal(rg.normalizeErrorSignature('write', ''), 'write::',
    'an empty error text is still a signature');
  assert.equal(
    rg.normalizeErrorSignature('x', 'a'.repeat(500)).length,
    'x::'.length + 160,
    'a long error text is truncated to 160 characters'
  );
});

// ────────────────────────────────────────────────────────── the ledger sink

test('every block is reported through the optional record sink', () => {
  requireModule();
  const recorded = [];
  const t = tracker({ record: (entry) => recorded.push(entry) });
  for (let i = 0; i < 4; i += 1) attempt(t);
  assert.equal(recorded.length, 1, `expected exactly one ledger entry, got ${recorded.length}`);
  assert.equal(recorded[0].kind, 'repeat-guard', 'the entry must be identifiable');
  assert.equal(recorded[0].toolName, 'update_goal');
  assert.ok(recorded[0].signature.startsWith('update_goal::'), 'the signature is recorded');
});

test('warn mode reports but does not block', () => {
  requireModule();
  const recorded = [];
  const t = tracker({ record: (entry) => recorded.push(entry) });
  for (let i = 0; i < 3; i += 1) {
    assert.equal(t.check({ sessionId: 'root-warn-p0', toolName: 'update_goal' }), undefined);
    t.recordResult({
      sessionId: 'root-warn-p0', toolName: 'update_goal', isError: true, errorText: ERR
    });
  }
  const decision = t.check({ sessionId: 'root-warn-p0', toolName: 'update_goal', mode: 'warn' });
  assert.equal(decision, undefined, 'warn mode must allow the call');
  assert.equal(recorded.length, 1, 'warn mode must still record the decision');
  assert.equal(recorded[0].enforced, false, 'the entry must say it was not enforced');
});

// ────────────────────────────────────────────────────────── through the chain

test('the real guard chain blocks the 4th identical failure', async () => {
  requireModule();
  const injected = new rg.RepeatTracker();
  const g = await guardWith(injected);
  const agent = makeAgent({ sessionId: 'root-chain-p0' });

  const exec = toolExec({
    agent,
    name: 'edit',
    args: { file_path: join(WORKSPACE_ROOT, 'AGENTS.md'), old_string: 'a', new_string: 'b' }
  });

  for (let i = 0; i < 3; i += 1) {
    assert.equal(g.evaluate(exec), undefined, `call ${i + 1} must reach execution`);
    injected.recordResult({
      sessionId: 'root-chain-p0',
      toolName: 'edit',
      isError: true,
      errorText: 'Error: file changed since it was read - re-read the file, then retry'
    });
  }
  const blocked = g.evaluate(exec);
  assert.ok(blocked, 'the chain must consult the repeat guard');
  assert.match(String(blocked), /change approach|repeat/i, `got: ${blocked}`);
});

test('the real guard chain never blocks an exempt tool', async () => {
  requireModule();
  const injected = new rg.RepeatTracker();
  const g = await guardWith(injected);
  const agent = makeAgent({ sessionId: 'root-chain-free' });
  const exec = toolExec({ agent, name: 'bash', args: { command: 'ls' } });

  for (let i = 0; i < 10; i += 1) {
    assert.equal(g.evaluate(exec), undefined, 'bash must stay free');
    injected.recordResult({
      sessionId: 'root-chain-free', toolName: 'bash', isError: true,
      errorText: 'Error: reasons is not defined'
    });
  }
});

test('the controller exposes a recordResult path for tools/result wiring', async () => {
  requireModule();
  const injected = new rg.RepeatTracker();
  const g = await guardWith(injected);
  assert.equal(typeof g.controller.recordToolResult, 'function',
    'the controller must expose recordToolResult for the host tools/result listener');

  const result = { isError: true, content: [{ type: 'text', text: ERR }] };
  for (let i = 0; i < 3; i += 1) {
    g.controller.recordToolResult({
      sessionId: 'root-p0-rt', toolName: 'update_goal', result
    });
  }
  const decision = injected.check({ sessionId: 'root-p0-rt', toolName: 'update_goal' });
  assert.ok(decision, 'a host error result must feed the tracker');
});

// ──────────────────────────────────────────── the INSTALLER step (throwaway copy)

/**
 * The installer must add the `tools/result -> RepeatTracker` wiring, and only
 * once.
 *
 * ## Why a throwaway copy
 *
 * `~/Projects/dsh-routingV2` is the operator's live plugin. Running `--apply`
 * against it from a test would rewrite a file the running harness depends on and
 * leave a `.bak-` behind on every run. So the test builds a copy inside
 * `v4/.tmp/`, points `ROUTING_PLUGIN_DIR` at it, and installs into that.
 *
 * ## Why import the result instead of grepping the text
 *
 * A wiring line that is present but throws at load is worse than a missing one:
 * a text assertion would pass while every guard is absent. The copy is imported
 * as a real module graph and the exported surface is checked through Node's
 * resolver, which is what the host does at boot.
 */
test('the installer wires the repeat guard into a throwaway copy, once', async () => {
  requireModule();
  const { spawnSync } = await import('node:child_process');
  const { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } = await import('node:fs');
  const { dirname, join, resolve } = await import('node:path');
  const { fileURLToPath, pathToFileURL } = await import('node:url');

  const HERE = dirname(fileURLToPath(import.meta.url));
  const WORKSPACE = resolve(HERE, '..');
  const INSTALLER = join(WORKSPACE, 'v3', 'install', 'apply-v3.mjs');
  const SOURCE_PLUGIN = join(WORKSPACE, 'v3', 'plugin');
  const workdir = resolve(join(WORKSPACE, 'v4', '.tmp', `p0-installer-${process.pid}`));

  assert.ok(existsSync(INSTALLER), `installer not found at ${INSTALLER}`);
  assert.ok(existsSync(SOURCE_PLUGIN), `plugin source not found at ${SOURCE_PLUGIN}`);
  // Removing a path computed from WORKSPACE and the pid: assert the resolved
  // location really is inside v4/.tmp before deleting anything.
  assert.ok(
    workdir.startsWith(join(WORKSPACE, 'v4', '.tmp') + '/'),
    'refusing to clean a path outside v4/.tmp'
  );

  try {
    mkdirSync(workdir, { recursive: true });
    const names = readdirSync(SOURCE_PLUGIN, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      // Old revisions of index.js, and real operator state, are never copied.
      .filter((name) => !name.includes('.bak-') && name !== 'routing-state.json')
      .filter((name) => name === 'index.js' || name === 'package.json' || name.endsWith('.mjs'));
    for (const name of names) cpSync(join(SOURCE_PLUGIN, name), join(workdir, name));

    // Construct the pre-state instead of asserting it.
    //
    // The copy carries whatever the REAL plugin carries. Before `--apply` ran
    // that meant no wiring; afterwards the wiring is there, and an assertion
    // would fail for the wrong reason — "the product is installed" reported as
    // "the installer is broken". The removal is BLOCK-level and syntax-checked,
    // because stripping single lines leaves continuation fragments behind and
    // turns a harness bug into a fake product bug.
    const sourceText = readFileSync(join(workdir, 'index.js'), 'utf8');
    // Remove the `tools/result` handler block (its comment banner plus the
    // registration), which is the only thing this packet adds here.
    const stripped = sourceText
      .replace(/\n(?:[ \t]*\/\/[^\n]*\n)+[ \t]*ctx\.on\('tools\/result',[^\n]*\n[ \t]*delegation\.recordToolResult\(\{ exec, result \}\);\n[ \t]*\}\);/, '');
    const fsMod = await import('node:fs');
    fsMod.writeFileSync(join(workdir, 'index.js'), stripped);
    assert.ok(
      !stripped.includes('delegation.recordToolResult('),
      'the constructed pre-state must have no wiring'
    );
    const syntax = spawnSync(process.execPath, ['--check', join(workdir, 'index.js')], { encoding: 'utf8' });
    assert.equal(syntax.status, 0,
      `the constructed pre-state must still parse: ${syntax.stderr}`);

    const run = (args) => spawnSync(process.execPath, [INSTALLER, ...args], {
      encoding: 'utf8',
      env: { ...process.env, ROUTING_PLUGIN_DIR: workdir }
    });

    // ── first run: the wiring and the module copy are added ─────────────────
    const first = run(['--apply']);
    const firstOut = `${first.stdout || ''}${first.stderr || ''}`;
    assert.equal(first.status, 0, `installer failed:\n${firstOut}`);
    // Accept BOTH outcomes: the step ran (`ok`) or it was already present
    // (`--`). Asserting only `ok` made this test fail once the real plugin was
    // installed — the step correctly reports "already done", which is the
    // idempotency the test is supposed to be checking, not a failure.
    assert.match(firstOut, /(?:ok|--)\s+repeat guard \(tools\/result -> RepeatTracker\)/,
      `installer must account for the repeat-guard step:\n${firstOut}`);
    assert.match(firstOut, /(?:ok|--)\s+re-export repeat guard \(P0\)/,
      `installer must account for the repeat-guard re-export:\n${firstOut}`);
    // Assert the GUARANTEE, not one of the two sentences that can express it.
    //
    // The copy step prints one line per module it actually rewrites, and
    // `--  modules already up to date` only when it rewrote nothing. A run in
    // which exactly one OTHER module changed (X5/WP-A changed
    // `protocol-router.mjs`) prints neither `repeat-guard.mjs` nor that
    // sentence while installing repeat-guard.mjs correctly — the assertion then
    // fails on wording, not on behaviour. So: the file must exist, and the
    // output must contain SOME copy report line.
    assert.ok(existsSync(join(workdir, 'repeat-guard.mjs')),
      `installer must ensure repeat-guard.mjs is present (controller.mjs imports it):\n${firstOut}`);
    assert.match(firstOut, /(?:copied|would copy|modules already up to date)/,
      `the copy step must account for its modules:\n${firstOut}`);

    const after = readFileSync(join(workdir, 'index.js'), 'utf8');
    assert.match(after, /delegation\.recordToolResult\(\{ exec, result \}\)/,
      'the tools/result listener must feed the tracker');
    assert.match(after, /REPEAT_GUARDED_TOOLS,/,
      'the repeat-guard exports must be installed');
    assert.match(after, /evaluateToolContractHints,/,
      'the S4b hint export must be installed');
    assert.ok(existsSync(join(workdir, 'repeat-guard.mjs')),
      'repeat-guard.mjs must be present in the installed plugin');

    // The existing dispatch listener must still be intact and unchanged: the new
    // observer is a SECOND listener, not a merge into the slot-release path.
    assert.match(after, /delegation\.settleLaunch\(\{ callId: exec\.callId, result \}\)/,
      'the slot-release listener must survive the insertion');

    // ── the copy really loads, with the new surface ─────────────────────────
    const installed = await import(pathToFileURL(join(workdir, 'index.js')).href);
    assert.equal(typeof installed.RepeatTracker, 'function',
      'the installed plugin must export RepeatTracker');
    assert.equal(typeof installed.normalizeErrorSignature, 'function',
      'the installed plugin must export normalizeErrorSignature');
    assert.equal(typeof installed.evaluateToolContractHints, 'function',
      'the installed plugin must export evaluateToolContractHints');
    assert.ok(installed.REPEAT_GUARDED_TOOLS instanceof Set,
      'the installed plugin must export the guarded-tool allowlist');

    // ── second run: nothing left to do ──────────────────────────────────────
    const second = run(['--apply']);
    const secondOut = `${second.stdout || ''}${second.stderr || ''}`;
    assert.match(secondOut, /repeat guard \(tools\/result -> RepeatTracker\) \(already done\)/,
      `the step must be idempotent, got:\n${secondOut}`);
    assert.equal(
      readFileSync(join(workdir, 'index.js'), 'utf8'),
      after,
      'the second run must not rewrite index.js'
    );
  } finally {
    rmSync(workdir, { recursive: true, force: true });
  }
});
