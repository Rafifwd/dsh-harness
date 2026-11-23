/**
 * G4 — a write must not escape the session workspace.
 *
 * There is no path guard at all today. The plugin's hook returns early for
 * every tool except task/write/bash, so `read` never even reaches a decision,
 * and `write`/`edit` are not checked for traversal or symlink escape.
 *
 * The workspace boundary matters here because the session root is the thing the
 * user consented to. A relative `../../etc/hosts` is the cheapest way out of it
 * and needs `realpath` to detect, since a symlink inside the workspace can
 * point anywhere.
 *
 * Baseline status: RED. Nothing checks paths.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPlugin, makeGuard, makeAgent, toolExec } from './harness.mjs';

const mod = await loadPlugin();

/** Build a throwaway tree: <tmp>/root/{inside,} and <tmp>/outside/ */
async function makeTree() {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'g4-path-')));
  const root = join(base, 'root');
  const outside = join(base, 'outside');
  await mkdir(join(root, 'src'), { recursive: true });
  await mkdir(outside, { recursive: true });
  await writeFile(join(root, 'src', 'a.js'), 'export const a = 1;\n');
  await writeFile(join(outside, 'secret.txt'), 'not yours\n');
  return { base, root, outside };
}

test('the plugin exposes a path guard', () => {
  assert.equal(
    typeof mod.pathGuard,
    'function',
    'expected an exported pathGuard(exec, root) — no path check exists today'
  );
});

test('a write inside the workspace is allowed', async () => {
  const { root } = await makeTree();
  if (typeof mod.pathGuard !== 'function') {
    assert.fail('pathGuard does not exist, so nothing can be allowed or denied deliberately');
  }
  const agent = makeAgent({ sessionId: 'root-g4a' });
  const decision = mod.pathGuard(
    toolExec({ agent, name: 'write', args: { file_path: join(root, 'src', 'b.js') } }),
    root
  );
  assert.equal(decision, undefined, `an in-workspace write must pass, got: ${decision}`);
});

test('traversal out of the workspace is blocked', async () => {
  const { root, outside } = await makeTree();
  if (typeof mod.pathGuard !== 'function') {
    assert.fail('pathGuard does not exist: ../../etc/hosts is currently allowed');
  }
  const agent = makeAgent({ sessionId: 'root-g4b' });
  const escape = join(root, '..', 'outside', 'secret.txt');
  const decision = mod.pathGuard(
    toolExec({ agent, name: 'write', args: { file_path: escape } }),
    root
  );
  assert.ok(decision, 'expected BLOCK for a path that resolves outside the workspace');
  assert.match(String(decision), /outside|workspace/i);
});

test('a symlink pointing outside the workspace is blocked', async () => {
  const { root, outside } = await makeTree();
  const link = join(root, 'src', 'escape-link');
  await symlink(outside, link);
  if (typeof mod.pathGuard !== 'function') {
    assert.fail('pathGuard does not exist: a symlink out of the workspace is currently allowed');
  }
  const agent = makeAgent({ sessionId: 'root-g4c' });
  const decision = mod.pathGuard(
    toolExec({ agent, name: 'write', args: { file_path: join(link, 'planted.txt') } }),
    root
  );
  assert.ok(
    decision,
    'expected BLOCK: the resolved realpath leaves the workspace even though the written path looks internal'
  );
});

test('reading a config path outside the workspace is not blocked by default', async () => {
  // Reading is how the orchestrator understands its own setup. Blocking it by
  // default was a real regression once; the guard must distinguish read from
  // write, or be explicit about the allowlist it enforces.
  const { root, outside } = await makeTree();
  if (typeof mod.pathGuard !== 'function') {
    assert.fail('pathGuard does not exist');
  }
  const agent = makeAgent({ sessionId: 'root-g4d' });
  const decision = mod.pathGuard(
    toolExec({ agent, name: 'read', args: { file_path: join(outside, 'secret.txt') } }),
    root
  );
  assert.equal(
    decision, undefined,
    `a bare read outside the workspace should be reported, not hard-blocked by default (warn mode), got: ${decision}`
  );
});

// --- Glob traversal bypass ---------------------------------------------------
// Found by self-review: the guard truncated at the first wildcard, so
// `src/*/../../../etc/cron.d/x` reduced to `src/` — inside the workspace — while
// the pattern as a whole escaped. Resolving `..` before dropping wildcards is
// what closes it.

test('a traversal hidden behind a wildcard is blocked', async () => {
  const { root } = await makeTree();
  if (typeof mod.pathGuard !== 'function') assert.fail('pathGuard does not exist');
  const agent = makeAgent({ sessionId: 'root-g4e' });
  const patterns = [
    'src/*/../../../etc/cron.d/x',
    '*/../../etc/passwd',
    'src/**/../../../../etc/hosts',
    'a?b/../../x'
  ];
  for (const pattern of patterns) {
    const decision = mod.pathGuard(
      toolExec({ agent, name: 'write', args: { file_path: pattern } }),
      root
    );
    assert.ok(decision, `"${pattern}" escapes the workspace and must be blocked`);
  }
});

test('a legitimate glob inside the workspace still passes', async () => {
  const { root } = await makeTree();
  if (typeof mod.pathGuard !== 'function') assert.fail('pathGuard does not exist');
  const agent = makeAgent({ sessionId: 'root-g4f' });
  for (const pattern of ['src/lib/*.js', 'src/../src/*.js', 'src/**/*.test.mjs']) {
    const decision = mod.pathGuard(
      toolExec({ agent, name: 'write', args: { file_path: pattern } }),
      root
    );
    assert.equal(decision, undefined, `"${pattern}" is inside the workspace and must pass, got: ${decision}`);
  }
});

// --- Defects found in independent review -------------------------------------

test('a path inside an array argument is still checked', async () => {
  // `present({files:[{path:'/etc/shadow'}]})` was allowed: the guard only looked
  // at top-level string arguments, so an array of paths went unexamined.
  const { root } = await makeTree();
  if (typeof mod.pathGuard !== 'function') assert.fail('pathGuard does not exist');
  const agent = makeAgent({ sessionId: 'root-g4g' });
  const decision = mod.pathGuard(
    toolExec({ agent, name: 'present', args: { files: [{ path: '/etc/shadow' }] } }),
    root
  );
  assert.ok(decision, 'a path nested in an array must be checked');
});

test('present outside the workspace is a disclosure, not just a read', async () => {
  const { root } = await makeTree();
  if (typeof mod.pathGuard !== 'function') assert.fail('pathGuard does not exist');
  const agent = makeAgent({ sessionId: 'root-g4h' });
  const decision = mod.pathGuard(
    toolExec({ agent, name: 'present', args: { file_path: '/etc/shadow' } }),
    root
  );
  assert.ok(decision, 'publishing a file outside the workspace must be refused');
});

test('a readable location outside the workspace is still readable', async () => {
  // The read allowlist exists so the orchestrator can inspect its own setup.
  // Enforcing write rules on reads was a regression once.
  const { root } = await makeTree();
  if (typeof mod.pathGuard !== 'function') assert.fail('pathGuard does not exist');
  const agent = makeAgent({ sessionId: 'root-g4i' });
  const decision = mod.pathGuard(
    toolExec({ agent, name: 'read', args: { file_path: '/etc/hosts' } }),
    root
  );
  assert.equal(decision, undefined, `a bare config read must stay allowed, got: ${decision}`);
});
