/**
 * WP-6 — the controlled installer must be provably safe before it is trusted.
 *
 * These tests exercise `v4/install-v4-configs.mjs` and its two helpers against a
 * SANDBOX home under `v4/.tmp/`, never against the operator's real files. That
 * distinction is the whole point of the file: the installer writes to
 * `~/Projects/dsh-routingV2`, `~/.dsh/` and `~/.agents/skills/`, so a bug here is
 * a broken harness rather than a failing test.
 *
 * The properties asserted are the ones whose failure would be silent:
 *   1. a dry-run writes ZERO bytes;
 *   2. `--apply` without `--yes` refuses and exits 3;
 *   3. the MCP/credential region of the profile patch is byte-identical after
 *      the surgical rewrite (the real risk of touching that file at all);
 *   4. `!!js` expressions survive (a YAML round-trip would destroy them);
 *   5. the profile patch is idempotent (a second run is a no-op);
 *   6. state compaction collapses duplicates and keeps the MAX count.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const INSTALLER = join(ROOT, 'v4', 'install-v4-configs.mjs');
const EVIDENCE = join(ROOT, 'v4', 'evidence', 'gateway-models-evidence.json');

const { patchProfileYaml, ALLOWLIST, NONPRO_ALLOWLIST, NONPRO_PROVIDER } = await import('../v4/lib/cordis-patch.mjs');
const { dedupeStateFile } = await import('../v4/lib/state-compact.mjs');

const evidence = () => JSON.parse(readFileSync(EVIDENCE, 'utf8')).data;
const sha = (text) => createHash('sha256').update(text).digest('hex');

/** A profile patch shaped like the real one: !!js tags, a credential block, both regions. */
function sampleProfile({ cred = 'SANDBOX_PLACEHOLDER_NOT_A_SECRET' } = {}) {
  return [
    'insert:',
    '  - id: mcp-google-workspace',
    '    config:',
    '      env:',
    `        GOOGLE_WORKSPACE_CLIENT_ID: ${cred}`,
    `        GOOGLE_WORKSPACE_REFRESH_TOKEN: ${cred}`,
    'id: llm-pi-ai',
    '  config:',
    '    providers:',
    '      nine-router:',
    '        models:',
    '          - id: old/route',
    '            contextWindow: 1',
    '        retryPolicy:',
    '          mode: normal',
    'id: dsh-tui',
    '  config:',
    '    preset: !!js process.env.DSH_TUI_PRESET ?? undefined',
    'id: dsh-tui-subagent-model-selection-settings',
    '  config:',
    '    allowedModels:',
    '      - { provider: nine-router, model: old/route }',
    ''
  ].join('\n');
}

/** Locate a block key: start offset, end offset, and its indent. */
function locate(text, key) {
  const m = new RegExp(`^([ \\t]*)${key}:[ \\t]*$`, 'm').exec(text);
  if (!m) return null;
  const start = m.index;
  const indent = m[1].length;
  const lines = text.slice(start).split('\n');
  let consumed = 1;
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) { consumed += 1; continue; }
    if ((line.length - line.trimStart().length) <= indent) break;
    consumed += 1;
  }
  return { start, end: start + lines.slice(0, consumed).join('\n').length, indent };
}

test('the profile patch leaves the MCP/credential region byte-identical', () => {
  const before = sampleProfile();
  const after = patchProfileYaml(before, { evidence: evidence() });

  const headBefore = before.slice(0, locate(before, 'models').start);
  const headAfter = after.slice(0, locate(after, 'models').start);
  assert.equal(sha(headAfter), sha(headBefore), 'the credential block must not change by one byte');
  assert.ok(after.includes('GOOGLE_WORKSPACE_REFRESH_TOKEN: SANDBOX_PLACEHOLDER_NOT_A_SECRET'));
});

test('the profile patch preserves every !!js expression', () => {
  const before = sampleProfile();
  const after = patchProfileYaml(before, { evidence: evidence() });
  assert.equal((after.match(/!!js/g) || []).length, (before.match(/!!js/g) || []).length);
  assert.ok(after.includes('!!js process.env.DSH_TUI_PRESET'));
});

test('the profile patch is idempotent and keeps the file tail empty', () => {
  const before = sampleProfile();
  const once = patchProfileYaml(before, { evidence: evidence() });
  const twice = patchProfileYaml(once, { evidence: evidence() });
  assert.equal(twice, once, 'a second run must be a no-op, not re-indent the blocks');

  const allowed = locate(once, 'allowedModels');
  assert.equal(once.slice(allowed.end), '', 'allowedModels is the last region here');
  assert.equal(once.endsWith('\n'), before.endsWith('\n'), 'trailing newline must survive');
});

test('the profile patch writes every model and allowed route, plus the non-Pro provider', () => {
  const after = patchProfileYaml(sampleProfile(), { evidence: evidence() });
  const models = locate(after, 'models');
  const allowed = locate(after, 'allowedModels');
  const allRoutes = [...ALLOWLIST, ...NONPRO_ALLOWLIST];

  // The Pro provider's `models:` list holds the Pro allowlist only; the non-Pro
  // routes are declared under the SECOND provider (asserted separately below).
  assert.equal(
    (after.slice(models.start, models.end).match(/^[ \t]*- id: /gm) || []).length,
    ALLOWLIST.length,
    'the Pro models block must declare exactly the Pro allowlist'
  );
  assert.equal(
    (after.slice(allowed.start, allowed.end).match(/\{ provider: [a-z-]+, model:/g) || []).length,
    allRoutes.length,
    'allowedModels must cover both providers'
  );
  assert.equal((after.match(/reasoningEfforts:/g) || []).length, 1,
    'only hive/deepseek-ai/deepseek-v4.1-flash-1017 advertises effort support');
  assert.ok(!after.includes('- id: old/route'), 'the replaced route must be gone');

  // The second provider is declared ONLY when it has a live route to serve.
  // Since 2026-11-18 its two `ag/*` routes are gone from the gateway, so the
  // list is empty and the provider block must be absent — a provider entry with
  // a childless `models:` key would parse as YAML null.
  if (NONPRO_ALLOWLIST.length) {
    assert.match(after, /nine-router-nonpro:/, 'the patch must declare the non-Pro provider');
    assert.match(after, /baseURL: http:\/\/127\.0\.0\.1:20129\/v1/);
    for (const id of NONPRO_ALLOWLIST) {
      assert.ok(
        after.includes(`- { provider: ${NONPRO_PROVIDER}, model: ${id} }`),
        `${id} must be dispatched through ${NONPRO_PROVIDER}`
      );
    }
  } else {
    assert.doesNotMatch(
      after,
      /nine-router-nonpro:/,
      'a non-Pro provider with no live route must not be declared at all'
    );
  }
  // The Pro provider must no longer declare the stub routes, or a dispatch could
  // still land on the instance that answers with "no longer available".
  const proBlock = after.slice(models.start, models.end);
  for (const id of NONPRO_ALLOWLIST) {
    assert.ok(!proBlock.includes(`- id: ${id}`), `${id} must not be declared under the Pro provider`);
  }
});

test('a dry-run writes nothing and reports what it would do', () => {
  const home = mkdtempSync(join(tmpdir(), 'v4-home-'));
  try {
    mkdirSync(join(home, '.dsh'), { recursive: true });
    mkdirSync(join(home, '.agents', 'skills', 'better-ui'), { recursive: true });
    writeFileSync(join(home, '.dsh', 'AGENTS.md'), 'ORIGINAL POLICY\n');
    writeFileSync(join(home, '.agents', 'skills', 'better-ui', 'SKILL.md'), '---\nname: better-ui\n---\nbody\n');
    const agentsBefore = readFileSync(join(home, '.dsh', 'AGENTS.md'), 'utf8');
    const skillBefore = readFileSync(join(home, '.agents', 'skills', 'better-ui', 'SKILL.md'), 'utf8');

    const result = spawnSync(process.execPath, [INSTALLER], {
      encoding: 'utf8', env: { ...process.env, HOME: home }
    });
    assert.equal(result.status, 0, `dry-run must exit 0, got ${result.status}: ${result.stderr}`);
    assert.equal(readFileSync(join(home, '.dsh', 'AGENTS.md'), 'utf8'), agentsBefore, 'dry-run must not write AGENTS.md');
    assert.equal(
      readFileSync(join(home, '.agents', 'skills', 'better-ui', 'SKILL.md'), 'utf8'), skillBefore,
      'dry-run must not write a skill'
    );
    assert.ok(!existsSync(join(home, '.agents', 'skills', 'ship-protocol')), 'dry-run must not create a skill dir');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('--apply without --yes refuses and writes nothing', () => {
  const home = mkdtempSync(join(tmpdir(), 'v4-home-'));
  try {
    mkdirSync(join(home, '.dsh'), { recursive: true });
    writeFileSync(join(home, '.dsh', 'AGENTS.md'), 'ORIGINAL POLICY\n');

    const result = spawnSync(process.execPath, [INSTALLER, '--apply', '--only=agents'], {
      encoding: 'utf8', env: { ...process.env, HOME: home }
    });
    assert.equal(result.status, 3, 'an unconfirmed --apply must exit 3');
    assert.equal(readFileSync(join(home, '.dsh', 'AGENTS.md'), 'utf8'), 'ORIGINAL POLICY\n',
      'a refused apply must not touch the file');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('state compaction collapses duplicates, keeps the MAX, and is lossless for a live root', () => {
  const dir = mkdtempSync(join(tmpdir(), 'v4-state-'));
  try {
    const path = join(dir, 'state.json');
    const writes = [];
    const reviews = [];
    for (let i = 0; i < 2000; i += 1) writes.push([`root-${i % 4}`, (i % 9) + 1, i]);
    for (let i = 0; i < 500; i += 1) reviews.push([`root-${i % 4}`, 3, i]);
    writeFileSync(path, JSON.stringify({ version: 1, savedAt: 1, slots: [], reservations: [], children: [], writes, reviews }));

    const result = dedupeStateFile(path, { backup: () => null, settleMs: 0 });
    assert.equal(result.ok, true, `compaction failed: ${result.reason}`);

    const after = JSON.parse(readFileSync(path, 'utf8'));
    assert.equal(after.writes.length, 4, 'one row per root');
    assert.equal(after.reviews.length, 4);
    assert.equal(after.writes.find((r) => r[0] === 'root-0')[1], 9, 'the MAX count survives, not the last');
    assert.ok(result.writesAfter < result.writesBefore);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the installer refuses a frontmatter-less skill rather than guessing where to edit', async () => {
  const { setDisableModelInvocation } = await import('../v4/install-v4-configs.mjs');
  assert.throws(() => setDisableModelInvocation('no frontmatter here\n'), /frontmatter/);
  const patched = setDisableModelInvocation('---\nname: x\n---\nbody\n');
  assert.match(patched, /^---\nname: x\ndisable-model-invocation: true\n---\n/);
  // Idempotent: an existing key is rewritten, not duplicated.
  const twice = setDisableModelInvocation(patched);
  assert.equal((twice.match(/disable-model-invocation:/g) || []).length, 1);
});
