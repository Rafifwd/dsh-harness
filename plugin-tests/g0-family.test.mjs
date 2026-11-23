/**
 * G0 — family classification and the review gate that consumes it.
 *
 * ## Design rule for this file
 *
 * A test that passes when the implementation is replaced by `family = () => 'x'`
 * proves nothing. Rewrite 1 of this suite had exactly that problem: 4 of 5 tests
 * passed against a constant stub. Every assertion below therefore names the
 * EXPECTED family explicitly, so a stub cannot satisfy it.
 *
 * Each defect from the independent review has a named case here, so this file
 * doubles as a regression record.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPlugin } from './harness.mjs';

const mod = await loadPlugin();
const {
  family,
  sameFamily,
  isIndependentReviewer,
  unverifiablePair,
  modelName,
  UNKNOWN_FAMILY
} = mod;

// ── Classification: exact expectations, so a constant stub fails ─────────────

test('classifies each served family by name, not by provider', () => {
  const expectations = [
    ['ag/gemini-3.8-flash', 'gemini'],
    ['zd/gemini-4-argon', 'gemini'],
    ['ag/claude-sonnet-5-5', 'claude'],
    ['zd/claude-sonnet-5-5', 'claude'],
    ['hive/deepseek-ai/deepseek-v4.1-flash-1017', 'deepseek'],
    ['ocp/deepseek-v4.1-flash', 'deepseek'],
    ['hive/zai-org/glm-5.3-flash', 'glm'],
    ['ocp/glm-5.3-flash', 'glm'],
    ['ag/gpt-oss-120b-medium', 'gpt'],
    ['zd/gpt-6.1-sol', 'gpt'],
    ['ocp/mimo-v2.6-flash', 'mimo'],
    ['ocp/nemotron-3.5-super-vl', 'nemotron'],
    ['ocp/muse-spark-1.3', 'muse']
  ];
  for (const [model, expected] of expectations) {
    assert.equal(family(model), expected, `${model} must classify as ${expected}`);
  }
});

test('the same model over different gateways is one family', () => {
  const groups = [
    ['ocp/glm-5.3-flash', 'hive/zai-org/glm-5.3-flash', 'oc/glm-5.3-flash-free'],
    ['ocp/deepseek-v4.1-flash', 'hive/deepseek-ai/deepseek-v4.1-flash-1017', 'oc/deepseek-v4.1-flash-free'],
    ['ag/gemini-3.8-flash', 'zd/gemini-3.8-flash', 'agp/gemini-3.8-flash']
  ];
  for (const group of groups) {
    const families = new Set(group.map(family));
    assert.equal(
      families.size, 1,
      `expected one family for ${group.join(', ')} but got ${[...families].join(', ')}`
    );
  }
});

test('different families stay different', () => {
  const pairs = [
    ['ag/gemini-3.8-flash', 'hive/zai-org/glm-5.3-flash'],
    ['hive/deepseek-ai/deepseek-v4.1-flash-1017', 'ag/gemini-3.8-flash'],
    ['ag/claude-sonnet-5-5', 'ag/gemini-4-argon'],
    ['ag/gpt-oss-120b-medium', 'ag/claude-sonnet-5-5']
  ];
  for (const [a, b] of pairs) {
    assert.notEqual(family(a), family(b), `${a} and ${b} must not share a family`);
  }
});

// ── Regression: the defects found in independent review ─────────────────────

test('D1: a family token after a colon or hyphen is still recognised', () => {
  // `\b` inside a character class is a literal backspace, so the earlier
  // pattern missed every gpt/o-series id preceded by `:` or `-`.
  assert.equal(family('openai/ft:gpt-4o'), 'gpt');
  assert.equal(family('azure/my-gpt-4o'), 'gpt');
  assert.equal(family('azure/prod-o1-mini'), 'gpt');
});

test('D2: the provider must not override the model name', () => {
  // The earlier `haystack = name + fullId` let the provider win.
  assert.equal(family('claude-gw/glm-5.3-flash'), 'glm');
  assert.equal(family('claude-gw/deepseek-v4.1'), 'deepseek');
  assert.equal(family('gemini-gw/glm-5.3-flash'), 'glm');
});

test('D3: the leftmost family token wins', () => {
  // Pattern order used to decide, so a deepseek distill was reported as qwen
  // and therefore "independent" of a plain deepseek.
  assert.equal(family('deepseek-ai/deepseek-r1-distill-qwen-32b'), 'deepseek');
  assert.equal(family('deepseek-ai/deepseek-r1'), 'deepseek');
  assert.equal(
    isIndependentReviewer('deepseek-ai/deepseek-r1', 'deepseek-ai/deepseek-r1-distill-qwen-32b'),
    false,
    'a distill must not look independent from its own family'
  );
});

test('D4: a family token inside a longer word is not a family', () => {
  assert.equal(family('provider/aglm-7b'), UNKNOWN_FAMILY);
  assert.equal(family('sonarqube-coder'), UNKNOWN_FAMILY);
});

test('D5: digit-suffixed names are classified', () => {
  const expectations = [
    ['gpt4o', 'gpt'],
    ['o1_mini', 'gpt'],
    ['gemini2.0-flash', 'gemini'],
    ['claude3.5-sonnet', 'claude'],
    ['qwen2.5-coder:14b', 'qwen'],
    ['llama3.1:8b', 'llama'],
    ['gemma2', 'gemma'],
    ['phi-3', 'phi']
  ];
  for (const [model, expected] of expectations) {
    assert.equal(family(model), expected, `${model} must classify as ${expected}`);
  }
});

test('D6: revision and tag suffixes do not change the family', () => {
  assert.equal(family('openai/o1/2024-12-17'), 'gpt');
  assert.equal(modelName('openai/o1/2024-12-17'), 'o1');
});

test('D7: a name that merely contains a family string is not that family', () => {
  assert.equal(family('o1x'), UNKNOWN_FAMILY);
  assert.equal(family('ogpt-x'), UNKNOWN_FAMILY);
});

// ── The unknown contract, previously untested ───────────────────────────────

test('two unknown families are NOT the same family', () => {
  assert.equal(sameFamily('made-up/a', 'other-b/b'), null,
    'unknown vs unknown must be null, not true (which would block unrelated work)');
});

test('an unknown is NOT independent from a known family', () => {
  // specimen: oc/union-alpha is now a known family (union); the fail-closed rule itself is unchanged.
  assert.equal(sameFamily('ag/gemini-3.8-flash', 'ag/mystery-model-x'), null);
  // specimen: oc/union-alpha is now a known family (union); the fail-closed rule itself is unchanged.
  assert.equal(isIndependentReviewer('ag/gemini-3.8-flash', 'ag/mystery-model-x'), false,
    'independence must fail closed when a family cannot be determined');
  // specimen: oc/union-alpha is now a known family (union); the fail-closed rule itself is unchanged.
  assert.equal(unverifiablePair('ag/gemini-3.8-flash', 'ag/mystery-model-x'), true);
});

test('sameFamily answers true/false for known families', () => {
  assert.equal(sameFamily('ocp/glm-5.3-flash', 'hive/zai-org/glm-5.3-flash'), true);
  assert.equal(sameFamily('ag/gemini-3.8-flash', 'hive/zai-org/glm-5.3-flash'), false);
  assert.equal(isIndependentReviewer('ag/gemini-3.8-flash', 'hive/zai-org/glm-5.3-flash'), true);
});

// ── The gate itself: the wiring defect found in review ──────────────────────

test('the exported selfReviewGuard uses the new classifier', () => {
  // Rewrite 1 re-exported `family` but left the plugin's guard bound to its own
  // local function, so this pair was ALLOWED through the shim. It must block.
  const decision = mod.selfReviewGuard(
    {
      name: 'subagent',
      arguments: { description: 'Review the diff', model: 'zd/gpt-6.1-sol' },
      agent: { options: { model: 'ag/gpt-oss-120b-medium' } }
    },
    'ag/gpt-oss-120b-medium'
  );
  assert.ok(decision, 'same-family review must be blocked through the exported guard');
  assert.match(String(decision), /same model family|independent|cannot determine/i);
});

test('the gate blocks an unverifiable reviewer instead of waving it through', () => {
  const decision = mod.selfReviewGuard(
    {
      name: 'subagent',
      // specimen: oc/union-alpha is now a known family (union); the fail-closed rule itself is unchanged.
      arguments: { description: 'Review the change', model: 'ag/mystery-model-x' },
      agent: { options: { model: 'ag/gemini-3.8-flash' } }
    },
    'ag/gemini-3.8-flash'
  );
  assert.ok(decision, 'an unknown reviewer family must not pass the gate');
});

test('the gate allows a genuinely cross-family reviewer', () => {
  const decision = mod.selfReviewGuard(
    {
      name: 'subagent',
      arguments: { description: 'Review the change', model: 'hive/zai-org/glm-5.3-flash' },
      agent: { options: { model: 'ag/gemini-3.8-flash' } }
    },
    'ag/gemini-3.8-flash'
  );
  assert.equal(decision, undefined, `cross-family reviewer must pass, got: ${decision}`);
});

test('the gate ignores ordinary work packets', () => {
  const decision = mod.selfReviewGuard(
    {
      name: 'subagent',
      arguments: {
        description: 'Implement the parser',
        prompt: 'Implement it. Acceptance: run npm test and validate the output.',
        model: 'ag/gemini-4-argon'
      },
      agent: { options: { model: 'ag/gemini-3.8-flash' } }
    },
    'ag/gemini-3.8-flash'
  );
  assert.equal(decision, undefined, 'a production packet must not be treated as review');
});

test('warn mode records instead of blocking', () => {
  const recorded = [];
  const decision = mod.selfReviewGuard(
    {
      name: 'subagent',
      arguments: { description: 'Review the diff', model: 'zd/gpt-6.1-sol' },
      agent: { options: { model: 'ag/gpt-oss-120b-medium' } }
    },
    'ag/gpt-oss-120b-medium',
    { enforce: 'warn', record: (entry) => recorded.push(entry) }
  );
  assert.equal(decision, undefined, 'warn mode must not throw');
  assert.equal(recorded.length, 1, 'warn mode must record the would-be block');
  assert.equal(recorded[0].code, 'SAME_FAMILY');
  assert.equal(recorded[0].enforced, false);
});

// ── Allowlist coverage (WP-1): every served route must classify ─────────────
//
// The roster gate refuses an unverifiable reviewer (see the fail-closed tests
// above). That rule is only useful if the named routes ARE verifiable: a model
// the harness is told to use, but that `family()` cannot name, is unreachable
// as a reviewer. `oc/union-alpha` used to sit here as the unknown specimen and
// made a real, allowlisted route unusable, so this block pins the whole list.

test('every allowlisted route classifies to its own family', () => {
  const expectations = [
    // deepseek
    ['hive/deepseek-ai/deepseek-v4.1-flash-1017', 'deepseek'],
    ['oc/deepseek-v4.1-flash-free', 'deepseek'],
    ['ocp/deepseek-v4.1-flash', 'deepseek'],
    // glm
    ['hive/zai-org/glm-5.3-flash', 'glm'],
    ['oc/glm-5.3-flash-free', 'glm'],
    ['ocp/glm-5.3-flash', 'glm'],
    // gemini (suffix variants are still the same family)
    ['ag/gemini-4-argon', 'gemini'],
    ['ag/gemini-4-argon-high', 'gemini'],
    ['ag/gemini-4-argon-medium', 'gemini'],
    ['ag/gemini-3.8-flash', 'gemini'],
    ['ag/gemini-3.8-flash-high', 'gemini'],
    ['ag/gemini-3.8-flash-medium', 'gemini'],
    ['ag/gemini-3.7-flash-high', 'gemini'],
    ['zd/gemini-4-argon', 'gemini'],
    ['zd/gemini-3.8-flash', 'gemini'],
    // claude
    ['ag/claude-sonnet-4-6', 'claude'],
    ['ag/claude-sonnet-5-5', 'claude'],
    ['ag/claude-sonnet-5-5-high', 'claude'],
    ['zd/claude-sonnet-5-5', 'claude'],
    ['ag/claude-opus-5-5', 'claude'],
    ['ag/claude-opus-5-5-high', 'claude'],
    ['ag/claude-opus-4-6-thinking', 'claude'],
    // mimo
    ['oc/mimo-v2.6-flash-free', 'mimo'],
    ['mmf/mimo-auto', 'mimo'],
    // muse
    ['oc/muse-spark-1.3-contributor-free', 'muse'],
    ['oc/muse-spark-1.2-contributor-free', 'muse'],
    // nemotron
    ['oc/nemotron-3.5-super-vl-free', 'nemotron'],
    ['oc/nemotron-3.5-lightning-free', 'nemotron'],
    // wildcards: names with no shared token with the families above
    ['oc/jev-1.13-free', 'jev'],
    ['oc/big-pickle', 'pickle'],
    ['oc/union-alpha', 'union']
  ];
  for (const [model, expected] of expectations) {
    assert.equal(family(model), expected, `${model} must classify as ${expected}`);
  }
});

test('the whole allowlist stays verifiable and collision-free', () => {
  // The list is duplicated here on purpose: this test must fail when a FUTURE
  // route is added to the roster without teaching `family()` about it, and a
  // test that reads the list from the implementation cannot catch that.
  const allowlist = [
    'hive/deepseek-ai/deepseek-v4.1-flash-1017',
    'ag/gemini-3.8-flash',
    'ag/gemini-3.8-flash-high',
    'ag/gemini-3.8-flash-medium',
    'ag/gemini-3.7-flash-high',
    'ag/gemini-4-argon',
    'ag/gemini-4-argon-high',
    'ag/gemini-4-argon-medium',
    'hive/zai-org/glm-5.3-flash',
    'ag/claude-sonnet-4-6',
    'ag/claude-sonnet-5-5',
    'ag/claude-sonnet-5-5-high',
    'zd/claude-sonnet-5-5',
    'ag/claude-opus-5-5',
    'ag/claude-opus-5-5-high',
    'ag/claude-opus-4-6-thinking',
    'oc/deepseek-v4.1-flash-free',
    'oc/glm-5.3-flash-free',
    'oc/mimo-v2.6-flash-free',
    'oc/muse-spark-1.3-contributor-free',
    'oc/muse-spark-1.2-contributor-free',
    'oc/nemotron-3.5-super-vl-free',
    'oc/nemotron-3.5-lightning-free',
    'oc/union-alpha',
    'oc/jev-1.13-free',
    'oc/big-pickle'
  ];
  assert.equal(allowlist.length, 26, 'the WP-1 allowlist has 26 entries');

  for (const model of allowlist) {
    const cls = family(model);
    assert.notEqual(cls, UNKNOWN_FAMILY, `${model} must not be unknown: an unknown route cannot pass the review gate`);
    // An allowlisted route must be COMPARABLE, not just named: sameFamily must
    // answer true/false rather than null, or the gate still cannot use it.
    assert.equal(sameFamily(model, model), true, `${model} must be comparable to itself`);
    assert.equal(sameFamily(model, 'hive/unknown-but-different'), null);
  }

  // Every family the allowlist touches must be one of the known ones: a new
  // family cannot appear silently, because the reviewer matrix is built on it.
  const seen = new Map();
  for (const model of allowlist) {
    const cls = family(model);
    seen.set(cls, (seen.get(cls) || 0) + 1);
  }
  assert.deepEqual(
    [...seen.keys()].sort(),
    ['claude', 'deepseek', 'gemini', 'glm', 'jev', 'mimo', 'muse', 'nemotron', 'pickle', 'union'],
    'the allowlist must cover exactly these families'
  );
  assert.equal(isIndependentReviewer('hive/deepseek-ai/deepseek-v4.1-flash-1017', 'hive/zai-org/glm-5.3-flash'), true);
  assert.equal(isIndependentReviewer('ag/gemini-4-argon-high', 'ag/claude-sonnet-4-6'), true,
    'the architect route must be independent of the claude product gate');
  assert.equal(isIndependentReviewer('oc/union-alpha', 'ag/gemini-3.8-flash'), true,
    'union must be a real family, not an unknown that fails closed');
});
