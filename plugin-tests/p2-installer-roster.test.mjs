/**
 * P2 — the installer must add the WP-1 roster roles, and only once.
 *
 * ## Why this test copies the plugin instead of touching it
 *
 * The real installation at `~/Projects/dsh-routingV2` is the operator's live
 * routing plugin. A test that runs `apply-v3.mjs --apply` against it would
 * rewrite a file the running harness depends on, and would leave a `.bak-`
 * behind on every run. So the test builds a THROWAWAY copy inside this
 * workspace, points `ROUTING_PLUGIN_DIR` at it, and installs into that.
 *
 * ## What is copied, and what is deliberately not
 *
 *   index.js + package.json + *.mjs   — enough for the installed module graph
 *                                       to import (`package.json` carries
 *                                       `"type": "module"`, without which the
 *                                       copy cannot be imported at all).
 *   *.bak-*                           — skipped: old revisions of index.js.
 *   routing-state.json                — skipped: real operator state. A test
 *                                       must never read or rewrite it.
 *   cordis.patch.yml, bridge/, test/, scripts/, opencode/, *.md
 *                                     — skipped: the copied plugin is imported
 *                                       as a MODULE graph only, and the config
 *                                       file is outside this packet's scope.
 *
 * ## What is asserted
 *
 * The roles must exist, point at the agreed routes, keep `last_resort` LAST,
 * never name an `ocp/*` route, and must not disturb the existing roles. The
 * second run must report "nothing to do" (exit 2), which is the only proof that
 * the step is idempotent rather than merely repeatable.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = resolve(HERE, '..');
const INSTALLER = join(WORKSPACE, 'v3', 'install', 'apply-v3.mjs');
const SOURCE_PLUGIN = join(WORKSPACE, 'v3', 'plugin');
const TMP_ROOT = join(WORKSPACE, 'v4', '.tmp');

/** Files the copied module graph needs. Everything else is skipped on purpose. */
function copyInputs(from, to) {
  const names = readdirSync(from, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((name) => {
      if (name.includes('.bak-')) return false;
      if (name === 'routing-state.json') return false;
      return name === 'index.js' || name === 'package.json' || name.endsWith('.mjs');
    })
    .sort();
  mkdirSync(to, { recursive: true });
  for (const name of names) cpSync(join(from, name), join(to, name));
  return names;
}

function runInstaller(dir) {
  return spawnSync(process.execPath, [INSTALLER, '--apply'], {
    encoding: 'utf8',
    env: { ...process.env, ROUTING_PLUGIN_DIR: dir }
  });
}

test('the installer adds the WP-1 roster roles idempotently', async () => {
  assert.ok(existsSync(SOURCE_PLUGIN), `plugin source not found at ${SOURCE_PLUGIN}`);
  assert.ok(existsSync(INSTALLER), `installer not found at ${INSTALLER}`);

  const workdir = join(TMP_ROOT, `workdir-${process.pid}`);
  // Removing a path we just computed from WORKSPACE and the pid: assert the
  // resolved location really is inside the workspace before deleting anything.
  const resolved = resolve(workdir);
  assert.ok(resolved.startsWith(join(WORKSPACE, 'v4', '.tmp') + '/'), 'refusing to clean a path outside v4/.tmp');

  try {
    const copied = copyInputs(SOURCE_PLUGIN, resolved);
    assert.ok(copied.includes('index.js'), 'index.js must be copied');
    assert.ok(copied.includes('package.json'), 'package.json must be copied so the copy is an ESM package');
    assert.ok(copied.includes('family.mjs'), 'family.mjs must be copied so the copy can import');

    // The copy must start WITHOUT the roles, otherwise `apply` would report
    // "(already done)" and prove nothing about the anchor.
    //
    // That precondition used to be an ASSERTION against the source plugin, which
    // only holds BEFORE the real installation has run. Once `--apply` touched the
    // real `~/Projects/dsh-routingV2`, the copy already carried the roles and the
    // test failed with "architect must not exist before the installer runs" —
    // a test that breaks when the product is correctly installed. The pre-state
    // is now CONSTRUCTED: any existing role lines are stripped from the copy, so
    // the anchor is exercised identically in both worlds.
    const sourceText = readFileSync(join(resolved, 'index.js'), 'utf8');
    const stripped = sourceText
      .split('\n')
      .filter((line) => !/^\s{2}(architect|product_gate|svg_author): \{ provider:/.test(line))
      .join('\n');
    writeFileSync(join(resolved, 'index.js'), stripped);
    for (const role of ['architect', 'product_gate', 'svg_author']) {
      assert.ok(!stripped.includes(`\n  ${role}: { provider:`), `${role} must not exist in the constructed pre-state`);
    }

    // ── first run: the roles are inserted ───────────────────────────────────
    const first = runInstaller(resolved);
    const firstOut = `${first.stdout || ''}${first.stderr || ''}`;
    assert.equal(first.status, 0, `installer failed:\n${firstOut}`);
    assert.match(firstOut, /ok\s+ROSTER roles/, `installer must report the roster step:\n${firstOut}`);

    const installed = join(resolved, 'index.js');
    const after = readFileSync(installed, 'utf8');
    assert.match(after, /architect: \{ provider: 'nine-router', model: 'zd\/claude-sonnet-5-5' \}/);
    // `product_gate` MOVED to the Pro instance on 2026-11-18. It used to ride
    // `nine-router-nonpro` with `ag/claude-sonnet-4-6`, but both non-Pro routes
    // were `ag/*` and the gateway now serves zero `ag/*`. It sits on a
    // different family (`kimi`) so the cross-family property the gate exists
    // for survives the move.
    assert.match(after, /product_gate: \{ provider: 'nine-router', model: 'oc\/nemotron-3\.5-lightning-free' \}/);
    assert.match(after, /svg_author: \{ provider: 'nine-router', model: 'zd\/gemini-3\.8-flash' \}/);

    // ── the installed module really resolves them ───────────────────────────
    const mod = await import(pathToFileURL(installed).href);
    const {
      ROSTER,
      OCP_WORKER, OCP_READER, OCP_REVIEWER, OCP_VISION,
      HIVE_WORKER, HIVE_REVIEWER,
      GEMINI_FLASH, ZD_REVIEWER, ARGON,
      HYDROGEN_XHIGH, HYDROGEN_HIGH, HYDROGEN_MEDIUM, ARGON_HIGH, SONNET_REVIEWER
    } = mod;

    // Legacy constants must remain exported so m1-oc-migration.test.mjs and
    // existing callers stay 100% compatible. The SYMBOL NAMES are frozen; the
    // VALUES moved off `ag/*` on 2026-11-18 because the gateway no longer
    // serves that prefix at all.
    assert.equal(GEMINI_FLASH, 'zd/gemini-3.8-flash');
    assert.equal(ZD_REVIEWER, 'zd/claude-sonnet-5-5');
    assert.equal(ARGON, 'cx/gpt-5.6-luna[1m]');
    assert.equal(typeof OCP_READER, 'string');
    assert.equal(typeof OCP_REVIEWER, 'string');
    assert.equal(typeof OCP_VISION, 'string');
    assert.equal(typeof HIVE_WORKER, 'string');
    assert.equal(typeof HIVE_REVIEWER, 'string');

    assert.equal(HYDROGEN_XHIGH, 'zd/claude-sonnet-5-5');
    assert.equal(HYDROGEN_HIGH, 'cx/gpt-5.6-luna');
    assert.equal(HYDROGEN_MEDIUM, 'zd/gemini-3.8-flash');
    assert.equal(ARGON_HIGH, 'zd/claude-sonnet-5-5');
    assert.equal(SONNET_REVIEWER, 'zd/claude-sonnet-5-5');

    assert.equal(ROSTER.architect.model, 'zd/claude-sonnet-5-5');
    assert.equal(ROSTER.architect.provider, 'nine-router');
    assert.equal(ROSTER.product_gate.model, 'oc/nemotron-3.5-lightning-free');
    assert.equal(ROSTER.product_gate.provider, 'nine-router');
    assert.equal(ROSTER.svg_author.model, 'zd/gemini-3.8-flash');
    assert.equal(ROSTER.svg_author.provider, 'nine-router');

    // No `ag/*` route may survive anywhere in the roster: the gateway serves
    // zero of them, so one left behind is an undiscovered dead role.
    for (const [role, route] of Object.entries(ROSTER)) {
      assert.ok(
        !String(route.model).startsWith('ag/'),
        `${role} still points at the dead ag/* prefix: ${route.model}`
      );
    }

    // `last_resort` stays the LAST key: a reader of the object literal (and the
    // injected prompt built from it) treats the final entry as the ignored one.
    const keys = Object.keys(ROSTER);
    assert.equal(keys[keys.length - 1], 'last_resort', `last_resort must stay last, got ${keys.join(',')}`);
    assert.equal(ROSTER.last_resort.model, OCP_WORKER);
    assert.equal(ROSTER.last_resort.provider, 'nine-router');

    // No role may point at the local bridge: `ocp/*` costs ~13k tokens per call
    // and is blind to the workspace without a directive.
    //
    // Every role rides the Pro gateway as of 2026-11-18. `product_gate` used to
    // be the documented non-Pro exception because its Claude 4.6 routes lived on
    // 127.0.0.1:20129; both of those routes were `ag/*` and the gateway now
    // serves zero of them, so the gate moved to the Pro instance. A role on any
    // other provider is a bug.
    for (const [role, entry] of Object.entries(ROSTER)) {
      assert.ok(!String(entry.model).startsWith('ocp/'), `${role} must not route to ocp/*, got ${entry.model}`);
      assert.equal(entry.provider, 'nine-router', `${role} must use the nine-router provider`);
    }

    // Roster 2026-11-19: Codex (`cx/*`) added, `cbai` dropped entirely.
    //
    // `cbai/kimi-k3` was the last `cbai` route and it went to HTTP 429
    // "Credits exhausted", so the provider contributes nothing now. Every
    // route below was re-measured answering on the live gateway, and the
    // family spread (deepseek/gpt/glm/claude/gemini/mimo/nemotron) is what
    // lets `review-gate.mjs` keep enforcing review independence.
    const expected = {
      orchestrator: 'hive/deepseek-ai/deepseek-v4.1-flash-1017',
      worker: 'hive/deepseek-ai/deepseek-v4.1-flash-1017',
      worker_backup: 'oc/deepseek-v4.1-flash-free',
      reader: 'cx/gpt-5.6-luna',
      reviewer: 'hive/zai-org/glm-5.3-flash',
      reviewer_backup: 'zd/claude-sonnet-4-6',
      director: 'cx/gpt-5.6-luna[1m]',
      multimodal: 'zd/gemini-4-argon',
      visual: 'oc/mimo-v2.6-flash-free'
    };
    for (const [role, model] of Object.entries(expected)) {
      assert.equal(ROSTER[role]?.model, model, `${role} must resolve to Option A+ route ${model}`);
    }
    assert.equal(keys.length, Object.keys(expected).length + 4, `expected 13 roles, got ${keys.join(',')}`);

    // ── second run: nothing left to do ──────────────────────────────────────
    const second = runInstaller(resolved);
    const secondOut = `${second.stdout || ''}${second.stderr || ''}`;
    assert.equal(second.status, 2, `second run must exit 2 ("nothing to do"), got ${second.status}:\n${secondOut}`);
    assert.match(secondOut, /nothing to do/, `second run must say nothing to do:\n${secondOut}`);
    assert.match(secondOut, /ROSTER roles \(already done\)/, `second run must mark the step done:\n${secondOut}`);

    // The second run must not have changed index.js at all.
    assert.equal(readFileSync(installed, 'utf8'), after, 'the second run must not rewrite index.js');
  } finally {
    rmSync(resolved, { recursive: true, force: true });
  }
});

test('the installer REPAIRS a role that already exists but names a dead route', () => {
  // Measured defect: the step was "insert-only", keyed on the role NAME. Once
  // `product_gate` existed, the installer reported "(already done)" forever, so
  // a correct route change could never reach an installed plugin. It stayed on
  // `ag/claude-sonnet-4-6` — the Pro route that answers HTTP 200 with
  // "Claude Sonnet 4.6 is no longer available…" instead of grading anything.
  //
  // Presence is not correctness. A stale role must be rewritten; an unknown
  // provider/model must NOT be guessed at.
  const workdir = join(TMP_ROOT, `repair-${process.pid}`);
  const resolved = resolve(workdir);
  assert.ok(resolved.startsWith(join(WORKSPACE, 'v4', '.tmp') + '/'), 'refusing to clean a path outside v4/.tmp');
  try {
    copyInputs(SOURCE_PLUGIN, resolved);
    const installed = join(resolved, 'index.js');
    const source = readFileSync(installed, 'utf8');
    // Pre-state: the role exists but names a DEAD route. It must differ from
    // whatever the copy already says, or the "did it change?" precondition is
    // vacuous — an installation that is already stale would compare equal to
    // the stale pre-state and prove nothing.
    const stale = source.replace(
      /^  product_gate: \{ provider: '[^']+', model: '[^']+' \},$/m,
      "  product_gate: { provider: 'nine-router', model: 'ag/claude-opus-5-5' },"
    );
    assert.notEqual(stale, source, 'precondition: the role must exist to be repaired');
    assert.match(stale, /product_gate: \{ provider: 'nine-router', model: 'ag\/claude-opus-5-5' \}/);
    writeFileSync(installed, stale);

    const run = runInstaller(resolved);
    const out = `${run.stdout || ''}${run.stderr || ''}`;
    assert.equal(run.status, 0, `installer must repair, not refuse:\n${out}`);
    assert.match(out, /ok\s+ROSTER roles/, `the repair must be reported:\n${out}`);

    const after = readFileSync(installed, 'utf8');
    assert.match(
      after,
      /product_gate: \{ provider: 'nine-router', model: 'oc\/nemotron-3\.5-lightning-free' \}/,
      'the stale route must be rewritten to the current product_gate route'
    );
    assert.equal(
      (after.match(/^  product_gate: /gm) || []).length, 1,
      'the repair must not duplicate the key'
    );
  } finally {
    rmSync(resolved, { recursive: true, force: true });
  }
});

test('the installer updates stale Option A+ roster comments and PROFILES.default.description idempotently', async () => {
  const workdir = join(TMP_ROOT, `roster-prose-${process.pid}`);
  const resolved = resolve(workdir);
  assert.ok(resolved.startsWith(join(WORKSPACE, 'v4', '.tmp') + '/'), 'refusing to clean a path outside v4/.tmp');
  try {
    copyInputs(SOURCE_PLUGIN, resolved);
    const installed = join(resolved, 'index.js');
    let source = readFileSync(installed, 'utf8');
    // Construct stale pre-state: inject the two legacy generations of prose.
    // The installer rewrites EVERY known stale generation, so seeding the
    // oldest one is still a valid repair test after the current text changed.
    source = source
      .replace(
        /^  \/\/ Primary architect:.*$/m,
        '  // Reachable on explicit request only. Never chosen by the roster.'
      )
      // Match ANY roster description line, not one specific generation.
      //
      // The pre-state is "an old description is on disk", and which generation
      // that is depends on whether the machine has been re-installed. Pinning
      // the regex to the CURRENT text made this test fail on a machine still
      // carrying the previous sentence — the test was asserting the installer's
      // history rather than its behaviour.
      .replace(
        /^    description: '[^']*roster[^']*',$/m,
        "    description: 'One roster: Hive worker, Gemini reader, Hive GLM reviewer with a Zed Claude fallback, Argon direction.',"
      );
    writeFileSync(installed, source);
    assert.match(source, /Reachable on explicit request only/);
    assert.match(source, /Zed Claude fallback/);

    const first = runInstaller(resolved);
    const firstOut = `${first.stdout || ''}${first.stderr || ''}`;
    assert.equal(first.status, 0, `expected status 0 on repair, got ${first.status}:\n${firstOut}`);

    const after = readFileSync(installed, 'utf8');
    assert.doesNotMatch(after, /Reachable on explicit request only\. Never chosen by the roster\./);
    assert.doesNotMatch(after, /Zed Claude fallback/);
    assert.match(after, /Primary architect: Claude Sonnet 5\.5 \(Zed\)/);
    assert.match(after, /2026-11-19 roster:/);

    const second = runInstaller(resolved);
    assert.equal(second.status, 2, `second run must exit 2, got ${second.status}:\n${second.stdout || ''}`);
  } finally {
    rmSync(resolved, { recursive: true, force: true });
  }
});

test('every roster route is dispatchable: it must be in the allowlist', async () => {
  // Measured gap, 2026-11-19: the suite stayed GREEN while the installed
  // roster still pointed `director` and `product_gate` at `cbai/kimi-k3`,
  // whose provider had run out of credits (HTTP 429 code 14018). The suite
  // could not see it because nothing compared the two surfaces:
  //
  //   - `buildModelEntries` renders the allowlist from `ALLOWLIST`
  //   - the installer writes the roster from `ROSTER_MANAGED_LINES`
  //
  // Two lists, no invariant. A roster role pointing outside the allowlist is
  // refused at dispatch time by the host ("model is not allowed for this
  // Session"), so the failure is delayed from install to first use — which is
  // exactly the class of defect this file exists to catch.
  //
  // The check runs against the INSTALLER's declared lines, not the installed
  // file, so it fails in the workspace BEFORE anyone applies the change.
  const { ALLOWLIST } = await import('../v4/lib/cordis-patch.mjs');
  const { readFileSync } = await import('node:fs');
  const installer = readFileSync(INSTALLER, 'utf8');

  // Parse the two managed-line arrays rather than regex-scanning the whole
  // file: a `[1m]` route id contains `]`, and a loose pattern silently matched
  // only the 2 of 9 lines that happened not to contain brackets — a vacuous
  // pass, which is worse than no test.
  const declared = [];
  for (const arrayName of ['ROSTER_ROLE_BLOCK', 'ROSTER_MANAGED_LINES']) {
    const start = installer.indexOf(`const ${arrayName} = [`);
    assert.ok(start >= 0, `${arrayName} not found in the installer`);
    // The two arrays close differently: `ROSTER_ROLE_BLOCK` ends with
    // `].join('\n')` and `ROSTER_MANAGED_LINES` ends with a plain `];`.
    // Accept whichever comes first after the opening bracket.
    const candidates = [installer.indexOf('].join', start), installer.indexOf('\n];', start)]
      .filter((i) => i > start);
    assert.ok(candidates.length, `${arrayName} has no closing bracket`);
    const end = Math.min(...candidates);
    for (const m of installer.slice(start, end).matchAll(
      /"\s{2}([a-z_]+): \{ provider: '[^']+', model: '([^']+)' \},?"/g
    )) declared.push([m[1], m[2]]);
  }

  // A COUNT FLOOR, not just `> 0`. The first version of this test used a regex
  // that silently matched only 2 of the 9 managed lines (the `[1m]` route id
  // contains `]`), and `> 0` would have passed that vacuous pass. The roster
  // has 12 lines today: 3 in ROSTER_ROLE_BLOCK + 9 in ROSTER_MANAGED_LINES.
  // If the format drifts, this fails loudly instead of testing nothing.
  assert.equal(
    declared.length,
    12,
    `expected 12 roster lines (3 role-block + 9 managed); parser found ${declared.length} — `
    + 'a formatting change has made this test blind, fix the parser before trusting a green run'
  );
  assert.ok(declared.length > 0, 'no roster lines were found in the installer');
  const offAllowlist = declared.filter(([, model]) => !ALLOWLIST.includes(model));
  assert.deepEqual(
    offAllowlist,
    [],
    `these roster roles name a route absent from ALLOWLIST, so dispatch would be `
    + `refused at runtime: ${offAllowlist.map(([r, m]) => `${r}=${m}`).join(', ')}`
  );
});
