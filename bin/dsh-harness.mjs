#!/usr/bin/env node
/**
 * Unified CLI for dsh-harness.
 *
 * Ties together runtime diagnostics, gateway drift checks, safe profile YAML
 * patching, guard-state compaction, host installation (dry-run by default), and
 * zero-token session telemetry.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BIN_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(BIN_DIR, '..');
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

const [cmd, ...rest] = process.argv.slice(2);

function printHelp() {
  console.log(`dsh-harness v${PKG.version} — Unified DSH Control Plane & Telemetry CLI

Usage:
  dsh-harness <command> [options]

Commands:
  doctor [opts]          Check 9Router gateway, agent bridge (:8879), profile drift, and guard state
  drift                  Compare declared cordis.patch.yml models against gateway /v1/models
  patch-profile [opts]   Render deterministic cordis.patch.yml model block preview (--dry-run default)
  compact [opts]         Inspect or deduplicate routing-guard-state.json (--apply required to write)
  install [opts]         Sync DSH plugin/skills/config patches (dry-run default; --apply --yes to write)
  audit [args...]        Run zero-token session & compliance audit (dream-audit.py)
  version                Print version
  help                   Show this help message
`);
}

function runNode(relPath, extraArgs = []) {
  const res = spawnSync(process.execPath, [join(ROOT, relPath), ...extraArgs], {
    cwd: ROOT,
    stdio: 'inherit'
  });
  process.exit(res.status ?? 1);
}

function runPython(relPath, extraArgs = []) {
  const res = spawnSync('python3', [join(ROOT, relPath), ...extraArgs], {
    cwd: ROOT,
    stdio: 'inherit'
  });
  process.exit(res.status ?? 1);
}

switch (cmd) {
  case undefined:
  case 'help':
  case '--help':
  case '-h':
    printHelp();
    process.exit(0);
    break;
  case 'version':
  case '--version':
  case '-v':
    console.log(PKG.version);
    process.exit(0);
    break;
  case 'doctor':
    runNode('src/cli/doctor.mjs', rest);
    break;
  case 'drift':
    runNode('scripts/check-route-drift.mjs', rest);
    break;
  case 'patch-profile':
    runNode('v4/lib/render-cordis-patch.mjs', rest);
    break;
  case 'compact':
    runNode('v4/lib/state-compact.mjs', rest);
    break;
  case 'install':
    runNode('v4/install-v4-configs.mjs', rest);
    break;
  case 'audit':
    runPython('src/cli/telemetry/dream-audit.py', rest);
    break;
  default:
    console.error(`Unknown command: ${cmd}\n`);
    printHelp();
    process.exit(2);
}
