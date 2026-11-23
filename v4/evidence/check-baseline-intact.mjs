#!/usr/bin/env node
/**
 * Prove that no guard the INSTALLED plugin already shipped was broken.
 *
 * ## The problem this solves
 *
 * The suite now covers modules that do not exist in `~/Projects/dsh-routingV2`
 * until `v3/install/apply-v3.mjs --apply` runs. Running the whole suite against
 * the installed path therefore reports failures that are STALENESS, not
 * regressions — and staleness is an excellent disguise for a real regression.
 * "It fails because the new module isn't installed yet" is exactly the excuse a
 * genuine break would hide behind.
 *
 * ## What this does about it
 *
 * It runs only the test FILES that existed at the 170/170 baseline, then
 * separates the failures into two buckets:
 *
 *   - EXPECTED: named tests that assert behaviour only the not-yet-installed
 *     code provides. Each entry must carry a reason and an expiry (the WP that
 *     removes it). An unexplained failure is never expected.
 *   - REGRESSION: everything else. Any entry here fails the check.
 *
 * The allowlist is explicit and short on purpose: adding a name to it is a
 * visible act a reviewer can reject, whereas silently tolerating "some
 * failures" is not reviewable at all. An entry that starts PASSING also fails
 * this check, so the list cannot rot into permanent permission.
 *
 * Exit codes: 0 no regression, 1 regression (or an expired entry), 2 no results.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const TESTS = join(ROOT, 'plugin-tests');

/** The test files that produced the 170/170 baseline. Frozen on purpose. */
export const BASELINE_FILES = [
  'g0-family.test.mjs',
  'g1-dispatch.test.mjs',
  'g1b-timeouts.test.mjs',
  'g2-review.test.mjs',
  'g3-cap.test.mjs',
  'g4-path.test.mjs',
  'g4b-shell.test.mjs',
  'g5-persistence.test.mjs',
  'g6-slot-release.test.mjs',
  'g7-chain.test.mjs',
  'g8-workflow.test.mjs',
  'g9-ledger.test.mjs',
  'host-wiring.test.mjs',
  'm1-oc-migration.test.mjs'
];

/**
 * Tests that CANNOT pass against a stale installation, and why.
 *
 * `expiresAt` names the change that makes the entry unnecessary.
 */
export const EXPECTED_STALE = [
  // EMPTY as of 2026-11-18.
  //
  // Both entries that lived here named tests asserting the `family.mjs` union
  // token for `oc/union-alpha`. Those tests now PASS, because the installation
  // caught up, so the entries were removed — a stale entry that keeps passing is
  // a permanent exemption, which is exactly what this file exists to prevent.
  //
  // `oc/union-alpha` itself was dropped from the allowlist on 2026-11-18: it is
  // one of the four `oc/*` routes that the gateway lists but cannot serve
  // ("Upstream request failed: Model is unavai…").
];

const installed = process.env.ROUTING_PLUGIN
  || join(ROOT, 'v3', 'plugin', 'index.js');

console.error(`baseline-intact: target = ${installed}`);

const result = spawnSync(
  process.execPath,
  ['--test', '--test-reporter=tap', ...BASELINE_FILES.map((f) => join(TESTS, f))],
  { encoding: 'utf8', env: { ...process.env, ROUTING_PLUGIN: installed } }
);
const output = `${result.stdout || ''}${result.stderr || ''}`;

const failures = [...output.matchAll(/^not ok \d+ - (.+)$/gm)].map((m) => m[1].trim());
const passes = [...output.matchAll(/^ok \d+ - (.+)$/gm)].map((m) => m[1].trim());
const counts = {
  tests: Number((output.match(/^# tests (\d+)$/m) || [])[1] || passes.length + failures.length),
  pass: Number((output.match(/^# pass (\d+)$/m) || [])[1] || passes.length),
  fail: Number((output.match(/^# fail (\d+)$/m) || [])[1] || failures.length)
};

if (!counts.tests) {
  console.error('baseline-intact: the suite produced no results; refusing to report a verdict.');
  console.error(output.slice(-2000));
  process.exit(2);
}

const expectedNames = new Set(EXPECTED_STALE.map((e) => e.name));
const regressions = failures.filter((name) => !expectedNames.has(name));
const staleThatPassed = passes.filter((name) => expectedNames.has(name));

console.log(`baseline-intact: ${counts.pass}/${counts.tests} pass, ${counts.fail} fail`);
for (const entry of EXPECTED_STALE) {
  const seen = failures.includes(entry.name);
  console.log(`  ${seen ? 'stale' : 'EXPIRED'} ${entry.name}`);
  console.log(`        reason: ${entry.reason}`);
}

if (regressions.length) {
  console.error('\nREGRESSION — these baseline tests broke and are NOT explained by staleness:');
  for (const name of regressions) console.error(`  - ${name}`);
  process.exit(1);
}

if (staleThatPassed.length) {
  console.error('\nThe installation caught up: these entries are no longer stale and must be');
  console.error('removed from EXPECTED_STALE (stale allowlists become permanent permission):');
  for (const name of staleThatPassed) console.error(`  - ${name}`);
  process.exit(1);
}

console.log(`\nOK — every runnable baseline test passes; ${failures.length} failure(s)`);
console.log('     are all explained by modules that are not installed yet.');
process.exit(0);
