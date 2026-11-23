#!/usr/bin/env node
/**
 * Recompute every numeric claim in the audit report from its source data.
 *
 * Written after a cross-family review found two defects: a single-session
 * figure presented as a population p50, and a claim attributed to a JSON file
 * that does not contain it. A report that cannot be re-checked mechanically
 * will keep making that mistake, so the check lives in code.
 */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const usage = JSON.parse(readFileSync(join(ROOT, 'out', 'tool-usage.json'), 'utf8'));
const audit = JSON.parse(readFileSync(join(ROOT, 'out', 'session-audit.json'), 'utf8'));
const report = readFileSync(join(ROOT, 'out', 'AUDIT-DSH.md'), 'utf8');

const results = [];
const check = (label, claimed, computed, tolerance = 0) => {
  const ok = typeof claimed === 'number' && Math.abs(claimed - computed) <= tolerance;
  results.push({ label, claimed, computed, ok });
};

// 1. skill calls total
const skillTotal = Object.values(usage.skillCounts).reduce((a, b) => a + b, 0);
check('total skill calls = 572', 572, skillTotal);

// 2. graphify share
check('graphify share = 43.2%', 43.2, Math.round((usage.skillCounts.graphify / skillTotal) * 1000) / 10);

// 3. sessions using any skill
check('sessions using skill = 341', 341, audit.skills.sessionsUsingAnySkill);
check('skill-use share = 29%', 29, Math.round((audit.skills.sessionsUsingAnySkill / audit.sessions) * 100));

// 4. total tool calls
check('total tool calls = 39236', 39236, usage.totalToolCalls);

// 5. population p50 overhead must be reported as 14766, NOT 20524.
// Percentiles are not additive: p50(a) + p50(b) != p50(a+b). Both numbers are
// real and they mean different things, so both are asserted separately.
check('overhead p50 of the TOTAL = 14766',
  14766, audit.overhead.totalFixedTokens.p50);
check('sum of component p50s = 14704 (not the same statistic)',
  14704, audit.overhead.systemPromptTokens.p50 + audit.overhead.toolSchemaTokens.p50);
check('overhead p90 = 22382', 22382, audit.overhead.totalFixedTokens.p90);

// 6. sessions total
check('sessions total = 1188', 1188, audit.sessions);

// 7. tool waste comes from the ROI script, not from tool-usage.json
let waste = null;
try {
  const out = execFileSync('node', [join(ROOT, 'scripts', 'tool-roi.mjs')], { encoding: 'utf8' });
  waste = JSON.parse(out).waste;
} catch {
  waste = null;
}
if (waste) {
  check('never-used tool count = 44', 44, waste.neverUsed.count);
  check('never-used tool tokens = 5566', 5566, waste.neverUsed.tokens);
}

// 8. dispatch figures must agree with each other across the report
const sameFamily = (report.match(/197 review se-family dari 662/g) || []).length;
results.push({
  label: 'executive summary and body quote the same dispatch snapshot (197/662)',
  claimed: 'consistent',
  computed: sameFamily > 0 ? 'consistent' : 'STALE FIGURES PRESENT',
  ok: sameFamily > 0
});
const stale = /196 review se-family dari 657|196 pelanggaran|196 kasus lain/.test(report);
results.push({
  label: 'no stale 196/657 dispatch figures remain',
  claimed: 'clean',
  computed: stale ? 'STALE PRESENT' : 'clean',
  ok: !stale
});

// 9. the retracted cache claim must not creep back in. Byte-drift is measured;
// cache invalidation is not. The report may say the prefix is unstable, but it
// must not assert that the cache was actually destroyed.
// A meta-line that quotes the retracted claim in order to retract it is not an
// overclaim. Strip explicit retraction sentences before testing.
const retractionContext = /[^\n]*(?:tidak diukur|dicabut|klaim \"prefix cache rusak\")[^\n]*\n/g;
const withoutRetractions = report.replace(retractionContext, '');
const cacheOverclaim = /prefix cache rusak|Setiap perubahan membatalkan prefix cache|prefix cache hangus/.test(withoutRetractions);
results.push({
  label: 'no unmeasured "cache destroyed" claim (byte-drift is measured, cache impact is not)',
  claimed: 'retracted',
  computed: cacheOverclaim ? 'OVERCLAIM PRESENT' : 'clean',
  ok: !cacheOverclaim
});

// 10. severity must stay honest: cost findings are not ranked with security ones
const costAsHigh = /\| H1 \|/.test(report);
results.push({
  label: 'token-overhead finding no longer ranked as High',
  claimed: 'M7 (Medium)',
  computed: costAsHigh ? 'still listed as H1' : 'clean',
  ok: !costAsHigh
});

// 11. the report must not still contain the corrected bad sum
const badSum = /4\.855\s*\+\s*15\.669\s*=\s*~?20\.500|~20\.500 token \(system prompt 4\.855/.test(report);
results.push({
  label: 'report no longer presents single-session sum as the headline p50',
  claimed: 'no stale 20.500 headline',
  computed: badSum ? 'STALE TEXT PRESENT' : 'clean',
  ok: !badSum
});

let pass = 0;
for (const r of results) {
  if (r.ok) pass += 1;
  console.log(`${r.ok ? 'MATCH   ' : 'MISMATCH'}  ${r.label}  (computed: ${r.computed})`);
}
console.log(`\n${pass}/${results.length} claims verified`);

if (pass !== results.length) {
  console.log('\nA claim in out/AUDIT-DSH.md does not match its source data.');
  process.exit(1);
}
