/**
 * P5 — the workspace must not retain copies of the profile that carry secrets.
 *
 * ## The defect this pins
 *
 * Verifying `patchProfileYaml()` against the LIVE profile was done by copying the
 * file into `out/b1/`. That file is not plain config: it holds the MCP `insert`
 * block, which carries `GOOGLE_WORKSPACE_CLIENT_SECRET` and a
 * `GOOGLE_WORKSPACE_REFRESH_TOKEN`. Worse, the rendered copy was written 0644
 * while its source is 0600.
 *
 * `.gitignore` does not ignore `out/` (only `out/analyzer.err` and `*.log`), so
 * a future `git init && git add -A` would have absorbed a live refresh token.
 *
 * The patcher needs no on-disk copy at all: `patchProfileYaml()` is pure, so the
 * verification can run in memory. This test enforces that no artifact under the
 * workspace ever contains secret-shaped material again.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = join(HERE, '..');
const SKIP_DIRS = new Set(['node_modules', '.git']);
/** Directories that are upstream vendor packages, not our output. */
const SKIP_PREFIXES = [join(WORKSPACE, 'out', 'nr-update')];

const SECRET_SHAPES = [
  [/1\/\/[0-9A-Za-z_-]{25,}/, 'Google OAuth refresh token'],
  [/GOCSPX-[0-9A-Za-z_-]{10,}/, 'Google OAuth client secret'],
  [/ya29\.[0-9A-Za-z_-]{20,}/, 'Google OAuth access token'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key block'],
  [/sk-ant-[0-9A-Za-z_-]{16,}/, 'Anthropic API key']
];

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      if (SKIP_PREFIXES.some((prefix) => full.startsWith(prefix))) continue;
      yield* walk(full);
    } else if (entry.isFile()) {
      yield full;
    }
  }
}

test('the workspace holds no copy of the credential-bearing profile patch', () => {
  // The real risk is not a recognisable token prefix: it is a byte-identical
  // copy of `~/.dsh/profiles/dsh-tui/cordis.patch.yml`, a file this repo
  // documents as holding a live OAuth credential block
  // (`v4/lib/cordis-patch.mjs:537`). One such copy was written 0644.
  //
  // The discriminator is a credential KEY with a VALUE on the same line — the
  // config shape — not a bare mention of the name in prose (the staged patch
  // warns about `GOOGLE[_]WORKSPACE_*` on purpose, and this audit names it).
  // Discriminate a COPY OF THE PROFILE from prose that merely names the keys.
  //
  // A profile copy is structurally unmistakable: it carries the MCP `insert`
  // block (`transport: stdio`) AND the Google Workspace env keys. Forbidden
  // patterns are matched as a PAIR rather than as a single key name, because
  // the repo legitimately names those keys in warnings (`validatePatch` refuses
  // them, and both the staged patch header and the audit report say so).
  //
  // Measured, so the severity is stated honestly: the values in the live profile
  // are `!!js process.env.NAME` expressions — no `1//`, `GOCSPX-` or `ya29.`
  // literal exists in the file. A copy therefore exposes config STRUCTURE
  // (env-var names, roster, provider names), not a usable token. It is still
  // config that must not accumulate in the workspace, one copy was written 0644,
  // and `out/` is not ignored.
  const MCP_BLOCK = /^\s*transport:\s*stdio\s*$/m;
  const GW_KEYS = /^\s*GOOGLE_WORKSPACE_(?:CLIENT_SECRET|REFRESH_TOKEN|CLIENT_ID)\s*:/m;
  const offenders = [];
  for (const path of walk(WORKSPACE)) {
    let stats;
    try { stats = statSync(path); } catch { continue; }
    if (stats.size > 3_000_000) continue;
    let text;
    try { text = readFileSync(path, 'utf8'); } catch { continue; }
    if (MCP_BLOCK.test(text) && GW_KEYS.test(text)) offenders.push(path.slice(WORKSPACE.length + 1));
  }
  assert.deepEqual(
    offenders, [],
    'the workspace must never retain a copy of the profile patch; verify the patcher '
      + 'in memory instead of copying the live file'
  );
});

test('no workspace artifact contains secret-shaped material', () => {
  const offenders = [];
  for (const path of walk(WORKSPACE)) {
    let stats;
    try { stats = statSync(path); } catch { continue; }
    // A 3 MB ceiling keeps this fast; real leaks are far smaller.
    if (stats.size > 3_000_000) continue;
    let text;
    try { text = readFileSync(path, 'utf8'); } catch { continue; }
    for (const [pattern, label] of SECRET_SHAPES) {
      if (pattern.test(text)) offenders.push(`${path.slice(WORKSPACE.length + 1)} (${label})`);
    }
  }
  assert.deepEqual(
    offenders, [],
    'the workspace must never retain credential material; remove the artifact and '
      + 'verify the patcher in memory instead of copying the live profile'
  );
});

test('the guard itself can detect a planted secret', () => {
  // A check that cannot fail is not a check. Assert the detector fires on a
  // synthetic value assembled at runtime, so this file contains no literal that
  // would itself trip the scan above.
  const synthetic = 'GOCSPX-' + 'A'.repeat(20);
  const hit = SECRET_SHAPES.find(([pattern]) => pattern.test(synthetic));
  assert.ok(hit, 'the detector must recognise a fresh client-secret shape');
  assert.equal(hit[1], 'Google OAuth client secret');
});

test('the documented test count is not stale', () => {
  // Drift found by an independent cross-check: AGENTS.md still claimed "310
  // tests" while the suite had grown past 350.
  //
  // This is a DRIFT DETECTOR, not an exact accounting, and it says so: it counts
  // `test(` call sites, while `node --test` reports a slightly different total
  // because it also emits subtests. The counts here are 356 call sites against
  // 355 reported, so an exact equality assertion would be wrong and would fail
  // for a reason unrelated to staleness.
  //
  // What it does catch: adding a test file (or a batch of tests) without
  // updating the documented number. The tolerance is small enough that one
  // dropped or added file trips it, and wide enough that subtest accounting
  // never does.
  const agents = readFileSync(join(WORKSPACE, 'AGENTS.md'), 'utf8');
  const claims = [...agents.matchAll(/\b(\d{2,4})\s*(?:pengujian|tes)\b/g)].map((m) => Number(m[1]));
  assert.ok(claims.length > 0, 'AGENTS.md must state a test count');

  const files = readdirSync(join(WORKSPACE, 'plugin-tests')).filter((n) => n.endsWith('.test.mjs'));
  let callSites = 0;
  for (const name of files) {
    const text = readFileSync(join(WORKSPACE, 'plugin-tests', name), 'utf8');
    callSites += (text.match(/\btest\s*\(/g) || []).length;
  }
  assert.ok(callSites > 0, 'the suite must declare tests');

  for (const n of claims) {
    assert.ok(
      Math.abs(n - callSites) <= 5,
      `AGENTS.md claims ${n} tests but the suite has ${callSites} test() call sites; update the docs`
    );
  }
});

test('staged policy and skill files stay within byte budgets and keep 5 [restored] markers', () => {
  const skillBuf = readFileSync(join(WORKSPACE, 'v4', 'skills', 'ship-protocol', 'SKILL.md'));
  assert.ok(
    skillBuf.length <= 5200,
    `ship-protocol/SKILL.md is ${skillBuf.length} bytes, exceeds 5200-byte limit`
  );

  const agentsBuf = readFileSync(join(WORKSPACE, 'config-patches', '02-global-agents-v4.md'));
  assert.ok(
    agentsBuf.length <= 8000,
    `02-global-agents-v4.md is ${agentsBuf.length} bytes, exceeds 8000-byte limit`
  );

  const restoredMatches = agentsBuf.toString('utf8').match(/\[restored\]/g) || [];
  assert.equal(
    restoredMatches.length, 5,
    `02-global-agents-v4.md must contain exactly 5 [restored] markers, found ${restoredMatches.length}`
  );
});
