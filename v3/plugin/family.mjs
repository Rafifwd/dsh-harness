/**
 * G0 — model family classification (rewrite 2).
 *
 * ## What was wrong with rewrite 1
 *
 * An independent review found five real defects. Each is reproduced by a test
 * in `plugin-tests/g0-family.test.mjs`, so this history is checkable rather
 * than asserted:
 *
 * 1. `(?:^|[/\b])(gpt|o1|o3|o4)` — `\b` inside a character class is a literal
 *    backspace, not a word boundary. `azure/my-gpt-4o` classified as unknown.
 * 2. `haystack = name + ' ' + fullId` let the PROVIDER override the model:
 *    `claude-gw/glm-5.3-flash` became 'claude'.
 * 3. Pattern order decided the answer: `deepseek-r1-distill-qwen-32b` matched
 *    'qwen' because that pattern came first, splitting it from `deepseek-r1`
 *    and reporting the pair as independent.
 * 4. Missing boundaries: `aglm-7b` -> 'glm', `sonarqube-coder` -> 'sonar'.
 * 5. Trailing `\b` broke digit-suffixed names: `gpt4o`, `gemini2.0-flash`,
 *    `claude3.5-sonnet` all came back unknown.
 *
 * ## The two ideas that fix all five
 *
 * **Classify from the MODEL NAME, not the id.** The provider is a transport
 * detail. `hive/zai-org/glm-5.3-flash` is the glm model; `claude-gw/glm-...`
 * is not a Claude just because a gateway chose that name.
 *
 * **Bound the family token with `[a-z]`, not `\b`.** A family name may be
 * followed by a version (`qwen2.5`), a size (`phi-3`), or nothing — never by
 * another letter. "Not preceded by a letter, not followed by a letter" gets
 * every real case right in one pattern:
 *
 *     (?<![a-z])qwen(?![a-z])
 *     qwen2.5-coder  -> match    (2 is not a letter)
 *     sonarqube      -> no match (q is a letter)
 *     aglm-7b        -> no match (a is a letter)
 *
 * When several family tokens appear, the LEFTMOST wins, because model names
 * lead with their family: `deepseek-r1-distill-qwen-32b` is a DeepSeek
 * derivative, and calling it qwen would let it review DeepSeek work.
 */

/** Every family this file can name. Order is irrelevant: position decides. */
export const FAMILY_TOKENS = [
  ['claude', 'claude'],
  ['gemini', 'gemini'],
  ['gemma', 'gemma'],
  ['deepseek', 'deepseek'],
  ['glm', 'glm'],
  ['gpt', 'gpt'],
  ['mixtral', 'mistral'],
  ['mistral', 'mistral'],
  ['qwen', 'qwen'],
  ['llama', 'llama'],
  ['mimo', 'mimo'],
  ['muse', 'muse'],
  ['nemotron', 'nemotron'],
  ['kimi', 'kimi'],
  // `cbai/minimax-m3` became allowlisted on 2026-11-18 and had no family token,
  // so `family()` returned `unknown` — which the review gate treats as
  // unverifiable and refuses. MiniMax is its own model family, not a bucket.
  ['minimax', 'minimax'],
  ['pickle', 'pickle'],
  // `cx/codex-auto-review` became allowlisted on 2026-11-19. Its id carries no
  // other family token, so `family()` returned `unknown` and the fail-closed
  // review gate would refuse it as a reviewer. Codex is the OpenAI Codex
  // service: its models ARE GPT models under the hood, so classifying it as
  // `gpt` keeps the reviewer matrix honest (a codex route can never review a
  // gpt route, which is the correct outcome for same-upstream models).
  ['codex', 'gpt'],
  ['jev', 'jev'],
  // `oc/union-alpha` is a real allowlisted route with no other family token in
  // its name. Left unclassified it was the suite's unknown specimen, which also
  // meant the fail-closed review gate could never accept it as a reviewer.
  // Wildcard routes need their own family, not a shared bucket: two unrelated
  // wildcards in one bucket would be reported as same-family and refused.
  ['union', 'union'],
  ['sonar', 'sonar'],
  ['command', 'command'],
  ['grok', 'grok'],
  ['phi', 'phi'],
  ['o1', 'gpt'],
  ['o3', 'gpt'],
  ['o4', 'gpt']
];

/** The value returned when nothing matches. Never evidence of independence. */
export const UNKNOWN_FAMILY = 'unknown';

/** Bounded pattern for one token: not inside a longer word. */
function tokenPattern(token) {
  return new RegExp(`(?<![a-z])${token}(?![a-z])`);
}

/** Precompiled once, pairing each token with the family it maps to. */
export const FAMILY_PATTERNS = FAMILY_TOKENS.map(([token, family]) => ({
  token,
  family,
  pattern: tokenPattern(token)
}));

/**
 * The model part of an id, without provider, tag, or revision suffix.
 *
 *   hive/zai-org/glm-5.3-flash   -> glm-5.3-flash
 *   openai/o1/2024-12-17         -> o1
 *   provider/model:tag           -> model
 *   ag/gemini-3.8-flash-high     -> gemini-3.8-flash-high
 *
 * Revision segments are dropped because a date or version path segment says
 * nothing about the family; keeping it made `openai/o1/2024-12-17` classify
 * from the literal string "2024-12-17".
 */
export function modelName(model) {
  if (typeof model !== 'string') return '';
  const parts = model
    .trim()
    .toLowerCase()
    .split('/')
    .filter(Boolean)
    // A trailing date or bare version segment is metadata, not the model.
    .filter((part) => !/^\d{4}(-\d{2}){1,2}$/.test(part) && !/^v?\d+(\.\d+)+$/.test(part));
  if (!parts.length) return '';

  const last = parts[parts.length - 1];
  if (!last.includes(':')) return last;

  // `qwen2.5-coder:14b`  -> the tag is a quantisation, the family is before it.
  // `openai/ft:gpt-4o`   -> the prefix is a namespace, the family is after it.
  // Neither position is fixed, so pick the segment that carries a family token;
  // if none does, the LAST segment is the best guess.
  const segments = last.split(':').filter(Boolean);
  if (!segments.length) return '';
  const informative = segments.find((seg) =>
    FAMILY_PATTERNS.some(({ pattern }) => pattern.test(seg)));
  return informative || segments[segments.length - 1];
}

/**
 * Classify a model id into a family.
 *
 * @param {unknown} model
 * @returns {string} a family name, or UNKNOWN_FAMILY
 */
export function family(model) {
  const name = modelName(model);
  if (!name) return UNKNOWN_FAMILY;

  // Leftmost token wins; on a tie the longer token wins (mixtral over mistral
  // is the same family anyway, but the rule keeps the result deterministic).
  let best = null;
  for (const { token, family: familyName, pattern } of FAMILY_PATTERNS) {
    const at = name.search(pattern);
    if (at < 0) continue;
    if (!best || at < best.at || (at === best.at && token.length > best.token.length)) {
      best = { at, family: familyName, token };
    }
  }
  return best ? best.family : UNKNOWN_FAMILY;
}

/**
 * Are these two models the same family?
 *
 * Differs from `family(a) === family(b)` on purpose. Two unknowns are NOT the
 * same family (that would block unrelated delegation), and an unknown is NOT
 * different from a known one (that would wave a self-review through). The
 * honest answer when either side is unknown is `null`, and the caller must
 * decide explicitly instead of inheriting a guess.
 *
 * @returns {boolean|null}
 */
export function sameFamily(a, b) {
  const fa = family(a);
  const fb = family(b);
  if (fa === UNKNOWN_FAMILY || fb === UNKNOWN_FAMILY) return null;
  return fa === fb;
}

/**
 * Is a reviewer independent of the author?
 *
 * Fail-closed: returns `false` whenever independence cannot be established,
 * including when either family is unknown. A gate that answers "probably fine"
 * is not a gate.
 */
export function isIndependentReviewer(authorModel, reviewerModel) {
  return sameFamily(authorModel, reviewerModel) === false;
}

/**
 * Should this pair be reported as unverifiable rather than silently allowed?
 *
 * A boolean-only caller gets the fail-closed answer above, but it should be
 * able to tell the user WHY it stopped: "I could not identify this model" is
 * actionable, "same family" is misleading.
 */
export function unverifiablePair(authorModel, reviewerModel) {
  return sameFamily(authorModel, reviewerModel) === null;
}
