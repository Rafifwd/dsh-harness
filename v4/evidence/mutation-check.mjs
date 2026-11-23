#!/usr/bin/env node
/**
 * Mutation check: a guard that cannot be made to FAIL is a guard that asserts nothing.
 *
 * ## Why this exists
 *
 * A green suite proves the tests and the code agree. It does NOT prove the
 * tests would NOTICE if the guard stopped working. A test that only asserts
 * `typeof x === 'function'` stays green when the function returns undefined,
 * and this project has that exact scar already (HANDOFF.md §6: "mutations that
 * killed the behaviour still passed the suite").
 *
 * So each mutation disables ONE guard and the covering tests must go RED.
 *
 * ## Why it mutates IN PLACE
 *
 * An earlier version copied `v3/plugin/` to a scratch directory and pointed
 * `ROUTING_PLUGIN` at the copy. Two mutations "survived" — not because the
 * tests were weak, but because several test files import
 * `../v3/plugin/<module>.mjs` DIRECTLY rather than through the `ROUTING_PLUGIN`
 * shim. The mutant was never loaded, so of course nothing went red. A mutation
 * harness that reports false holes is worse than no harness: it would teach the
 * next session to distrust honest tests.
 *
 * Real files, one at a time, with the original bytes restored in a `finally`
 * that also runs on SIGINT. Every mutation is verified applied (the anchor
 * appears exactly once) and verified restored (byte-for-byte) before the next
 * one starts.
 *
 * Usage: node v4/evidence/mutation-check.mjs [--verbose]
 * Exit:  0 all mutations killed, 1 at least one survived, 2 infrastructure error.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const PLUGIN = join(ROOT, 'v3', 'plugin');
const TESTS = join(ROOT, 'plugin-tests');
const SHIM = join(PLUGIN, 'index.js');
const verbose = process.argv.includes('--verbose');

/**
 * One mutation = one guard disabled, plus the test files that must notice.
 *
 * `find` must occur EXACTLY once. An anchor that no longer exists is an
 * infrastructure ERROR, not a pass: otherwise a refactor silently retires the
 * check and the guard looks covered forever.
 */
const MUTATIONS = [
  {
    name: 'repeat-guard: never block a repeat',
    file: 'repeat-guard.mjs',
    find: '    if (!worst) return undefined;',
    replace: '    if (worst) return undefined; // MUTATED: repeat guard never blocks',
    tests: ['p0-repeat']
  },
  {
    name: 'repeat-guard: a success no longer resets',
    file: 'repeat-guard.mjs',
    find: '    if (info.isError !== true) {',
    replace: '    if (info.isError !== true && false) { // MUTATED: success no longer resets',
    tests: ['p0-repeat']
  },
  {
    name: 'persistence: skip counter dedup on MERGE',
    file: 'persistence.mjs',
    // The dedupe that MATTERS is the one over rows arriving from two sources
    // (this process plus the file a peer wrote). `counterRows()` builds from a
    // Map, where keys are already unique, so mutating that call is a no-op and
    // an honest mutation must target this site instead.
    find: '    const writes = dedupeCounters([',
    replace: '    const writes = ([',
    tests: ['g5-dedup']
  },
  {
    name: 'dispatch-guard: disable S4b hints',
    file: 'dispatch-guard.mjs',
    find: 'export function evaluateToolContractHints(exec, context = {}) {',
    replace: 'export function evaluateToolContractHints(exec, context = {}) {\n  return undefined; // MUTATED: hints disabled',
    tests: ['g10-s4b-hints']
  },
  {
    name: 'controller: stop calling the hints',
    file: 'controller.mjs',
    find: 'const hint = evaluateToolContractHints(exec,',
    replace: 'const hint = undefined; void evaluateToolContractHints; // MUTATED: hints unwired\n    if (false) evaluateToolContractHints(exec,',
    tests: ['g10-s4b-hints']
  },
  {
    name: 'review-gate: drop the mechanical-runner exemption',
    file: 'review-gate.mjs',
    find: "export const MECHANICAL_RUNNER_VERBS = ['run', 'rerun', 'execut', 'invok', 'launch'];",
    replace: 'export const MECHANICAL_RUNNER_VERBS = []; // MUTATED: exemption disabled',
    tests: ['g2-review-falsepos']
  }
];

function runTests(testNames) {
  const args = ['--test', '--test-reporter=tap', ...testNames.map((n) => join(TESTS, `${n}.test.mjs`))];
  const result = spawnSync(process.execPath, args, {
    encoding: 'utf8',
    env: { ...process.env, ROUTING_PLUGIN: SHIM }
  });
  const out = `${result.stdout || ''}${result.stderr || ''}`;
  const fail = Number((out.match(/^# fail (\d+)$/m) || [])[1] ?? NaN);
  const pass = Number((out.match(/^# pass (\d+)$/m) || [])[1] ?? NaN);
  const broken = /ERR_MODULE_NOT_FOUND|SyntaxError/.test(out);
  return { fail, pass, broken, out };
}

/** Restore every file we have touched, no matter how we leave. */
const originals = new Map();
function restoreAll() {
  for (const [file, text] of originals) {
    try { writeFileSync(file, text); } catch { /* best effort during teardown */ }
  }
  originals.clear();
}
process.on('SIGINT', () => { restoreAll(); process.exit(130); });
process.on('SIGTERM', () => { restoreAll(); process.exit(143); });

/**
 * Refuse to run while another process is editing the tree.
 *
 * This harness WRITES to `v3/plugin/` and restores it afterwards. If a subagent
 * worker edits the same files concurrently, three things go wrong at once: the
 * restore clobbers the worker's change, the worker clobbers the mutation, and
 * the test results describe a tree that never existed. All three produce
 * confident nonsense.
 *
 * ## Why an mtime window was the wrong test
 *
 * The first version refused whenever any file had been touched in the last 60 s.
 * That is both too weak and too strong: it misses a worker that is thinking
 * between writes, and it false-positives on THIS harness's own restore writes
 * from the previous run — so it blocked the very re-run that was needed to
 * confirm the tree came back intact.
 *
 * The honest test is the property that actually matters: take a content hash of
 * every module, then re-read and re-hash after a short settle delay. If any byte
 * changed under us, someone else is writing and the run is unsafe. Content, not
 * timestamps.
 */
function hashTree() {
  const parts = [];
  for (const file of readdirSync(PLUGIN).sort()) {
    if (!file.endsWith('.mjs') && !file.endsWith('.js')) continue;
    const text = readFileSync(join(PLUGIN, file), 'utf8');
    parts.push(`${file}:${createHash('sha256').update(text).digest('hex')}`);
  }
  return parts.join('\n');
}

function assertTreeIsStable() {
  const first = hashTree();
  // Long enough for an in-flight write to land, short enough to stay usable.
  const settle = Number(process.env.MUTATION_SETTLE_MS || 1500);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, settle);
  const second = hashTree();
  if (first === second) return;
  console.error('refusing to run: a plugin file changed content while this check was starting.');
  console.error('Another process (a subagent worker?) is writing to v3/plugin/.');
  console.error('Wait for it to finish; results taken now describe a tree that never existed.');
  if (!process.argv.includes('--force')) process.exit(2);
}

assertTreeIsStable();

const results = [];
for (const mutation of MUTATIONS) {
  const target = join(PLUGIN, mutation.file);
  if (!existsSync(target)) {
    results.push({ ...mutation, verdict: 'ERROR', detail: `${mutation.file} missing` });
    continue;
  }
  const original = readFileSync(target, 'utf8');
  const hits = original.split(mutation.find).length - 1;
  if (hits !== 1) {
    results.push({ ...mutation, verdict: 'ERROR', detail: `anchor occurs ${hits}x (need exactly 1)` });
    continue;
  }

  originals.set(target, original);
  try {
    writeFileSync(target, original.replace(mutation.find, mutation.replace));
    const applied = readFileSync(target, 'utf8');
    if (applied === original) {
      results.push({ ...mutation, verdict: 'ERROR', detail: 'mutation did not change the file' });
      continue;
    }

    const mutated = runTests(mutation.tests);
    if (mutated.broken) {
      results.push({ ...mutation, verdict: 'ERROR', detail: `mutant failed to load (${mutation.file})` });
      continue;
    }
    if (verbose) console.error(mutated.out.slice(-600));

    results.push(mutated.fail > 0
      ? { ...mutation, verdict: 'KILLED', detail: `${mutated.fail} test(s) went red` }
      : { ...mutation, verdict: 'SURVIVED', detail: `all ${mutated.pass} test(s) stayed green` });
  } finally {
    writeFileSync(target, original);
    originals.delete(target);
    if (readFileSync(target, 'utf8') !== original) {
      console.error(`FATAL: ${target} was not restored; refusing to continue.`);
      process.exit(2);
    }
  }
}

// The unmutated suite must be green: a harness that leaves the tree broken is
// worse than no harness at all.
const covered = [...new Set(MUTATIONS.flatMap((m) => m.tests))];
const clean = runTests(covered);

console.log('mutation check — one guard disabled at a time, covering tests must go red\n');
for (const r of results) {
  const mark = r.verdict === 'KILLED' ? 'KILLED  ' : r.verdict === 'SURVIVED' ? 'SURVIVED' : 'ERROR   ';
  console.log(`  ${mark}  ${r.name}`);
  console.log(`            ${r.detail}`);
}
console.log(`\nbaseline suite (unmutated, ${covered.join(', ')}): ${clean.pass} pass, ${clean.fail} fail`);

const holes = results.filter((r) => r.verdict !== 'KILLED');
if (holes.length) {
  console.error(`\nFAIL — ${holes.length} mutation(s) did not kill a test.`);
  console.error('A surviving mutation means that guard is not actually covered.');
  process.exit(1);
}
if (clean.fail !== 0) {
  console.error('\nFAIL — the real suite is red; fix that before trusting this harness.');
  process.exit(1);
}
console.log(`\nOK — all ${results.length} mutations killed; those guards are covered, not decorative.`);
process.exit(0);
