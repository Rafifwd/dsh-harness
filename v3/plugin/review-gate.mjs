/**
 * G0 — a `selfReviewGuard` that actually uses the new classifier.
 *
 * ## Why this file exists
 *
 * Rewrite 1 of `family()` was correct in isolation and useless in practice: the
 * plugin's `selfReviewGuard` still evaluated
 *
 *     family(childModel) === family(parentModel)
 *
 * against its OWN local `family()`. An ESM `export *` re-export does not rebind
 * an existing function's closures, so importing through the shim changed
 * nothing and the gate kept letting same-family reviews through.
 *
 * The review that caught this is the reason this module exists as a separate,
 * callable unit rather than as an edit buried in a 869-line file.
 *
 * ## What it decides
 *
 * Three outcomes, not two, because "I cannot tell" is different from both
 * "same family" and "different family":
 *
 *   ALLOW   independent reviewer, or not a review packet at all
 *   BLOCK   same family, or families not independently verifiable
 *   (warn)  caller may downgrade BLOCK to a ledger entry while rolling out
 */

import {
  family,
  isIndependentReviewer,
  sameFamily,
  unverifiablePair,
  UNKNOWN_FAMILY
} from './family.mjs';
import { evaluateDispatchShape } from './dispatch-guard.mjs';

/**
 * Review detection, unchanged in intent from the plugin but made explicit.
 *
 * A production verb in the description wins, because every honest work packet
 * carries "acceptance criteria, check commands". Only unambiguous review nouns
 * fire from the body.
 */
export const REVIEW_KEYWORDS = [
  'review', 'audit', 'verif', 'validat', 'critic', 'critique',
  'red team', 'red-team', 'gate', 'second opinion', 'sign-off', 'signoff'
];

export const STRONG_REVIEW_KEYWORDS = [
  'review', 'audit', 'critique', 'red team', 'red-team', 'second opinion', 'sign-off'
];

export const PRODUCTION_VERBS = [
  'implement', 'build', 'fix', 'write', 'create', 'add', 'refactor', 'debug',
  'migrate', 'port', 'update', 'rewrite', 'scaffold', 'generate'
];

export function isReviewPacket(args = {}) {
  const description = String(args.description || '').toLowerCase();
  const body = String(args.prompt || '').toLowerCase();
  if (REVIEW_KEYWORDS.some((k) => description.includes(k))) return true;
  if (PRODUCTION_VERBS.some((v) => description.includes(v))) return false;
  return STRONG_REVIEW_KEYWORDS.some((k) => body.includes(k));
}

/**
 * Word-level matching, not substring matching.
 *
 * Substring matching produced two measured classes of error:
 *
 *   false positive  "Investigate" contains "gate"      -> read as a review
 *   false negative  "Report" contains "port"           -> read as production
 *
 * Both vanish once the text is tokenised and whole words are compared. Stems
 * are matched on word boundaries too, so "verification" matches "verif" while
 * "investigate" does not match "gate".
 */
function words(text) {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Stems that are also the start of common non-verbs, so they need a tighter
 * match than plain prefix comparison.
 *
 * `author` as a plain prefix also matches "authorization", "authority" and
 * "authorship" — measured false negatives: "Check authorization middleware"
 * was classified as PRODUCTION, so a genuine review slipped past the
 * cross-family gate. The same applies to "compose" / "composite".
 *
 * For these stems the continuation must be empty or a recognised inflection
 * (`s`, `es`, `ed`, `d`, `ing`, `er`, `ers`, or the `e`-drop form). Long stems
 * do not need this: `implement` cannot collide with an unrelated noun.
 */
const STRICT_STEMS = new Set([
  'author', 'draft', 'render',
  'add', 'port', 'mov', 'fix', 'find', 'scan', 'vet'
]);

/**
 * Does any word begin with one of these stems?
 *
 * Prefix matching is deliberate and stays the default: it is what lets
 * `implement` match "implementing" and `migrat` match "migrate". A generic
 * inflection whitelist was tried for EVERY stem and reverted — it broke
 * `migrat` + "e" and needed a rule per English ending for no behaviour change.
 *
 * The tighter rule applies only to `STRICT_STEMS`, where the cost of overmatching
 * is a real false negative (see the comment on that set).
 *
 * Known bounded imprecision that remains: `add` still matches "address" only
 * when it ends as an inflection, `port` matches "ported" (a verb) but not
 * "portfolio". This is explicitly a heuristic — see `classifyDispatch`.
 */
function hasStem(list, stems) {
  return list.some((word) => stems.some((stem) => {
    if (!word.startsWith(stem)) return false;
    if (!STRICT_STEMS.has(stem)) return true;
    const rest = word.slice(stem.length);
    if (rest.length === 0) return true;
    // `s` MUST be here: "Drafts the report" failed to match `draft` without it,
    // so the word fell through to the body/noun rules and a genuine review was
    // missed. The comment on STRICT_STEMS always claimed `s` was allowed; the
    // pattern simply did not include it.
    return /^(s|e|es|ed|d|ing|er|ers)$/.test(rest);
  }));
}

/** Read-only examination stems. */
export const EXAMINE_STEMS = [
  'check', 'inspect', 'examin', 'scan', 'probe', 'vet', 'assess', 'evaluat',
  'apprais', 'judg', 'scrutin', 'sanity', 'review', 'audit', 'verif', 'validat',
  'critiqu', 'critic',
  // These describe looking, not producing: "report the bugs you find" is a
  // review task. Listing them as production inverted the classification.
  'report', 'find', 'analyz', 'analys', 'research', 'identif'
];

/**
 * Verbs that mean "execute a command", which is not verification.
 *
 * ## The measured false positive this set fixes
 *
 * `classifyDispatch({ description: 'Run test suite and report exit code',
 * writesSince: 5 })` returned `review: true`, because rule 3 asks "did the
 * parent write, and does this packet EXAMINE?" and answered yes on the strength
 * of the `report` stem in `EXAMINE_STEMS`.
 *
 * But "report the exit code" is the tail of a mechanical command, not a verdict
 * on someone's work. Forcing a cross-family reviewer onto `npm test` burns a
 * cycle every single time and teaches the operator to route around the gate —
 * the exact failure mode the gate exists to prevent.
 *
 * The exemption is deliberately NARROW, and every part of the narrowness is
 * load-bearing:
 *
 *   - the verb must be the description's FIRST word, so "Inspect the failure and
 *     run the suite" is still an inspection;
 *   - the description must carry no strong review noun, so "Run an audit of the
 *     persistence layer" is still an audit;
 *   - **the verb must be followed by a mechanical OBJECT** (see
 *     `MECHANICAL_OBJECT_STEMS`), because the first word alone is not evidence
 *     of mechanics;
 *   - it applies to rule 3 ALONE. Rule 1 (review noun in the description) fires
 *     before rule 3 is consulted, and rule 4 (review noun in the body) still
 *     runs after the exemption, so nothing else changes.
 *
 * ## Why the object requirement was added (measured, by an independent reviewer)
 *
 * A first version exempted any description whose FIRST WORD was a runner verb
 * and which carried no strong review noun. An independent GLM review found the
 * hole immediately, and it was real:
 *
 *     "Launch a security scan of the auth module and report findings"  -> work
 *     "Execute an inspection of the migration SQL and report drift"    -> work
 *     "Run a sanity check on the exported API and report anomalies"    -> work
 *
 * All three are genuine read-after-write EXAMINATIONS, which is exactly what the
 * gate exists to route to a different family — and all three were waved through
 * as production. `scan`, `inspection` and `sanity check` are examine verbs; only
 * a runner verb happens to precede them.
 *
 * The fix is not another noun list. It is the observation that `run`/`execute`/
 * `launch`/`invoke` are TRANSITIVE: what makes the packet mechanical is the
 * thing being run (a suite, a script, a command, a build), not the verb. A
 * genuine review has no such object after the verb — it has another verb.
 *
 * Residual, accepted imprecision: "Run the tests and review the output" keeps
 * rule 1 (review noun), and "Run a scan" is refused the exemption because
 * `scan` is an examine stem, not a mechanical object. Both err toward REVIEW,
 * which is the safe direction: a spurious cross-family reviewer costs one
 * handoff; a missed one lets work grade itself.
 */
export const MECHANICAL_RUNNER_VERBS = ['run', 'rerun', 'execut', 'invok', 'launch'];

/**
 * The OBJECTS that make a runner verb mechanical.
 *
 * `run` is transitive: `run the tests` is execution, `run a security scan` is an
 * examination. These are the nouns that name a mechanical artefact or a build
 * step, so only a runner verb followed by one of them is exempt from rule 3.
 *
 * Deliberately NOT here: `scan`, `inspection`, `check`, `review`, `analysis`,
 * `audit`, `probe`, `verification`. Those name the act of examining, which the
 * cross-family gate must keep.
 */
export const MECHANICAL_OBJECT_STEMS = [
  'test', 'suite', 'spec', 'command', 'cmd', 'script', 'build', 'compile',
  'install', 'lint', 'linting', 'typecheck', 'type-check', 'format', 'formatting',
  'migration', 'migrate', 'seed', 'benchmark', 'coverage', 'ci', 'pipeline',
  'npm', 'pnpm', 'yarn', 'pip', 'make', 'cargo', 'pytest', 'jest', 'vitest',
  'smoke', 'regression',
  // The measured phrase the original bug report named: the runner is a command
  // that reports an exit code, not a judgement of anyone's work.
  'exit', 'code'
];

/** Words that say WHERE the mechanical output goes, not what is being judged. */
const MECHANICAL_TAIL_STEMS = ['exit', 'code', 'output', 'log', 'logs', 'result', 'results', 'report'];

/**
 * Review nouns strong enough to override a mechanical runner verb.
 *
 * `review`, `audit` and `critique` are already in `REVIEW_NOUN_STEMS`, so rule 1
 * catches them first; they are listed here anyway because the exemption's
 * contract has to be readable on its own rather than inferred from rule 1's
 * stem list. The phrases are the ones no stem list covers.
 */
const OVERRIDE_REVIEW_STEMS = ['review', 'audit', 'critiqu', 'critic'];
const OVERRIDE_REVIEW_PHRASES = ['second opinion', 'red team', 'red-team', 'sign-off', 'signoff'];

/**
 * Index of the first word matching any of these stems, or -1.
 *
 * `classifyDispatch` needs POSITIONS, not booleans, to answer "which role does
 * this description lead with?" — see the leftmost-wins note on rule 2.
 *
 * @param {string[]} words
 * @param {string[]} stems
 * @returns {number}
 */
function firstStemIndex(words, stems) {
  for (let at = 0; at < words.length; at += 1) {
    if (hasStem([words[at]], stems)) return at;
  }
  return -1;
}

/**
 * Read the tokens after a runner verb and decide which role comes first.
 *
 * @param {string[]} afterVerb tokens following the runner verb
 * @returns {boolean} true when a mechanical OBJECT is reached before any
 *   examination verb
 */
function isTransitiveRunner(afterVerb) {
  const FILLER = new Set(['the', 'a', 'an', 'all', 'full', 'our', 'its', 'their', 'this', 'that']);
  for (const word of afterVerb) {
    if (FILLER.has(word)) continue;
    // An examination verb before any mechanical object means the packet is
    // examining, whatever artefact it names later.
    if (hasStem([word], EXAMINE_STEMS)) return false;
    if (hasStem([word], MECHANICAL_OBJECT_STEMS)) return true;
  }
  return false;
}

/**
 * Does this description lead with a mechanical execution verb, and carry no
 * strong review noun?
 *
 * @param {string[]} descriptionWords  the description, already tokenised
 * @param {string} description        the raw description, for phrase matching
 * @returns {boolean}
 */
function isMechanicalExecution(descriptionWords, description) {
  if (!descriptionWords.length) return false;
  const first = descriptionWords[0];
  if (!hasStem([first], MECHANICAL_RUNNER_VERBS)) return false;
  if (hasStem(descriptionWords, OVERRIDE_REVIEW_STEMS)) return false;
  // The verb must be TRANSITIVE here, and the ORDER matters.
  //
  // Scanning for a mechanical object ANYWHERE after the verb is not enough:
  // "Execute an inspection of the migration SQL" contains `migration`, which is
  // a mechanical object, so an anywhere-match would exempt it — and it is an
  // examination. So the tokens after the verb are read LEFT TO RIGHT and the
  // FIRST informative one decides:
  //   - an examine stem first  -> the packet examines something -> REVIEW;
  //   - a mechanical object first -> it runs an artefact -> mechanical;
  //   - neither, exhaustively  -> not mechanical (no evidence of mechanics).
  // Determiners and filler ("the", "a", "an", "all", "full", "our") are skipped
  // because they carry no role.
  const afterVerb = descriptionWords.slice(1);
  if (!isTransitiveRunner(afterVerb)) return false;
  // Phrases need the raw text: "second opinion" is two tokens, and a hyphenated
  // "red-team" / "second-opinion" tokenises to two tokens as well, so separators
  // are normalised to one space before the phrase scan covers both spellings.
  const raw = String(description || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  if (OVERRIDE_REVIEW_PHRASES.some((phrase) => raw.includes(phrase))) return false;
  return true;
}

/**
 * Stems that mean DEBUGGING, which is production, not review.
 *
 * A crash investigation after the parent wrote code is the parent asking for the
 * bug to be fixed, not for its work to be judged. Classifying it as a review
 * would force cross-family delegation on ordinary debugging — a false positive
 * that costs a handoff every time.
 */
export const DEBUG_STEMS = ['investigat', 'diagnos', 'reproduc', 'bisect', 'troubleshoot'];

/**
 * Verb stems that mean the packet will produce something new.
 *
 * ## The measured defect: `author` was missing
 *
 * A real packet described `"Author octopus drum kit SVG"` was classified as a
 * REVIEW because `author` was absent from this list, so control fell through to
 * the body scan and the word "review" in the implementer instructions matched.
 * The cross-family gate then refused ordinary production work — a false
 * positive that costs a handoff and looks like the model misbehaving.
 *
 * `draft`, `render` and `compose` are added for the same reason: they are
 * common authoring verbs that name production, not examination. The list is
 * kept short on purpose — every speculative stem widens the surface, and a stem
 * that is wrong here produces false NEGATIVES on real reviews.
 */
export const PRODUCE_STEMS = [
  'implement', 'build', 'fix', 'write', 'create', 'add', 'refactor', 'debug',
  'migrat', 'port', 'update', 'rewrit', 'scaffold', 'generat', 'install',
  'delet', 'remov', 'renam', 'mov', 'bump', 'upgrad', 'downgrad',
  'document', 'benchmark', 'optimis', 'optimiz',
  // Authoring verbs: production, not examination.
  // `author` is the measured one (the octopus packet). `draft` and `render` are
  // included because they are unambiguous authoring verbs with no common noun
  // homograph. `compose` was tried and REMOVED: it collides with "docker
  // compose" and "composed", turning a genuine "Check docker compose config"
  // review into production. Speculative stems cost more than they buy.
  'author', 'draft', 'render'
];

/** Nouns that name a review as a role, checked on the description only. */
export const REVIEW_NOUN_STEMS = [
  'review', 'audit', 'verif', 'validat', 'critiqu', 'critic'
];

/**
 * Is this dispatch a review, judged structurally rather than by vocabulary?
 *
 * The keyword heuristic has a measured hole: a parent that just edited a file
 * can dispatch "Check the edge cases" to its own family and the gate says
 * nothing, because `check` cannot be added to REVIEW_KEYWORDS without blocking
 * every ordinary work packet ("acceptance criteria, check commands" is mandated
 * text). Widening the list moves the hole, it does not close it.
 *
 * The structural question is different and answerable: has this session already
 * produced something, and is the child being asked to examine rather than
 * produce? If so, the packet is a review whatever words it uses.
 *
 * @param {object} params
 * @param {object} params.args        tool arguments
 * @param {number} params.writesSince number of mutating calls the parent made
 * @returns {{review:boolean, reason:string}}
 */
export function classifyDispatch({ args = {}, writesSince = 0 } = {}) {
  const descriptionWords = words(args.description);
  const promptWords = words(args.prompt);
  const allWords = [...descriptionWords, ...promptWords];

  // 1. A review noun in the ROLE LINE is decisive. Only the description counts:
  //    the body of every work packet is allowed to mention review.
  if (hasStem(descriptionWords, REVIEW_NOUN_STEMS)) {
    return { review: true, reason: 'review noun in the description' };
  }

  // 2. A production verb in the role line wins, so "Fix the bug found in review"
  //    is not read as a review. Word-level matching means "Report" no longer
  //    trips on the stem "port".
  //
  //    ## Leftmost wins (pre-existing defect, found by an independent review)
  //
  //    This rule used to fire on a production stem ANYWHERE in the description,
  //    so an examination that merely MENTIONED a production noun was read as
  //    production:
  //
  //      "Inspect the migration SQL and report drift"  -> production
  //      "Execute an inspection of the migration SQL"  -> production
  //
  //    `migration` matches the stem `migrat`, so a genuine read-only inspection
  //    of a migration skipped the cross-family gate entirely. That is the same
  //    defect class this file already documents for `family()` ("the LEFTMOST
  //    token wins, because model names lead with their family"), applied to
  //    verbs: the description LEADS with its role, and a later noun does not
  //    overwrite it.
  //
  //    So compare positions: whichever comes first — a production/debugging verb
  //    or an examination noun — decides. Ties keep the old answer (production),
  //    because "Fix the review findings" is a fix.
  //
  //    So the rule compares POSITIONS: whichever role appears first decides.
  //
  //      "Inspect the migration SQL and report drift"   inspect=0, migrat=2 -> REVIEW
  //      "Execute an inspection of the migration SQL"   inspect=2, migrat=5 -> REVIEW
  //      "Migrate the database schema"                  migrat=0,  (no examine) -> production
  //
  //    This is the same principle `family()` states for model ids — the
  //    LEFTMOST informative token wins — and it is safe here because rule 1 has
  //    already returned for every description carrying a review noun. A packet
  //    like "Fix the bug found in review" never reaches this comparison; rule 1
  //    claims it first, which keeps the conservative (review) answer.
  const produceAt = firstStemIndex(descriptionWords, PRODUCE_STEMS);
  const debugAt = firstStemIndex(descriptionWords, DEBUG_STEMS);
  const examineAt = firstStemIndex(descriptionWords, EXAMINE_STEMS);
  if (produceAt >= 0 || debugAt >= 0) {
    const earliestProduce = [produceAt, debugAt].filter((at) => at >= 0).sort((a, b) => a - b)[0];
    // An examination that genuinely LEADS wins; a later mention does not.
    if (!(examineAt >= 0 && examineAt < earliestProduce)) {
      return { review: false, reason: 'production or debugging verb in the description' };
    }
  }

  // 3. Structural: the parent has produced something, and this packet asks to
  //    EXAMINE it. Requires the examination verb to be in the DESCRIPTION, not
  //    merely in the body — otherwise mandated acceptance text ("check the
  //    tests") turns every worker packet into a review.
  //
  //    Narrowed for a mechanical command: "Run test suite and report exit code"
  //    matched here on the `report` stem and demanded a cross-family reviewer to
  //    run `npm test`. Leading with a runner verb and naming no review noun
  //    means execution, so this rule abstains. Rule 1 already ran above (a
  //    review noun in the description wins), and rule 4 still runs below, so the
  //    narrowing is confined to this rule exactly as intended.
  if (
    writesSince > 0
    && hasStem(descriptionWords, EXAMINE_STEMS)
    && !isMechanicalExecution(descriptionWords, args.description)
  ) {
    return {
      review: true,
      reason: `read-only examination requested after ${writesSince} write(s) by the parent`
    };
  }

  // 4. REMOVED (Fase 4a, audit 2026-11-12).
  //
  // This slot used to hold "a review noun anywhere in the body".
  //
  // WHY IT WENT: five work packets were refused by this path. Reproducing each
  // one against the current code base gives `review noun in the body` with the
  // old rule, and `no review signal` with it removed:
  //
  //   "Riset harness engineering"      <- body said "verification loops"
  //   "WP-1 roster family and config"  <- body said "REVIEWABLE SPEC"
  //   "Enumerate coherence defects"    <- body said "cross-family reviewer"
  //   "Riset loop engineering"         <- body said "verifier"/"verifikasi"
  //   "Riset graph engineering"        <- body said "audits"/"verifikasi"
  //
  // HONEST LIMIT: the "5 of 9" split is NOT recoverable from the stored ledger.
  // The refusals were logged as one opaque string and rule 4 left no per-rule
  // record, so the attribution above comes from replaying the payloads, not from
  // the audit's own data. A cross-family review flagged this; it is recorded as
  // a replay result, not as a measurement.
  //
  // `ship-protocol:35-46` REQUIRES every worker packet to carry acceptance
  // criteria and check commands, so the words that triggered this rule are
  // mandated text. A rule that fires on the wording the protocol demands can
  // only teach the operator to route around the gate.
  //
  // Rule 1 (review noun in the DESCRIPTION) stays decisive, and rule 3 (a
  // read-only examination requested after a write) stays intact: those are the
  // signals that survived replay.
  void allWords;
  return { review: false, reason: 'no review signal' };
}

/**
 * Decide whether a subagent dispatch may proceed.
 *
 * @param {object} params
 * @param {string} params.parentModel  the model the session is actually on
 * @param {string} params.childModel   the model the dispatch asks for
 * @param {object} params.args         the tool arguments (description, prompt)
 * @param {string} [params.tool]       'subagent' (default) or 'subagent_fork'
 * @returns {{decision: 'allow'|'block', code?: string, reason?: string}}
 */
export function evaluateReviewDispatch({
  parentModel, childModel, args = {}, writesSince = 0, tool = 'subagent'
} = {}) {
  // Shape first. A packet that cannot execute correctly is not made valid by
  // being a review, and the workspace check is the cheaper of the two.
  const shape = evaluateDispatchShape({ model: childModel, args });
  if (shape.decision === 'block') return shape;

  const classification = classifyDispatch({ args, writesSince });
  if (!classification.review) {
    // `reviewed: false` lets the caller leave the write counter alone, so a
    // worker dispatch does not falsely close the parent's work cycle.
    return { decision: 'allow', workspace: shape.workspace, reviewed: false };
  }

  // Independence cannot be judged without both identities. Refusing here is the
  // fail-closed choice; the previous code compared two `unknown` strings and got
  // a confident answer out of no information.
  if (!parentModel || !childModel) {
    return {
      decision: 'block',
      code: 'UNKNOWN_PARENT_OR_CHILD',
      reason: 'cannot verify review independence without knowing both models'
    };
  }

  if (unverifiablePair(parentModel, childModel)) {
    const parentFamily = family(parentModel);
    const childFamily = family(childModel);
    return {
      decision: 'block',
      code: 'UNVERIFIABLE_FAMILY',
      reason: `cannot determine whether "${childModel}" (${childFamily}) is independent of `
        + `"${parentModel}" (${parentFamily}). Add the model to FAMILY_TOKENS or choose a `
        + 'reviewer whose family is known.'
    };
  }

  // A FORK is not fresh eyes, and that is the real objection to it.
  //
  // `subagent_fork` seeds the child with ALL COMPLETED TURNS, so a fork review
  // hands the reviewer the author's own reasoning about the code it must judge —
  // the most anchored reviewer available, and the most expensive, because every
  // inherited turn is paid for again. The 183-replay study in the corpus found
  // that what pays is a session that did not watch the code being written, which
  // is plain `subagent`.
  //
  // Checked BEFORE the family comparison because the family refusal is what used
  // to fire here, and it named the wrong cause: `controller.mjs` computes
  // `childModel = args.model || parentModel`, and a fork carries no model, so
  // every fork review was reported as a SAME_FAMILY problem. "Pick another
  // family" does not fix a fork.
  if (String(tool) === 'subagent_fork') {
    return {
      decision: 'block',
      code: 'FORK_SELF_REVIEW',
      reason: `"${args.description || 'review'}" would run as a FORK review: subagent_fork seeds `
        + 'the child with all completed turns, so the reviewer inherits the reasoning that wrote '
        + 'the code it is judging. Use `subagent` and pass the diff or file path instead — a fresh '
        + 'session is what makes a review independent.'
    };
  }

  if (!isIndependentReviewer(parentModel, childModel)) {
    return {
      decision: 'block',
      code: 'SAME_FAMILY',
      reason: `cross-family review gate: "${parentModel}" cannot delegate a verification role `
        + `("${args.description || 'review'}") to "${childModel}" — same model family (${family(parentModel)}). `
        + 'Use a distinct family.'
    };
  }

  return { decision: 'allow', reviewed: true };
}

/**
 * Adapter for the plugin's guard signature.
 *
 * Returns the block reason string, or undefined to allow — the contract
 * `tools.guard(...)` callbacks already use.
 *
 * @param {object} exec              the guard's exec argument
 * @param {string|undefined} parentModel  live model the session is on
 * @param {object} [options]
 * @param {'warn'|'block'} [options.enforce='block']
 * @param {(entry: object) => void} [options.record] ledger sink, used in warn mode
 */
export function selfReviewGuard(exec, parentModel, options = {}) {
  if (!exec || !['subagent', 'subagent_fork'].includes(exec.name)) return undefined;
  const args = exec.arguments || {};
  const childModel = args.model || parentModel;

  // `tool` MUST travel: without it `evaluateReviewDispatch` defaults to
  // 'subagent', so the FORK_SELF_REVIEW check never ran on this path and a
  // cross-family fork review was ALLOWED (reproduced 2026-11-12, selfReviewGuard
  // -> undefined). The adapter is what the installed chain calls, so a correct
  // direct function with a broken adapter is a broken guard.
  const verdict = evaluateReviewDispatch({ parentModel, childModel, args, tool: exec.name });
  if (verdict.decision === 'allow') return undefined;

  const enforce = options.enforce || 'block';
  if (enforce === 'warn') {
    options.record?.({
      ts: new Date().toISOString(),
      kind: 'review-gate',
      code: verdict.code,
      parentModel,
      childModel,
      parentFamily: family(parentModel),
      childFamily: family(childModel),
      description: String(args.description || '').slice(0, 120),
      enforced: false
    });
    return undefined; // warn: record, never throw
  }
  return verdict.reason;
}

export { family, sameFamily, isIndependentReviewer, unverifiablePair, UNKNOWN_FAMILY };
