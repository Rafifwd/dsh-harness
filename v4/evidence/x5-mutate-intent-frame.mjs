/**
 * X5/WP-A mutation probe — PARENT-SIDE, complementary to `mutation-check.mjs`.
 *
 * `mutation-check.mjs` proves the six WP-2/WP-3 guards are covered by their own
 * suites. It says nothing about the X5 additions, so this harness asks the
 * narrower question: if a single number or token in the new intent-frame logic
 * changed, would any test notice?
 *
 * ## Why it mutates in place
 *
 * The p1 suite imports `../v3/plugin/protocol-router.mjs` by RELATIVE path, so
 * `ROUTING_PLUGIN=...` cannot redirect it. The first version of this harness
 * mutated a COPY in `/tmp` and reported 17/17 "survived" — a completely false
 * result that would have been read as "the new tests are weak". The file is
 * therefore mutated in place, with the original bytes restored and verified in
 * a `finally`, exactly as the real mutation harness does.
 *
 * ## Baseline gate
 *
 * If the unmutated suite is not green, every "killed" below is noise. The run
 * aborts instead of reporting.
 *
 * Run: node v4/evidence/x5-mutate-intent-frame.mjs
 * Exit 0 = every mutant killed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = `${ROOT}/v3/plugin/protocol-router.mjs`;
const TEST_FILE = 'p1-protocol-router';

/**
 * Each mutant is ONE edit of a constant, a regex anchor, or a branch condition.
 * The list is deliberately skewed toward the numbers the spec pins, because a
 * wrong-but-plausible constant is the failure this whole work package is about.
 */
/** The exact source line the two `strip:` mutants rewrite. */
const STRIP_LINE = "  const stripped = stripQuoteBlocks(raw).replace(FENCE_BLOCK_RE, ' ');";

const MUTANTS = [
  ['context window 40 -> 400', 'const DB_TABLE_CONTEXT_WINDOW = 40;', 'const DB_TABLE_CONTEXT_WINDOW = 400;'],
  ['context window 40 -> 4', 'const DB_TABLE_CONTEXT_WINDOW = 40;', 'const DB_TABLE_CONTEXT_WINDOW = 4;'],
  ['presentation window 40 -> 400', 'const DB_TABLE_PRESENTATION_WINDOW = 40;', 'const DB_TABLE_PRESENTATION_WINDOW = 400;'],
  ['frame edge 200 -> 100', 'const INTENT_FRAME_EDGE = 200;', 'const INTENT_FRAME_EDGE = 100;'],
  ['frame edge 200 -> 1000', 'const INTENT_FRAME_EDGE = 200;', 'const INTENT_FRAME_EDGE = 1000;'],
  ['frame span 320 -> 5000', 'const INTENT_FRAME_SPAN = 320;', 'const INTENT_FRAME_SPAN = 5000;'],
  ['frame span 320 -> 10', 'const INTENT_FRAME_SPAN = 320;', 'const INTENT_FRAME_SPAN = 10;'],
  ['objective cap 1000 -> 10', 'const OBJECTIVE_MAX_CHARS = 1000;', 'const OBJECTIVE_MAX_CHARS = 10;'],
  // The goal envelope is parsed by index now, so the mutants follow the parser.
  ['goal: round 1 -> round <= 2', 'if (Number(digits) !== 1) return null;', 'if (Number(digits) > 2) return null;'],
  ['goal: accept any round number', 'if (Number(digits) !== 1) return null;', 'if (!digits) return null;'],
  ['goal: skip the closing-tag check', 'if (close < 0) return null;', 'if (false) return null;'],
  ['goal: last Round wins, not first', 'const roundAt = body.indexOf(GOAL_ROUND_KEY, quoteClose);', 'const roundAt = body.lastIndexOf(GOAL_ROUND_KEY);'],
  ['DDL verb list: drop buatkan', '(?:buat|buatkan|buatlah|', '(?:buat|buatlah|'],
  ['DDL: ignore presentation veto', 'if (!containsAny(presentationWindow, DB_TABLE_PRESENTATION_WORDS)) {', 'if (true) {'],
  ['strip: remove quote-block strip', STRIP_LINE, "const stripped = raw.replace(FENCE_BLOCK_RE, ' ');"],
  ['strip: remove fence strip', STRIP_LINE, 'const stripped = stripQuoteBlocks(raw);'],
  ['quote: pair from the END, not the top', 'const closer = markerIndexes[m + 1];', 'const closer = markerIndexes[markerIndexes.length - 1 - m];'],
  ['ddl gap veto disabled', 'if (DB_TABLE_DDL_RE.test(upTo) && !containsAny(upTo, DB_TABLE_DDL_GAP_VETO)) return true;', 'if (DB_TABLE_DDL_RE.test(upTo)) return true;'],
  ['context: re-join the two sides', 'if (containsAny(before, DB_CONTEXT_WORDS) || containsAny(after, DB_CONTEXT_WORDS)) return true;', 'if (containsAny(`${before} ${after}`, DB_CONTEXT_WORDS)) return true;'],
  ['strip: dangling fence disabled', 'if (stripped.length > INTENT_FRAME_SPAN) {', 'if (false) {'],
  ['classify: raw text not frame', 'const text = normalize(extractIntentFrame(input));', 'const text = normalize(input);'],
  ['hasDbTableSignal: always false', "if (typeof text !== 'string' || !text) return false;", 'if (true) return false;'],
  ['goal: accept any non-user kind', "if (source.kind === 'goal') return Boolean(goalRoundObjective(text));", "if (source.kind !== 'user') return Boolean(goalRoundObjective(text));"]
];

const original = readFileSync(SRC, 'utf8');
let dirty = false;

function restore() {
  if (!dirty) return;
  writeFileSync(SRC, original);
  dirty = false;
}
process.on('SIGINT', () => { restore(); process.exit(130); });
process.on('SIGTERM', () => { restore(); process.exit(143); });

/** Run the focused suite and return the failure count, or null on a crash. */
function runSuite() {
  const result = spawnSync(process.execPath, [`${ROOT}/plugin-tests/run.mjs`, TEST_FILE], {
    cwd: ROOT, encoding: 'utf8'
  });
  const output = `${result.stdout || ''}${result.stderr || ''}`;
  if (!/^# tests/m.test(output)) return null;
  const match = /^# fail (\d+)/m.exec(output);
  return match ? Number(match[1]) : 0;
}

const baseline = runSuite();
if (baseline !== 0) {
  console.error(`FATAL: baseline is not green (${baseline} failures); mutation results would be meaningless.`);
  process.exit(2);
}
console.log('baseline green\n');

let survived = 0;
for (const [label, from, to] of MUTANTS) {
  if (!original.includes(from)) {
    console.log(`${'ANCHOR-MISSING'.padEnd(20)} ${label}  <- the code moved; fix this harness`);
    survived += 1;
    continue;
  }
  try {
    dirty = true;
    writeFileSync(SRC, original.replace(from, to));
    const failures = runSuite();
    if (failures === null) console.log(`${'KILLED (crash)'.padEnd(20)} ${label}`);
    else if (failures > 0) console.log(`${`KILLED (${failures} red)`.padEnd(20)} ${label}`);
    else { console.log(`${'SURVIVED'.padEnd(20)} ${label}`); survived += 1; }
  } finally {
    restore();
    if (readFileSync(SRC, 'utf8') !== original) {
      console.error('FATAL: protocol-router.mjs was not restored byte-for-byte; aborting.');
      process.exit(3);
    }
  }
}

console.log(`\n${MUTANTS.length - survived}/${MUTANTS.length} mutants killed.`);
if (survived) {
  console.log(`${survived} survived — those behaviours are NOT pinned by a test.`);
  process.exit(1);
}
console.log('The intent-frame logic is pinned: every single-token mutation turns the suite red.');
