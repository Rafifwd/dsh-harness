import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as core from '../src/core/index.mjs';

const ROOT = dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
const CLI = join(ROOT, 'bin', 'dsh-harness.mjs');

test('dsh-harness CLI --help exits 0 and documents subcommands', () => {
  const res = spawnSync(process.execPath, [CLI, '--help'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(res.status, 0);
  for (const cmd of ['doctor', 'drift', 'patch-profile', 'compact', 'install', 'audit']) {
    assert.match(res.stdout, new RegExp(`\\b${cmd}\\b`), `missing ${cmd} in CLI help`);
  }
});

test('dsh-harness CLI version matches package.json and rejects unknown subcommands', () => {
  const ver = spawnSync(process.execPath, [CLI, 'version'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(ver.status, 0);
  assert.equal(ver.stdout.trim(), '0.1.0');

  const bad = spawnSync(process.execPath, [CLI, 'nonexistent-cmd'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /Unknown command/);
});

test('dsh-harness/core exports zero-dependency guard and intent helpers', () => {
  for (const fn of [
    'sameFamily', 'evaluateReviewDispatch', 'RepeatTracker',
    'pathGuard', 'tokenizeShell', 'evaluateDispatchShape',
    'evaluateToolContractHints', 'classifyIntent', 'extractIntentFrame'
  ]) {
    assert.equal(typeof core[fn], 'function', `core export ${fn} must be a function`);
  }
});
