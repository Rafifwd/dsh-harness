/**
 * G2 (narrowing) — a mechanical execution packet is not a review.
 *
 * ## The measured false positive
 *
 * Reproduced against the shipped classifier:
 *
 *   classifyDispatch({ args: { description: 'Run test suite and report exit code' },
 *                     writesSince: 5 })
 *     -> { review: true, reason: 'read-only examination requested after 5 write(s)' }
 *
 * Rule 3 asks a structural question — "the parent produced something, does this
 * packet EXAMINE it?" — and answers it from `EXAMINE_STEMS`. `report` is one of
 * those stems, because a packet that says "report the bugs you find" really is a
 * review. But "report the exit code" is not: running a test suite is EXECUTION
 * of a command, and demanding a cross-family reviewer for it burns a cycle
 * every time and teaches the operator to route around the gate.
 *
 * ## The narrowing, and its exact boundary
 *
 * Rule 3 gains one exemption: if the description's FIRST word is a mechanical
 * execution verb (run / rerun / execute / invoke / launch) and the description
 * carries no strong review noun, the packet is execution.
 *
 * The boundary matters in both directions:
 *   - a genuine UI check with no runner verb keeps its cross-family gate;
 *   - "Run a review of the guard chain" still fires — rule 1 sees the noun
 *     before rule 3 is ever consulted, so the exemption cannot swallow it.
 *
 * Rules 1, 2 and 4 are deliberately untouched. This file pins both halves.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPlugin } from './harness.mjs';

const mod = await loadPlugin();
const { classifyDispatch } = mod;

/** Classify a description as if the parent had already written 5 times. */
function classify(description, { prompt = '', writesSince = 5 } = {}) {
  return classifyDispatch({ args: { description, prompt }, writesSince });
}

/** Every packet that must still demand an independent reviewer. */
const REVIEW_CASES = [
  'Review the implementation for edge cases',
  'Audit the persistence layer',
  'Verify implementation matches the spec',
  // No runner verb: a real UI check keeps its cross-family gate.
  'Check the UI at 390px and 1440px',
  'Inspect the diff for race conditions',
  'Assess whether the guard chain is wired'
];

/** Every packet that must be allowed as ordinary work. */
const WORK_CASES = [
  // The measured false positive.
  'Run test suite and report exit code',
  'Run the full test suite and report the exit code',
  'Execute npm test and report pass/fail counts',
  'Run typecheck',
  'Run the linter and report violations'
];

for (const description of REVIEW_CASES) {
  test(`REVIEW: "${description}"`, () => {
    const verdict = classify(description, { prompt: `${description}.` });
    assert.equal(
      verdict.review, true,
      `expected REVIEW after a write, got work (${verdict.reason}) — the gate would be bypassed`
    );
  });
}

for (const description of WORK_CASES) {
  test(`WORK: "${description}" is execution, not verification`, () => {
    const verdict = classify(description, { prompt: `${description}.` });
    assert.equal(
      verdict.review, false,
      `expected WORK, got REVIEW (${verdict.reason}) — a mechanical command would need a `
      + 'cross-family reviewer, which is the false positive this narrowing exists to remove'
    );
  });
}

test('the measured packet with no prior write stays work', () => {
  // With writesSince 0 rule 3 never fires; the exemption must not be the only
  // thing standing between this packet and a spurious review verdict.
  const verdict = classify('Run test suite and report exit code', {
    prompt: 'Run test suite and report exit code.',
    writesSince: 0
  });
  assert.equal(verdict.review, false, `expected work, got ${verdict.reason}`);
});

test('the exemption does not leak: rule 1 wins over a runner verb', () => {
  // "Run a review ..." starts with a mechanical verb and names a review. Rule 1
  // runs BEFORE rule 3, so the noun must decide.
  const verdict = classify('Run a review of the guard chain', {
    prompt: 'Run a review of the guard chain.'
  });
  assert.equal(
    verdict.review, true,
    `expected REVIEW (rule 1: review noun in the description), got ${verdict.reason}`
  );
  assert.match(String(verdict.reason), /review noun in the description/);
});

test('a runner verb plus a strong review noun is still review work', () => {
  // The exemption is "mechanical execution WITH NO strong review noun". An audit
  // the parent asked a child to run is still an audit. The last case is the one
  // that exercises the exemption list itself: it reaches review through rule 3
  // (the `check` stem), so the exemption is the only thing that could swallow it.
  for (const description of [
    'Run an audit of the persistence layer',
    'Execute a review of the guard chain',
    'Invoke the red-team check',
    'Run a second-opinion check of the diff'
  ]) {
    const verdict = classify(description, { prompt: `${description}.` });
    assert.equal(verdict.review, true, `"${description}" must stay REVIEW, got ${verdict.reason}`);
  }
});

test('execution is only execution when the runner verb comes FIRST', () => {
  // "Read the log, then run the suite" is a different packet: the runner verb
  // is not what the description leads with, so rule 3 keeps its original
  // behaviour and the reviewer requirement stands.
  const verdict = classify('Inspect the failure and run the suite', {
    prompt: 'Inspect the failure and run the suite.'
  });
  assert.equal(verdict.review, true, `expected REVIEW, got ${verdict.reason}`);
});

test('rule 4 is GONE: a review noun in the BODY no longer fires', () => {
  // INVERTED on 2026-11-12 (Fase 4a). This test previously pinned the opposite
  // behaviour: "an execution description with a review noun in the body still
  // demands an independent reviewer".
  //
  // That pin was protecting a measured defect. Replaying the nine cross-family
  // refusals from the audit window attributed FIVE of them to rule 4, and all
  // five were work packets whose bodies used words `ship-protocol` REQUIRES
  // ("acceptance criteria", "verify", "reviewable"). The test was asserting the
  // regression, which is why the mutation gate never caught it: a test that
  // pins the wrong behaviour cannot fail for the right reason.
  //
  // Rule 1 (description) and rule 3 (read-only exam after writes) still catch a
  // genuine review; `g2b-rule4-removed.test.mjs` proves that both directions.
  const verdict = classify('Run test suite and report exit code', {
    prompt: 'Run the suite, report the exit code, and do not review the code you are testing.'
  });
  assert.equal(
    verdict.review, false,
    `body wording must not classify a mechanical run as a review, got: ${verdict.reason}`
  );
});

/**
 * An INDEPENDENT cross-family review found this hole in the first version of the
 * mechanical-runner exemption, and it was real:
 *
 *   "Launch a security scan of the auth module and report findings" -> work
 *   "Execute an inspection of the migration SQL and report drift"   -> work
 *   "Run a sanity check on the exported API and report anomalies"   -> work
 *
 * All three are genuine read-after-write EXAMINATIONS. The first version waved
 * them through because it looked only at the first WORD of the description and
 * saw a runner verb. A runner verb is transitive: what makes a packet mechanical
 * is the OBJECT ("run the tests"), not the verb. A review has another VERB after
 * it ("run a scan").
 *
 * The second finding in the same review was a PRE-EXISTING defect this packet
 * inherited: `migration` matches the production stem `migrat`, so
 * "Inspect the migration SQL and report drift" was read as production by rule 2
 * even though it leads with an inspection. Fixed by comparing POSITIONS, the
 * same leftmost-wins principle `family()` already documents.
 */
const REVIEW_AFTER_RUNNER_VERB = [
  'Launch a security scan of the auth module and report findings',
  'Execute an inspection of the migration SQL and report drift',
  'Run a sanity check on the exported API and report anomalies',
  'Inspect the migration SQL and report drift',
  'Run an audit of the migration scripts'
];

test('a runner verb followed by an examination is still a REVIEW', () => {
  for (const description of REVIEW_AFTER_RUNNER_VERB) {
    const verdict = classifyDispatch({ args: { description }, writesSince: 5 });
    assert.equal(
      verdict.review, true,
      `"${description}" is an examination and must keep its cross-family gate, got: ${verdict.reason}`
    );
  }
});

test('a production verb with a later production NOUN stays production', () => {
  // The mirror image of the position fix: `migrat` must not make every packet
  // mentioning a migration into a review, and a leading production verb must win
  // over a later examination noun.
  const WORK = [
    'Migrate the database schema',
    'Execute the migration script',
    'Write the migration for orders table',
    'Refactor the migration module',
    'Implement the fix and report back'
  ];
  // NOTE: "Refactor the audit module" is deliberately NOT here. Rule 1 treats a
  // review NOUN in the description as decisive — pre-existing behaviour,
  // unchanged by this packet, and the conservative direction (a spurious
  // cross-family reviewer costs one handoff; a missed one lets work self-grade).
  // Asserting the opposite would encode a wish, not the contract.
  for (const description of WORK) {
    const verdict = classifyDispatch({ args: { description }, writesSince: 5 });
    assert.equal(verdict.review, false, `"${description}" is production, got: ${verdict.reason}`);
  }
});
