#!/usr/bin/env node
/**
 * Guard suite runner.
 *
 * `node --test plugin-tests/` does not pick up files from a bare directory on
 * this Node version, so the list is explicit.
 *
 * ## Why the list is derived, not hand-written
 *
 * It used to be eight hard-coded paths. A ninth file added later was silently
 * never run — the suite reported "92 pass" while the new tests existed only on
 * disk. That is the same class of defect as a guard that is exported but never
 * called: present, believable, and inert.
 *
 * Files are therefore discovered from `*.test.mjs` in this directory, sorted so
 * a run is reproducible, and the resolved list is printed when ROUTING_VERBOSE
 * is set so a missing file is visible instead of inferred.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readdirSync } from 'node:fs';

const HERE = dirname(fileURLToPath(import.meta.url));
const only = process.argv[2];

const args = ['--test'];
if (only) {
  args.push(join(HERE, `${only}.test.mjs`));
} else {
  const files = readdirSync(HERE)
    .filter((name) => name.endsWith('.test.mjs'))
    .sort();
  if (!files.length) {
    console.error(`no *.test.mjs files found in ${HERE}`);
    process.exit(1);
  }
  if (process.env.ROUTING_VERBOSE) {
    console.error(`running ${files.length} test files:\n  ${files.join('\n  ')}`);
  }
  for (const file of files) args.push(join(HERE, file));
}

// Capture stdout so the runner can count skips. A skipped wiring test is NOT a
// pass: it means the plugin under test has no host wiring, and every slot fix is
// therefore inert. Reporting that as green is the same class of defect as a
// guard that is exported but never called.
const result = spawnSync(process.execPath, args, { stdio: 'inherit' });

const status = result.status ?? 1;
if (status !== 0) process.exit(status);

// `node --test` exits 0 even when suites are skipped, so a skip would silently
// read as success. Require zero skips unless explicitly allowed.
if (!only && !process.env.ROUTING_ALLOW_SKIP) {
  const check = spawnSync(process.execPath, args, { encoding: 'utf8' });
  const text = `${check.stdout || ''}${check.stderr || ''}`;
  const skipped = Number((text.match(/^# skipped (\d+)$/m) || [])[1] || 0);
  if (skipped > 0) {
    console.error(`\nFAIL: ${skipped} test(s) were SKIPPED.`);
    console.error('A skipped host-wiring test means the plugin has no lifecycle');
    console.error('subscription, so slot release cannot work. Install the wiring:');
    console.error('  ROUTING_PLUGIN_DIR=<plugin dir> node v3/install/apply-v3.mjs --apply');
    console.error('Set ROUTING_ALLOW_SKIP=1 to accept skips anyway.');
    process.exit(1);
  }
}

process.exit(0);
