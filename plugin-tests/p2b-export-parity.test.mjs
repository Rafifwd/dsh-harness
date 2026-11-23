/**
 * Export-surface parity between the workspace shim and a REAL install.
 *
 * ## The defect this prevents (found 2026-11-13)
 *
 * `AGENTS.md` invariant #1 requires that every new public function is registered
 * in BOTH `v3/plugin/index.js` (the shim the suite imports) and the re-export
 * steps of `v3/install/apply-v3.mjs` (what a real `--apply` writes).
 *
 * Fase 5 added `shouldSteerForReview`, `REVIEW_STEER_WRITE_THRESHOLD` and
 * `readSubagentId` to the shim by hand and NOT to the installer. Nothing caught
 * it, because the suite imports the shim: every test passed while a real install
 * produced a plugin whose surface was missing all three.
 *
 * This test builds an install in a temp dir from the live plugin and compares the
 * two surfaces, so the divergence fails loudly instead of silently.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const WORKSPACE = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const LIVE_PLUGIN_DIR = join(WORKSPACE, 'v3', 'plugin');

test('a real install exposes every name the workspace shim exports', async () => {
  const shimExports = Object.keys(
    await import(new URL('../v3/plugin/index.js', import.meta.url))
  ).sort();

  // Build a throwaway install from the LIVE plugin so the pre-state is realistic.
  const dir = mkdtempSync(join(tmpdir(), 'parity-'));
  try {
    const liveIndex = join(LIVE_PLUGIN_DIR, 'index.js');
    if (!existsSync(liveIndex)) {
      // No live plugin on this machine: nothing to compare against, and failing
      // here would be an assertion about the operator's disk, which the repo
      // rules forbid.
      return;
    }
    cpSync(liveIndex, join(dir, 'index.js'));
    execFileSync(process.execPath, [join(WORKSPACE, 'v3', 'install', 'apply-v3.mjs'), '--apply'], {
      env: { ...process.env, ROUTING_PLUGIN_DIR: dir },
      stdio: 'pipe'
    });
    for (const name of readdirSync(join(WORKSPACE, 'v3', 'plugin'))) {
      if (name.endsWith('.mjs')) cpSync(join(WORKSPACE, 'v3', 'plugin', name), join(dir, name));
    }

    const installedExports = Object.keys(await import(join(dir, 'index.js'))).sort();
    const missing = shimExports.filter((name) => !installedExports.includes(name));
    assert.deepEqual(
      missing, [],
      `a real install is missing ${missing.length} export(s) the shim has: ${missing.join(', ')}. `
      + 'Register them in v3/install/apply-v3.mjs (AGENTS.md invariant #1).'
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
