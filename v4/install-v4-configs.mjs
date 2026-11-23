#!/usr/bin/env node
/**
 * Install the v4 configuration set — DRY-RUN BY DEFAULT.
 *
 * ## Contract
 *
 *   (no flag)     dry-run: print what would change, write NOTHING
 *   --apply       perform it; requires --yes (or INSTALL_V4_CONFIRM=1)
 *   --only=a,b    restrict targets: plugin,skills,disable-duplicates,agents,profile,state
 *   --json        machine-readable summary on stdout
 *
 * Exit codes: 0 ok / nothing to do, 1 a precondition failed (nothing written),
 *             3 --apply was refused because confirmation was missing.
 *
 * ## Why dry-run is the default
 *
 * This script writes to three places that are NOT a project workspace: the plugin
 * every session loads (`~/Projects/dsh-routingV2`), the global agent policy
 * (`~/.dsh/AGENTS.md`), and the global skill catalogue (`~/.agents/skills/`).
 * A default that writes is a default that can break a working harness because
 * someone ran the file to see what it does.
 *
 * `--apply` additionally demands `--yes`: the blast radius includes the plugin
 * for EVERY session, so one typo-driven invocation is too cheap. Every target is
 * backed up with a timestamp before it is touched.
 *
 * ## What it never touches
 *
 * The profile patch is edited by a line-anchored surgical patch that rewrites
 * only the `models:` and `allowedModels:` regions. The MCP `insert` block and
 * every credential line pass through byte-identical, and `patchProfileYaml`
 * refuses the result if the untouchable regions changed at all.
 */
import { readFileSync, writeFileSync, existsSync, copyFileSync, mkdirSync, statSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');

const argv = process.argv.slice(2);
const has = (flag) => argv.includes(flag);
const apply = has('--apply');
const dryRun = !apply;
const jsonOut = has('--json');
const confirmed = has('--yes') || process.env.INSTALL_V4_CONFIRM === '1';

const onlyRaw = argv.find((a) => a.startsWith('--only='))?.slice('--only='.length)
  ?? (argv.includes('--only') ? argv[argv.indexOf('--only') + 1] : null);
const only = onlyRaw ? new Set(onlyRaw.split(',').map((s) => s.trim()).filter(Boolean)) : null;
const wants = (name) => !only || only.has(name);

const HOME = process.env.HOME || homedir();
const STAMP = new Date().toISOString().replace(/[:.]/g, '-');

const PLUGIN_DIR = process.env.ROUTING_PLUGIN_DIR || join(HOME, 'Projects', 'dsh-routingV2');
const SKILLS_DIR = join(HOME, '.agents', 'skills');
const GLOBAL_AGENTS = join(HOME, '.dsh', 'AGENTS.md');
const PROFILE_PATCH = join(HOME, '.dsh', 'profiles', 'dsh-tui', 'cordis.patch.yml');
const STATE_FILE = join(HOME, '.dsh', 'routing-guard-state.json');
const EVIDENCE = join(ROOT, 'v4', 'evidence', 'gateway-models-evidence.json');

const out = [];
const log = (line = '') => { out.push(line); if (!jsonOut) console.log(line); };

/** Back up a file that is about to be replaced. Returns the backup path. */
function backup(file) {
  if (!existsSync(file)) return null;
  const dest = `${file}.bak-v4-${STAMP}`;
  copyFileSync(file, dest);
  return dest;
}

/** Insert or set `disable-model-invocation: true`, in the FRONTMATTER only. */
export function setDisableModelInvocation(text) {
  const match = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!match) throw new Error('no YAML frontmatter; refusing to guess where to insert the key');
  const front = match[1];
  const updated = /^disable-model-invocation:/m.test(front)
    ? front.replace(/^disable-model-invocation:.*$/m, 'disable-model-invocation: true')
    : `${front}\ndisable-model-invocation: true`;
  return `---\n${updated}\n---\n${text.slice(match[0].length)}`;
}

// ──────────────────────────────────────────────────────────────── the plan
//
// ## Why the plan is built inside a function, not at module scope
//
// The first version executed the whole installer at import time and called
// `process.exit`, so a TEST that imported `setDisableModelInvocation` from this
// file ran a real dry-run and killed the test process — the suite reported one
// passing file and silently ran none of its tests. A module that does its work
// on import cannot be tested and cannot be reused; the CLI entry point is now an
// explicit `isMain` check.
async function buildPlan({ HOME, PLUGIN_DIR, SKILLS_DIR, GLOBAL_AGENTS, PROFILE_PATCH, STATE_FILE, EVIDENCE, ROOT, wants, backup, log }) {
const plan = [];
const propose = (target, description, action) => plan.push({ target, description, action });

if (wants('plugin')) {
  // Ask the delegate first. `apply-v3.mjs` exits 2 with "nothing to do" when the
  // installation is current, so proposing unconditionally made every dry-run
  // claim work that does not exist — and a plan that always lists changes cannot
  // be used to decide whether to apply.
  const probe = spawnSync(process.execPath, [join(ROOT, 'v3', 'install', 'apply-v3.mjs')], {
    encoding: 'utf8', env: { ...process.env, ROUTING_PLUGIN_DIR: PLUGIN_DIR }
  });
  const probeOut = `${probe.stdout || ''}${probe.stderr || ''}`;
  const pending = probe.status !== 2;
  if (pending) propose(PLUGIN_DIR, 'install the v3 guard modules + index.js wiring (delegates to v3/install/apply-v3.mjs)', () => {
    const result = spawnSync(
      process.execPath,
      [join(ROOT, 'v3', 'install', 'apply-v3.mjs'), '--apply'],
      { encoding: 'utf8', env: { ...process.env, ROUTING_PLUGIN_DIR: PLUGIN_DIR } }
    );
    const tail = `${result.stdout || ''}${result.stderr || ''}`.trim().split('\n').slice(-2).join(' | ');
    if (result.status !== 0 && result.status !== 2) throw new Error(`apply-v3 exit ${result.status}: ${tail}`);
    return `apply-v3 exit ${result.status} :: ${tail}`;
  });
}

if (wants('skills')) {
  for (const name of ['ship-protocol', 'ui-craft']) {
    const source = join(ROOT, 'v4', 'skills', name, 'SKILL.md');
    if (!existsSync(source)) continue;
    const dest = join(SKILLS_DIR, name, 'SKILL.md');
    const next = readFileSync(source, 'utf8');
    if (existsSync(dest) && readFileSync(dest, 'utf8') === next) continue;
    propose(dest, `install skill "${name}" (${next.length} bytes)`, () => {
      backup(dest);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, next);
      return `wrote ${dest}`;
    });
  }
}

if (wants('disable-duplicates')) {
  for (const name of ['ui-ux-pro-max', 'better-ui', 'quality-orchestration']) {
    const file = join(SKILLS_DIR, name, 'SKILL.md');
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    if (/^disable-model-invocation:\s*true\s*$/m.test(text)) continue;
    propose(file, `set disable-model-invocation: true on "${name}" so ui-craft/ship-protocol own the trigger`, () => {
      backup(file);
      writeFileSync(file, setDisableModelInvocation(text));
      return `patched ${name}/SKILL.md`;
    });
  }
}

if (wants('agents')) {
  const source = join(ROOT, 'config-patches', '02-global-agents-v4.md');
  if (existsSync(source)) {
    const next = readFileSync(source, 'utf8');
    const current = existsSync(GLOBAL_AGENTS) ? readFileSync(GLOBAL_AGENTS, 'utf8') : '';
    if (current !== next) {
      propose(GLOBAL_AGENTS, `replace global agent policy (${current.length} -> ${next.length} bytes)`, () => {
        backup(GLOBAL_AGENTS);
        mkdirSync(dirname(GLOBAL_AGENTS), { recursive: true });
        writeFileSync(GLOBAL_AGENTS, next);
        return `wrote ${GLOBAL_AGENTS}`;
      });
    }
  }
}

if (wants('profile')) {
  if (!existsSync(PROFILE_PATCH)) {
    log(`  !!  profile patch missing, skipping: ${PROFILE_PATCH}`);
  } else {
    // Render the patch NOW, purely, so the plan reflects a real difference.
    // Proposing unconditionally and then reporting "already current" at write
    // time made the dry-run say "1 change planned" for a file that needed none.
    const { patchProfileYaml } = await import('./lib/cordis-patch.mjs');
    const before = readFileSync(PROFILE_PATCH, 'utf8');
    const evidence = JSON.parse(readFileSync(EVIDENCE, 'utf8')).data;
    let after = before;
    try {
      after = patchProfileYaml(before, { evidence });
    } catch (error) {
      // A refusal (credential-shaped output, changed untouchable region) must
      // surface in the PLAN as a blocker rather than at write time.
      log(`  !!  profile patch refused: ${error.message}`);
      after = before;
    }
    if (after !== before) {
      propose(PROFILE_PATCH, 'replace ONLY providers.nine-router.models + config.allowedModels (MCP block and credentials untouched)', () => {
        backup(PROFILE_PATCH);
        writeFileSync(PROFILE_PATCH, after);
        return `patched ${basename(PROFILE_PATCH)} (${before.length} -> ${after.length} bytes)`;
      });
    }
  }
}

if (wants('state')) {
  if (existsSync(STATE_FILE)) {
    let stats = null;
    try {
      const data = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
      stats = { bytes: statSync(STATE_FILE).size, writes: (data.writes || []).length, reviews: (data.reviews || []).length };
    } catch { stats = null; }
    if (stats && stats.writes > 700) {
      propose(STATE_FILE, `compact guard state (${stats.writes} writes + ${stats.reviews} reviews -> one row per root)`, async () => {
        const { dedupeStateFile } = await import('./lib/state-compact.mjs');
        const r = dedupeStateFile(STATE_FILE, { backup });
        if (!r.ok) throw new Error(r.reason);
        return `${r.writesBefore} -> ${r.writesAfter} writes, ${r.bytesBefore} -> ${r.bytesAfter} bytes`;
      });
    }
  }
}

return plan;
}

// ──────────────────────────────────────────────────────────────── execution
function finish(payload, code) {
  if (jsonOut) console.log(JSON.stringify(payload, null, 2));
  process.exit(code);
}

async function main() {
  const plan = await buildPlan({
    HOME, PLUGIN_DIR, SKILLS_DIR, GLOBAL_AGENTS, PROFILE_PATCH, STATE_FILE, EVIDENCE, ROOT,
    wants, backup, log
  });

  log('dsh v4 config installer');
  log(`mode:    ${apply ? 'APPLY' : 'DRY-RUN (nothing will be written)'}`);
  log(`plugin:  ${PLUGIN_DIR}`);
  log(`skills:  ${SKILLS_DIR}`);
  log(`agents:  ${GLOBAL_AGENTS}`);
  log(`profile: ${PROFILE_PATCH}`);
  log(`state:   ${STATE_FILE}`);
  log('');

  if (!plan.length) {
    log('nothing to do — every target already matches.');
    finish({ mode: apply ? 'apply' : 'dry-run', changes: [] }, 0);
  }

  log(`${plan.length} change(s) planned:`);
  for (const item of plan) log(`  - ${item.target}\n      ${item.description}`);
  log('');

  if (dryRun) {
    log('DRY-RUN complete — nothing was written. Re-run with --apply --yes to write.');
    finish({ mode: 'dry-run', changes: plan.map((p) => ({ target: p.target, description: p.description })) }, 0);
  }

  if (!confirmed) {
    log('REFUSING to apply: this writes outside the workspace (plugin, ~/.dsh, ~/.agents/skills).');
    log('Re-run with --apply --yes once you have reviewed the dry-run above.');
    finish({ mode: 'refused', reason: 'confirmation required', changes: plan.length }, 3);
  }

  log('applying…');
  let failures = 0;
  for (const item of plan) {
    try {
      const detail = await item.action();
      log(`  ok   ${item.target} — ${detail}`);
    } catch (error) {
      failures += 1;
      log(`  FAIL ${item.target} — ${error.message}`);
    }
  }
  log('');
  log(failures ? `${failures} target(s) failed.` : 'all targets applied.');
  finish({ mode: 'apply', failures, applied: plan.length - failures }, failures ? 1 : 0);
}

/**
 * Only run when invoked as a program.
 *
 * `process.argv[1]` is the resolved entry; comparing it to this module's own
 * path is what lets `plugin-tests/p3-v4-installer.test.mjs` import
 * `setDisableModelInvocation` without launching an install.
 */
const invokedDirectly = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (invokedDirectly) main();
