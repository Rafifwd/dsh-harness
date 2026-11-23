#!/usr/bin/env node
/**
 * Distinguish a REAL green from a green that only passes because nothing
 * blocks anything.
 *
 * A guard suite has an easy failure mode: a test asserting "independent
 * reviewer is allowed" passes trivially while the guard is absent, and later
 * passes for a different reason after it is added. That looks like progress and
 * is not. This probe pairs every "should allow" assertion with the matching
 * "should block" assertion that proves the guard is actually looking.
 */
const pairs = [
  {
    guard: 'G2 review detection',
    allows: 'a genuinely independent reviewer is still allowed after a write',
    blocks: 'a same-family "check the diff" after a write is treated as review',
    note: 'the allow case is only meaningful once the block case fires'
  },
  {
    guard: 'G1 workspace directive',
    allows: 'a non-ocp dispatch does not need @workspace:',
    blocks: 'ocp dispatch without @workspace: is blocked',
    note: 'the allow case is only meaningful once ocp is actually checked'
  },
  {
    guard: 'G2 delegation-only scope',
    allows: 'read and grep stay allowed under delegation-only',
    blocks: 'workflow is blocked while delegation-only is on',
    note: 'allow is trivially true while workflow is also allowed, i.e. the mode checks nothing'
  },
  {
    guard: 'G4 path boundary',
    allows: 'a write inside the workspace is allowed',
    blocks: 'traversal out of the workspace is blocked',
    note: 'allow is trivially true while nothing checks paths at all'
  }
];

console.log('=== green-without-guard audit ===\n');
for (const p of pairs) {
  console.log(`${p.guard}`);
  console.log(`  ALLOW case : ${p.allows}`);
  console.log(`  BLOCK case : ${p.blocks}`);
  console.log(`  ${p.note}`);
  console.log('');
}
console.log('Rule: an ALLOW test is only evidence once its paired BLOCK test is green.');
console.log('Until then, treat these greens as UNPROVEN, not as covered behaviour.');
