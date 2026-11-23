/**
 * Fase 4a — rule 4 is removed: a review noun in the BODY is not a review.
 *
 * ## The defect this prevents (measured, not argued)
 *
 * `classifyDispatch` used to end with rule 4: "a review noun anywhere in the
 * body". Every work packet is allowed — indeed REQUIRED by `ship-protocol` — to
 * mention review, verification and acceptance criteria, so the rule fired on
 * ordinary implementation work.
 *
 * Replaying the 9 cross-family refusals from the 2026-11-08..12 window through
 * `classifyDispatch` with their real payloads attributed them as:
 *
 *   rule 1 (review noun in the DESCRIPTION)  3
 *   rule 3 (read-only exam after N writes)   1
 *   rule 4 (review noun in the BODY)         5   <-- all five were work packets
 *
 * Five of nine refusals cost the parent a wasted round and taught it that
 * delegating is unreliable. `ship-protocol:35-46` mandates the words that
 * triggered them.
 *
 * ## What is asserted
 *
 *   1. A work packet whose body says "verify", "acceptance criteria" or "review"
 *      is NOT classified a review. (The old behaviour, pinned as wrong.)
 *   2. A review noun in the DESCRIPTION is still decisive (rule 1 survives).
 *   3. A read-only examination after a write is still a review (rule 3 survives)
 *      — the genuinely useful signal is unchanged.
 *   4. Boundary: a body noun does not smuggle a same-family review through when
 *      the description IS a review.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const { classifyDispatch } = await import(
  new URL('../v3/plugin/review-gate.mjs', import.meta.url)
);

/** A plausible implementation packet, as agents actually write them. */
const WORK_PACKET = [
  'TASK: implement the parser module.',
  'Acceptance criteria: all tests pass. Check commands: `node --test`.',
  'Verify your work before reporting. Report the exit code, do not review the design.',
  'Files: src/parser.mjs.'
].join('\n');

test('rule 4 is gone: a work body mentioning review/verify is not a review', () => {
  const verdict = classifyDispatch({
    args: { description: 'Build the parser module', prompt: WORK_PACKET },
    writesSince: 5
  });
  assert.equal(
    verdict.review, false,
    `a work packet that merely MENTIONS review must not be treated as a review `
    + `(got "${verdict.reason}") — this is the false positive that cost 5 of 9 refusals`
  );
});

test('the REAL payloads that were refused are no longer reviews', () => {
  // These are the measured descriptions from the audit window, with the body
  // wording that actually triggered rule 4. Replaying them is what proves the
  // fix, not a synthetic phrase list.
  const measured = [
    ['Riset harness engineering',
      'Covers lane state, retry & error handling, streaming, patch/diff application, '
      + 'verification loops (test running), MCP client, skills loader.'],
    ['WP-1 roster family and config staging',
      'Create config-patches/01 as the REVIEWABLE SPEC with two parts.'],
    ['Enumerate coherence defects in docs',
      'You are a cross-family reviewer. Find and report defects with file:line.']
  ];
  for (const [description, prompt] of measured) {
    const verdict = classifyDispatch({ args: { description, prompt }, writesSince: 5 });
    assert.equal(
      verdict.review, false,
      `"${description}" was wrongly refused as a review via "${verdict.reason}" — `
      + 'this is one of the 5 measured false positives'
    );
  }
});

test('rule 1 survives: a review noun in the DESCRIPTION is still decisive', () => {
  const verdict = classifyDispatch({
    args: { description: 'Review the parser for defects', prompt: 'Find bugs. Files: src/parser.mjs.' },
    writesSince: 0
  });
  assert.equal(verdict.review, true, 'a description that names a review must still be treated as one');
  assert.match(String(verdict.reason), /description/, 'and it must say so');
});

test('rule 3 survives: read-only examination after a write is still a review', () => {
  const verdict = classifyDispatch({
    args: { description: 'Inspect the parser output', prompt: 'Read only. Report what you find.' },
    writesSince: 5
  });
  assert.equal(verdict.review, true, 'the useful structural signal must not be lost with rule 4');
});

test('boundary: a body noun cannot smuggle a same-family review through', () => {
  // The description IS a review, so the packet is a review no matter what the
  // body says. Removing rule 4 must not create a bypass in this direction.
  const verdict = classifyDispatch({
    args: { description: 'Audit the migration for data loss', prompt: 'Implement nothing. Just report.' },
    writesSince: 5
  });
  assert.equal(verdict.review, true, 'removing rule 4 must not weaken the description-based detection');
});

test('boundary: an empty body and empty description is not a review', () => {
  const verdict = classifyDispatch({ args: {}, writesSince: 5 });
  assert.equal(verdict.review, false, 'no signal at all must stay "not a review"');
});
