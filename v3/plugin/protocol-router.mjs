/**
 * WP-3 — the protocol router.
 *
 * ## What this module is for
 *
 * A model asked to "buatkan sistem booking tenis" starts writing components
 * before anyone agreed on the theme, the copy or the data. A model asked a
 * status question gets the same ceremony. Both are costs: the first is rework,
 * the second is tokens. This module reads the human's own wording, decides what
 * KIND of work it is, and appends one short protocol for that kind.
 *
 * ## The three seams, and why each shape was copied rather than invented
 *
 * 1. `agent/pre-step` (waterfall). The directive is appended AFTER `await next()`
 *    and ONLY when `downstream.kind === 'enter'`. This is exactly what
 *    `@deepseek-ai/dsh-hooks-claude-code/lib/index.js:230-247` does at runtime,
 *    so the pattern is proven against a live host, not inferred from types.
 *    Verified signatures: `runtime-types.d.ts:304-310` and `:92-99`.
 *
 * 2. Cache safety (S1). The directive is the LAST message. Never prepended,
 *    never merged into the system prompt, never inserted mid-conversation. The
 *    prefix of the request is therefore byte-identical to what it would be
 *    without this plugin, so a provider prompt cache still hits on it. A test
 *    asserts `deepStrictEqual` between the returned prefix and `downstream`.
 *
 * 3. `agent/turn-stopping` (serial). Returns void. The ONLY way to object is
 *    `agent.steer(...)` (`runtime-types.d.ts:365-378`), and there is no return
 *    value that can refuse a stop. An unbounded steer is therefore an infinite
 *    loop by construction, so `MAX_STEERS_PER_TURN` is a hard cap and the test
 *    that matters is "five stop events, exactly two steers".
 *
 * ## Why the readiness gate is a METHOD, not a `tools.guard` registration
 *
 * `tools.guard` belongs to the controller (`controller.mjs`) and only that
 * module may register there; two owners of one seam is how a guard goes live
 * twice and how a chain order becomes unreproducible. So the policy is a pure
 * function plus `router.checkWrite({ agent, exec })`, which the controller can
 * call when it is given the chance. Nothing here registers a guard.
 *
 * ## Why `@deepseek-ai/dsh-llm` is imported LAZILY
 *
 * Verified: `import('@deepseek-ai/dsh-llm')` from the plugin directory fails with
 * `ERR_MODULE_NOT_FOUND` — the plugin lives outside the harness's
 * `node_modules` tree. A static import would therefore take the WHOLE plugin
 * down at load time, not just this module. So `createUserMessage` is optional
 * (injectable through `options.createUserMessage`), resolved once behind a
 * try/catch, and falls back to a plain object that satisfies the structural
 * `UserMessage` contract: `{ id, role: 'user', content: [{type:'text',text}],
 * source }`. `source.kind` is a MERGE-EXTENSIBLE sum type
 * (`dsh-llm/lib/types/message.d.ts:95-108`), so a producer may declare its own
 * kind and unknown kinds simply fall through.
 *
 * ## What is deliberately deterministic
 *
 * The classifier is word-list based: no model call, no network, <1 ms. A
 * probabilistic router inside a guard would make the suite unreproducible and
 * would cost more than the tokens it saves.
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { classifyDispatch } from './review-gate.mjs';


/** How many times one turn may be steered. See the file header for why it is a cap. */
export const MAX_STEERS_PER_TURN = 2;

/** The `source.kind` every message produced here carries. */
export const PROTOCOL_SOURCE = { kind: 'protocol-router' };

/** The six intents, in the order the design table lists them. */
export const INTENTS = [
  'TRIVIAL_QA',
  'BUGFIX',
  'UI_OR_REDESIGN',
  'FULLSTACK_BUILD',
  'BACKEND_FEATURE',
  'AUDIT_DEPLOY'
];

/**
 * The Stage-0 refusal. Pinned VERBATIM by the test, because it is a contract
 * with the model: it names the two ways out (ask once, or write the spec) and
 * both inputs the interview must cover.
 */
export const READINESS_REFUSAL = 'Pre-Execution Readiness Gate: Before writing application code in src/ or app/, '
  + 'complete Stage 0: either call ask_user_question (1 round: UI theme/density, references/brand assets, '
  + '2D Gemini SVG vs 3D, copy facts) OR write docs/spec/ACTIVE-SPEC.md if the user already specified all constraints.';

/** Directories whose writes are ALWAYS allowed, so the agent can never deadlock. */
const ALWAYS_WRITABLE = ['docs', 'design-system', 'tests', 'test', '.git'];

/** Application roots the gate protects. */
const APPLICATION_ROOTS = ['src', 'app'];

/** The explicit opt-out, honoured verbatim from the human's text. */
const SKIP_GRILL_RE = /langsung eksekusi tanpa tanya|skip grill/i;

/** Tools that write a file. `bash` is not included: it has no trustworthy path argument. */
const WRITE_TOOLS = new Set(['write', 'edit']);

// ────────────────────────────────────────────────────────── intent vocabulary

/** Bug words. A question word does not lose to these; these win on their own. */
const BUGFIX_TOKENS = [
  'bug', 'error', 'errornya', 'gagal', 'crash', 'stacktrace', 'stack trace', 'traceback',
  'exception', 'fail', 'fails', 'failing', 'rusak', 'kenapa', 'mengapa', 'tidak jalan',
  'not working', 'does not work', "doesn't work", 'fix', 'perbaiki', 'broken', 'regression',
  'ts2304', 'ts2', 'segfault', 'panic', 'flaky'
];

/**
 * A build request needs BOTH a verb and an object.
 *
 * Bare `build` is deliberately NOT a token: "gimana status build terakhir?" is a
 * status question that happens to contain the noun. Requiring an article or a
 * build object after the verb is what keeps a status poll free of charge.
 */
const BUILD_VERBS = [
  'buatkan', 'buatlah', 'bikin', 'bikinin', 'bangun', 'membuat', 'membangun',
  'create', 'implement', 'develop', 'scaffold', 'generate', 'tolong buat'
];

const BUILD_OBJECTS = [
  'sistem', 'system', 'website', 'web', 'app', 'aplikasi', 'application',
  'prd', 'platform', 'dashboard', 'portal', 'landing page', 'fullstack',
  'full stack', 'end to end', 'dari nol', 'from scratch', 'whole'
];

const UI_TOKENS = [
  'ui', 'ux', 'tampilan', 'tampilannya', 'desain', 'design', 'redesign',
  'landing', 'hero', 'css', 'svg', 'layout', 'warna', 'warnanya', 'font',
  'typography', 'tipografi', 'animasi', 'animation', 'motion', 'responsive',
  'mobile', 'navbar', 'sidebar', 'dashboard', 'component', 'komponen', 'figma',
  'wireframe', 'mockup', 'style', 'styling', 'theme', 'tema', 'grid', 'spacing'
];

/**
 * `table`/`tabel` are DELIBERATELY absent (X5/WP-A, measured `T1`).
 *
 * "buatkan tabel perbandingannya" is a Markdown table, and putting the bare word
 * in this list made every comparison table pay for the whole backend protocol
 * (`ca312355` seq=1826, `3d41514e` seq=866). The word now only counts as a
 * backend signal through `hasDbTableSignal()`, which demands schema context
 * (`database`, `schema`, `foreign key`, `create table`, ...) inside a 40-char
 * window. `schema` and `index` stay here, so real DDL still lands.
 */
const BACKEND_TOKENS = [
  'api', 'endpoint', 'database', 'db', 'sql', 'migrasi', 'migration', 'cron',
  'auth', 'autentikasi', 'authorization', 'schema', 'query',
  'postgres', 'postgresql', 'mysql', 'sqlite', 'supabase', 'prisma', 'redis',
  'queue', 'webhook', 'worker', 'cache', 'index', 'backend'
];

/** Every occurrence of the ambiguous word, as a standalone token. */
const DB_TABLE_RE = /(?:^|[^a-z0-9_])(?:tabel|table)(?:$|[^a-z0-9_])/g;

/**
 * Schema/data words that turn `tabel`/`table` into real DDL work.
 *
 * `create table` / `alter table` / `drop table` are listed because the signal
 * there sits BEFORE the ambiguous word ("create table users") and the window is
 * symmetric for exactly that case.
 */
const DB_CONTEXT_WORDS = [
  'database', 'db', 'sql', 'schema', 'skema', 'migrasi', 'migration', 'kolom',
  'column', 'relasi', 'relation', 'foreign key', 'primary key',
  'supabase', 'postgres', 'postgresql', 'sqlite', 'mysql', 'prisma',
  'create table', 'alter table', 'drop table', 'orm', 'ddl', 'model data'
];

/** How far either side of the ambiguous word the context may sit (characters). */
const DB_TABLE_CONTEXT_WINDOW = 40;

/**
 * Presentation words that mark `tabel`/`table` as a DOCUMENT, not a schema.
 *
 * The window is forward-only here: the qualifier follows the noun in every
 * observed phrasing ("tabel perbandingannya", "table ringkasan", "tabel hasil").
 */
const DB_TABLE_PRESENTATION_WORDS = [
  'perbandingan', 'perbandingannya', 'banding', 'ringkasan', 'markdown',
  'hasil', 'skor', 'score', 'benchmark', 'rekap', 'rekapnya', 'matriks',
  'matrix', 'summary', 'comparison', 'evaluasi'
];

/** How far AFTER the ambiguous word a presentation qualifier may sit (characters). */
const DB_TABLE_PRESENTATION_WINDOW = 40;

/**
 * A DDL/DML verb immediately before the noun makes it schema work even with no
 * other context: "buatkan tabel booking", "add a table for bookings".
 *
 * This is the branch that keeps the fix from becoming a false NEGATIVE. The
 * plan text offers a bare "no presentation word means backend" rule; taken
 * literally that keeps "tolong rapikan tabel itu" as a backend task, so the
 * verb is required instead. Deviation is recorded in
 * `docs/spec/ACTIVE-SPEC.md` and in the Gate-2 handoff.
 */
const DB_TABLE_DDL_RE = /(?:^|[^a-z0-9_])(?:buat|buatkan|buatlah|bikin|bikinin|tambah|tambahkan|tambahin|create|add|alter|drop|migrate|insert|update|delete)\s+(?:[a-z]+\s+){0,2}(?:tabel|table)(?:$|[^a-z0-9_])/;

/**
 * Words between a DDL verb and the noun that make it a DOCUMENT, not a table.
 *
 * Found by the cross-family reviewer: `DB_TABLE_DDL_RE` allows up to two words
 * between verb and noun, so "create a markdown table" matched and was classified
 * as a database task — the exact false positive this whole change removes,
 * reintroduced through the branch meant to prevent false NEGATIVES. A
 * presentation qualifier in the gap kills the match.
 */
const DB_TABLE_DDL_GAP_VETO = [
  'markdown', 'perbandingan', 'ringkasan', 'summary', 'comparison', 'skor',
  'score', 'benchmark', 'rekap', 'matriks', 'matrix', 'hasil', 'evaluasi'
];

const AUDIT_TOKENS = [
  'security', 'keamanan', 'audit', 'kerentanan', 'vulnerability', 'vulnerable',
  'pentest', 'pen-test', 'cve', 'hardening', 'deploy', 'deployment', 'docker',
  'production', 'prod', 'rilis', 'release', 'siap rilis', 'ship to prod',
  'threat model', 'secrets', 'owasp'
];

/** A question/status opener. Used only to DEMOTE an otherwise business-y match. */
const QUESTION_RE = /^(apa|apakah|gimana|bagaimana|kenapa|mengapa|berapa|siapa|mana|kapan|bisakah|bolehkah|can|could|is|are|was|were|does|do|did|what|what's|which|where|when|how|why|who|any)\b/;

/** Request verbs: their presence means the human is asking for WORK, not status. */
const REQUEST_VERBS = [
  'buatkan', 'buatlah', 'bikin', 'bangun', 'buat', 'tambahkan', 'tambah',
  'perbaiki', 'fix', 'redesign', 'desain ulang', 'deploy', 'audit', 'tulis',
  'write', 'add', 'implement', 'create', 'develop', 'run', 'jalankan',
  // `build` is deliberately ABSENT: it is the one verb that is also a common
  // noun ("status build terakhir"), so it is detected by BUILD_USAGE_RE, which
  // requires an article or a build object after it.
  'refactor', 'ubah', 'ganti', 'upgrade', 'migrate', 'migrasi', 'install'
];

/** Pure acknowledgement: never worth a protocol line. */
const ACK_RE = /^(ok|oke|okay|sip|siap|makasih|terima kasih|thanks|thank you|thx|nice|mantap|good|great|noted|👍|✅)[\s!.…]*$/i;

/**
 * Words that make `build` a VERB rather than the noun in "status build".
 * `build the system`, `build a site`, `build me` — but not `build terakhir`.
 */
const BUILD_USAGE_RE = /\bbuild\s+(?:a|an|the|me|it|this|that|our|my|us|out)\b|\bbuild\b[^.?]{0,40}\b(?:app|application|website|site|system|sistem|aplikasi|platform|prd|fullstack)\b/;

function asText(value) {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(asText).join(' ');
  if (typeof value === 'object') {
    if (typeof value.text === 'string') return value.text;
    if (Array.isArray(value.content)) return asText(value.content);
  }
  return '';
}

function normalize(value) {
  return asText(value).toLowerCase().replace(/\s+/g, ' ').trim();
}

function containsAny(text, tokens) {
  return tokens.some((token) => new RegExp(`(?:^|[^a-z0-9_])${escapeRe(token)}(?:$|[^a-z0-9_])`).test(text));
}

function escapeRe(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Is this whole line a `=== TITLE ===` marker?
 *
 * ## Why a hand-written scan replaced a regular expression
 *
 * The original was `={3,}[^\n]*={3,}`. On a line of 1600 `=` characters with no
 * trailing newline that regex is CUBIC: every starting offset re-scans every
 * length while `[^\n]*` and the second `={3,}` trade characters. Measured on
 * this machine before the rewrite: 100 chars = 12 ms, 400 = 100 ms,
 * 800 = 803 ms, 1600 = 6.4 s — a single pasted line of `=` would have stalled
 * every turn. A single left-to-right scan is O(n) by construction.
 *
 * @param {string} line one line, without its newline
 * @returns {boolean} true when the line is a lone `=== ... ===` marker
 */
function isQuoteMarkerLine(line) {
  const text = line.trim();
  if (text.length < 6) return false;          // `===` + `===` is the shortest
  if (!text.startsWith('===')) return false;
  if (!text.endsWith('===')) return false;
  // The opening run must be at least three `=`, and it must not consume the
  // whole line (that is a separator, not a title marker).
  let end = 0;
  while (end < text.length && text[end] === '=') end += 1;
  return end >= 3 && end < text.length;
}

/**
 * Split `text` into runs of lines, tagging each line as a marker or not.
 *
 * @param {string} text the raw message
 * @returns {Array<{line: string, marker: boolean}>} one entry per line
 */
function scanLines(text) {
  return text.split('\n').map((line) => ({ line, marker: isQuoteMarkerLine(line) }));
}

/**
 * Remove `=== TITLE ===` ... `=== END ===` report blocks, marker-line to
 * marker-line, and any unpaired marker line on its own.
 *
 * Linear in the number of lines. The previous regex version was cubic on a line
 * of `=` characters; see `isQuoteMarkerLine` for the measurements.
 *
 * @param {string} text the raw message
 * @returns {string} the text with marker blocks and stray markers blanked
 */
export function stripQuoteBlocks(text) {
  const lines = scanLines(text);
  const markerIndexes = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].marker) markerIndexes.push(i);
  }
  if (!markerIndexes.length) return text;

  // Pair markers from the top: an opener consumes the NEXT marker as its closer,
  // which is what the original regex did with a non-greedy body.
  const blank = new Array(lines.length).fill(false);
  for (let m = 0; m < markerIndexes.length; m += 1) {
    if (blank[markerIndexes[m]]) continue;                 // already consumed as a closer
    const opener = markerIndexes[m];
    const closer = markerIndexes[m + 1];
    if (closer === undefined) { blank[opener] = true; continue; }   // unpaired: blank the marker only
    for (let i = opener; i <= closer; i += 1) blank[i] = true;
    m += 1;
  }

  return lines.map(({ line }, i) => (blank[i] ? '' : line)).join('\n');
}

/** A fenced code block. */
const FENCE_BLOCK_RE = /```[\s\S]*?```/g;

/** Text at or below this length is classified whole; no framing is needed. */
const INTENT_FRAME_SPAN = 320;

/** Characters kept from each edge of a long paste; framing starts above `2 * EDGE`. */
const INTENT_FRAME_EDGE = 200;

/**
 * Strip the parts of a message that carry DATA rather than intent.
 *
 * Both patterns are non-greedy between fixed literal delimiters, so the worst
 * case is linear in the number of delimiters rather than backtracking.
 *
 * @param {unknown} text the raw message text
 * @returns {string} the same text with fenced and `===` blocks removed
 */
export function stripNonIntentBlocks(text) {
  const raw = typeof text === 'string' ? text : asText(text);
  if (!raw) return '';

  const stripped = stripQuoteBlocks(raw).replace(FENCE_BLOCK_RE, ' ');

  // A DANGLING fence is only stripped on a long message.
  //
  // A paste that ends mid-fence is the common real shape, and leaving it in
  // means the quoted code votes on the intent — the very defect T2 records.
  // But stripping it on a SHORT message would swallow a genuine two-line bug
  // report (`kenapa gagal? ``` `), turning a false positive into a false
  // negative, which is worse. So the rule is length-gated: above
  // `INTENT_FRAME_SPAN` the tail after an unmatched fence is data by
  // construction; below it, it is the human's own words.
  if (stripped.length > INTENT_FRAME_SPAN) {
    const openers = stripped.match(/```/g);
    if (openers && openers.length % 2 === 1) {
      return stripped.slice(0, stripped.lastIndexOf('```')).trim();
    }
  }
  return stripped;
}

/**
 * Reduce a message to the part where the human writes the instruction.
 *
 * Why this exists (`T2`): a 400+ character paste that merely QUOTES the word
 * "gagal" inside a data block used to classify as `BUGFIX`, so every report
 * paste paid for a full diagnosis protocol. Intent lives at the edges of such a
 * message — the opener and the final question — never in the middle.
 *
 * Boundaries, all pinned by tests:
 *   * text <= 320 chars is returned verbatim (short asks are never trimmed);
 *   * a longer text yields `first 200 + " " + last 200`, i.e. <= 401 chars;
 *   * fenced code and `===` blocks are stripped FIRST, so a quoted stacktrace
 *     cannot vote on the intent;
 *   * never throws on junk input and never returns `undefined`.
 *
 * @param {unknown} rawText the human's message
 * @returns {string} the bounded intent frame
 */
export function extractIntentFrame(rawText) {
  const stripped = stripNonIntentBlocks(asText(rawText)).trim();
  // Any text short enough to fit the whole edge budget is returned WHOLE.
  //
  // The first version compared against `INTENT_FRAME_SPAN` (320) and then took
  // 200 + 200, so a 321-500 character message had its middle characters
  // DUPLICATED into the frame — measured: a 350-char text produced a 401-char
  // frame carrying 50 repeated characters. A duplicated word cannot invent a
  // signal, but it can double-count one, and it makes the returned length
  // larger than the input for no gain. Comparing against the edge budget
  // removes overlap by construction: above `2 * 200` the head and tail can
  // never touch.
  if (stripped.length <= INTENT_FRAME_EDGE * 2) return stripped;
  const head = stripped.slice(0, INTENT_FRAME_EDGE);
  const tail = stripped.slice(-INTENT_FRAME_EDGE);
  return `${head} ${tail}`;
}

/**
 * Does `tabel`/`table` mean a real database table here?
 *
 * `T1` in one function. The bare word is not a token any more; it earns the
 * backend protocol in exactly two ways:
 *
 *   1. a schema word within `DB_TABLE_CONTEXT_WINDOW` characters (either side,
 *      so `create table users` and `tabel users di database postgres` both hit);
 *   2. a DDL verb immediately before it (`buatkan tabel booking`).
 *
 * A presentation qualifier AFTER the word (`tabel perbandingannya`) vetoes
 * branch 2, because that is the measured false positive this change removes.
 * Schema context always wins over a presentation word.
 *
 * @param {string} text already-normalized lowercase text
 * @returns {boolean} true when the table word is schema work
 */
export function hasDbTableSignal(text) {
  if (typeof text !== 'string' || !text) return false;
  DB_TABLE_RE.lastIndex = 0;
  let match = DB_TABLE_RE.exec(text);
  while (match) {
    const start = match.index;
    const end = start + match[0].length;
    const before = text.slice(Math.max(0, start - DB_TABLE_CONTEXT_WINDOW), start);
    const after = text.slice(end, end + DB_TABLE_CONTEXT_WINDOW);
    // Each side is searched SEPARATELY. Joining them first synthesised context
    // across the noun: "foreign tabel key" became "foreign  key" and matched
    // `foreign key`, so a typo read as schema work (found by the reviewer).
    if (containsAny(before, DB_CONTEXT_WORDS) || containsAny(after, DB_CONTEXT_WORDS)) return true;

    const presentationWindow = text.slice(end, end + DB_TABLE_PRESENTATION_WINDOW);
    if (!containsAny(presentationWindow, DB_TABLE_PRESENTATION_WORDS)) {
      const upTo = text.slice(Math.max(0, start - DB_TABLE_CONTEXT_WINDOW), end);
      // A document qualifier sitting BETWEEN the verb and the noun vetoes too.
      if (DB_TABLE_DDL_RE.test(upTo) && !containsAny(upTo, DB_TABLE_DDL_GAP_VETO)) return true;
    }

    match = DB_TABLE_RE.exec(text);
  }
  return false;
}

/** Longest message the `<goal_round>` extractor will even look at. */
const GOAL_ROUND_MAX_CHARS = 8192;

/** Longest extracted objective that will be classified. */
const OBJECTIVE_MAX_CHARS = 1000;

/**
 * `<goal_round>` Round 1 only, parsed by index instead of by regex.
 *
 * ## Why this is not a regex any more
 *
 * The previous pattern was
 *   `/<goal_round>[\s\S]*?Objective:"([^"]+)"[\s\S]*?Round:[ \t]*1[ \t]*\//`
 * and its second `[\s\S]*?` was UNANCHORED: given a Round 2 envelope whose body
 * merely CONTAINS the text `Round: 1/256`, it skipped the real `Round: 2/256`
 * and matched the quoted one, so a continuation round was treated as a fresh
 * human instruction. Found by the cross-family reviewer with exactly that input.
 *
 * Making the regex correct needs a tempered pattern
 * (`(?:(?!Round:)[\s\S])*?`), which reintroduces polynomial backtracking. So
 * the envelope is parsed with `indexOf` and a digit comparison: linear, and the
 * FIRST `Round:` after `Objective:` is the only one that counts.
 */
const GOAL_OPEN_TAG = '<goal_round>';
const GOAL_CLOSE_TAG = '</goal_round>';
const GOAL_OBJECTIVE_KEY = 'Objective:';
const GOAL_ROUND_KEY = 'Round:';

/**
 * Extract the objective of a `<goal_round>` message, Round 1 only (`T3`).
 *
 * The live envelope is quoted from session `a6763e44` seq=14:
 *
 *     <goal_round>
 *     Objective: "audit semuanya lalu perbaiki ..."
 *     Round: 1/256
 *
 *     Continue working toward the objective in this same session. ...
 *     </goal_round>
 *
 * Round 1 opens the goal and carries the human's real instruction, so it is the
 * one round that deserves a protocol. Round 2+ is a continuation: injecting the
 * same directive there would duplicate it on every automatic round.
 *
 * @param {unknown} rawText the message text
 * @returns {string|null} the objective, or null when this is not a Round 1 goal
 */
export function goalRoundObjective(rawText) {
  const text = asText(rawText);
  if (!text || text.length > GOAL_ROUND_MAX_CHARS) return null;

  const open = text.indexOf(GOAL_OPEN_TAG);
  if (open < 0) return null;
  const bodyStart = open + GOAL_OPEN_TAG.length;
  const close = text.indexOf(GOAL_CLOSE_TAG, bodyStart);
  if (close < 0) return null;                       // an unterminated envelope is not a round
  const body = text.slice(bodyStart, close);

  const objectiveAt = body.indexOf(GOAL_OBJECTIVE_KEY);
  if (objectiveAt < 0) return null;
  const afterKey = objectiveAt + GOAL_OBJECTIVE_KEY.length;
  const quoteOpen = body.indexOf('"', afterKey);
  if (quoteOpen < 0) return null;
  const quoteClose = body.indexOf('"', quoteOpen + 1);
  if (quoteClose < 0) return null;
  const objective = body.slice(quoteOpen + 1, quoteClose).trim();
  if (!objective) return null;

  // The FIRST `Round:` after the objective is the round this message belongs to.
  // Anything later is body text and must not rescue a Round 2 envelope.
  const roundAt = body.indexOf(GOAL_ROUND_KEY, quoteClose);
  if (roundAt < 0) return null;
  let cursor = roundAt + GOAL_ROUND_KEY.length;
  while (cursor < body.length && (body[cursor] === ' ' || body[cursor] === '\t')) cursor += 1;
  let digits = '';
  while (cursor < body.length && body[cursor] >= '0' && body[cursor] <= '9') {
    digits += body[cursor];
    cursor += 1;
  }
  // Compare the NUMBER, not the prefix: "10" and "11" are not round 1, and the
  // old `/1[ \t]*\//` only rejected them because of the following slash.
  if (Number(digits) !== 1) return null;
  let slash = cursor;
  while (slash < body.length && (body[slash] === ' ' || body[slash] === '\t')) slash += 1;
  if (body[slash] !== '/') return null;

  return objective.slice(0, OBJECTIVE_MAX_CHARS);
}

/**
 * Is this text asking for a build (verb + object)?
 *
 * `bikin endpoint api` has the verb but `endpoint` is a BACKEND object; the
 * BACKEND rule runs first, so this only decides FULLSTACK vs nothing.
 */
function isBuildRequest(text) {
  const hasVerb = containsAny(text, BUILD_VERBS) || BUILD_USAGE_RE.test(text);
  if (!hasVerb) return false;
  return containsAny(text, BUILD_OBJECTS);
}

/** Is this a pure status question rather than a request for work? */
function isStatusQuestion(text) {
  if (!QUESTION_RE.test(text)) return false;
  return !containsAny(text, REQUEST_VERBS);
}

/**
 * Classify one human message.
 *
 * Ordered rules, not a score. Order IS the policy, and two pairs of rules only
 * make sense relative to each other:
 *
 *   1. ack / empty         -> TRIVIAL_QA. Nothing to say, nothing to inject.
 *   2. BUGFIX              -> before the status rule, because a question is how
 *                             a failure is usually REPORTED ("kenapa build
 *                             gagal?"). `kenapa`/`why` are bugfix signals.
 *   3. status question     -> TRIVIAL_QA unless it is also a build request.
 *                             This is the rule that keeps "gimana status build
 *                             terakhir?" free while "buatkan landing page?"
 *                             still builds: the difference is verb + object,
 *                             not the presence of a question mark.
 *   4. AUDIT_DEPLOY        -> security/release work.
 *   5. UI_OR_REDESIGN      -> before BACKEND and FULLSTACK, so "buatkan hero
 *                             section dengan svg" is UI and not a build.
 *   6. BACKEND_FEATURE     -> before FULLSTACK, so "bikin endpoint api" is a
 *                             backend task rather than a full product build.
 *   7. FULLSTACK_BUILD     -> build verb + build object.
 *   8. otherwise           -> TRIVIAL_QA.
 *
 * @param {unknown} input the human's text (a message, a string, anything)
 * @returns {string} one member of INTENTS
 */
export function classifyIntent(input) {
  // Classify the INTENT FRAME, not the raw paste (`T2`). Short messages are
  // returned verbatim by extractIntentFrame, so this is a no-op for them.
  const text = normalize(extractIntentFrame(input));
  if (!text) return 'TRIVIAL_QA';
  if (ACK_RE.test(text)) return 'TRIVIAL_QA';

  if (containsAny(text, BUGFIX_TOKENS)) return 'BUGFIX';

  const buildRequest = isBuildRequest(text);
  if (!buildRequest && isStatusQuestion(text)) return 'TRIVIAL_QA';

  if (containsAny(text, AUDIT_TOKENS)) return 'AUDIT_DEPLOY';
  if (containsAny(text, UI_TOKENS)) return 'UI_OR_REDESIGN';
  // `tabel`/`table` left BACKEND_TOKENS, so they are re-admitted here only with
  // real schema context (`T1`). Per the documented rule order, BACKEND is
  // decided before a build request can promote the same text to FULLSTACK.
  if (containsAny(text, BACKEND_TOKENS) || hasDbTableSignal(text)) return 'BACKEND_FEATURE';
  if (buildRequest) return 'FULLSTACK_BUILD';

  return 'TRIVIAL_QA';
}

// ───────────────────────────────────────────────────────────────── directives

/**
 * The injected suffix for one intent.
 *
 * TRIVIAL_QA returns `''` — EXACTLY the empty string, which is the zero-token
 * case. Returning `undefined` would make a careless caller inject the literal
 * "undefined"; returning a "small" line would make every status question cost
 * tokens. Both are tested.
 *
 * @param {string} intent one of INTENTS
 * @param {object} [options] reserved for future tuning; never changes the shape
 * @returns {string} the directive text, or `''`
 */
export function renderDirective(intent, options = {}) {
  void options;
  switch (intent) {
    case 'TRIVIAL_QA':
      return '';

    case 'BUGFIX':
      return 'Protocol (BUGFIX): this is a diagnosis, not a rewrite. Load skill `diagnosing-bugs` and follow its loop: '
        + 'reproduce, isolate, form ONE hypothesis, then prove it with a failing test before touching the implementation. '
        + 'Load `tdd` for the red->green step. Report the reproducing command, the observed output and the root cause. '
        + 'Do not refactor adjacent code and do not silence the failure; keep the fix proportional to the proven cause.';

    case 'UI_OR_REDESIGN':
      return 'Protocol (UI_OR_REDESIGN): design work, not decoration. Load skill `ui-craft` (it indexes the `better-ui` '
        + 'references) and run its steps: gather real references, make ONE design-system decision (surface/ink pairs, dual '
        + 'typography, spacing) before writing markup, then build. Do not write application code under src/ or app/ until '
        + 'Stage 0 is done: docs/spec/ACTIVE-SPEC.md exists, or the human was asked once. Verify in a real browser at '
        + '360/390/768/1440 and pass the product gate.';

    case 'FULLSTACK_BUILD':
      return 'Protocol (FULLSTACK_BUILD): build from a spec, not from imagination. Load skill `prompt-to-spec`, write '
        + 'docs/spec/ACTIVE-SPEC.md first (constraints, non-goals, acceptance commands), then cut the work into vertical '
        + 'slices and finish one slice end to end before starting the next. No application code in src/ or app/ before that '
        + 'spec exists. Each slice needs a deterministic oracle: typecheck, lint, test, real browser check. Report slice N '
        + 'done with its proving command, never "mostly done".';

    case 'BACKEND_FEATURE':
      return 'Protocol (BACKEND_FEATURE): the data model outlives the endpoint. Load skill `codebase-design` for module '
        + 'boundaries, `ship-protocol` for the gate and `tdd` for the behaviour. Write the schema or migration first, name '
        + 'the invariant each table or field protects, then the endpoint that uses it. Every mutation needs a negative test '
        + 'and a boundary test. No application code in src/ or app/ until docs/spec/ACTIVE-SPEC.md exists or the human was '
        + 'asked once.';

    case 'AUDIT_DEPLOY':
      return 'Protocol (AUDIT_DEPLOY): evidence, not reassurance. Load skill `security-audit` and follow it: enumerate the '
        + 'trust boundaries, then test the artifact that will actually ship (production build, not the dev server) for the '
        + 'concrete classes in scope. Rank findings by exploitability and name the file and line for each. Do not fix while '
        + 'auditing: finish the inventory first, then fix with tests. State explicitly what you could not verify.';

    default:
      // An unknown intent is a programming error, not a licence to inject a guess.
      return '';
  }
}

// ──────────────────────────────────────────────────────────── readiness policy

/**
 * Is this a write to application code that Stage 0 protects?
 *
 * A path counts only when an `src`/`app` segment exists AND has something after
 * it (writing the directory itself is not application code) AND no allowlisted
 * directory appears BEFORE it. That last rule is what keeps
 * `docs/spec/src/example.md` writable: an example inside docs is documentation.
 *
 * @param {unknown} input path from a tool argument
 * @returns {boolean}
 */
export function isApplicationPath(input) {
  const raw = asText(input).trim();
  if (!raw) return false;
  const cleaned = raw.replace(/\\/g, '/').replace(/^\.\//, '');
  const segments = cleaned.split('/').filter((segment) => segment.length > 0 && segment !== '.');
  if (segments.length < 2) return false;

  const at = segments.findIndex((segment) => APPLICATION_ROOTS.includes(segment.toLowerCase()));
  if (at < 0) return false;
  if (at + 1 >= segments.length) return false; // `src` alone is a directory, not a file

  const before = segments.slice(0, at).map((segment) => segment.toLowerCase());
  if (before.some((segment) => ALWAYS_WRITABLE.includes(segment))) return false;
  return true;
}

/** Read a per-root record from a Map or a plain object. */
function readRecord(state, rootSessionId) {
  if (!state) return undefined;
  if (typeof state.get === 'function') return state.get(rootSessionId);
  if (typeof state === 'object') return state[rootSessionId];
  return undefined;
}

/**
 * The gate, as a pure decision.
 *
 * Fail-closed on an unknown session: no record means Stage 0 never happened.
 * It refuses at most once per root (`gateFired`), because a second identical
 * refusal just burns a turn on the same message.
 *
 * @param {{rootSessionId?: string, path?: string, state?: Map<string, object>|object}} input
 * @returns {string|undefined} the refusal text, or undefined to allow
 */
export function evaluateReadiness({ rootSessionId, path, state } = {}) {
  if (!isApplicationPath(path)) return undefined;
  const record = readRecord(state, rootSessionId);
  if (record) {
    if (record.askedUserOrHasSpec === true) return undefined;
    if (record.gateFired === true) return undefined;
  }
  return READINESS_REFUSAL;
}

// ────────────────────────────────────────────────────────── message production

let fallbackSeq = 0;

/** A structurally valid `UserMessage` when the real factory is unavailable. */
function plainUserMessage(text) {
  fallbackSeq += 1;
  return {
    id: `protocol-router-${Date.now().toString(36)}-${fallbackSeq}`,
    role: 'user',
    content: [{ type: 'text', text: String(text) }],
    source: PROTOCOL_SOURCE
  };
}

/**
 * Build the message factory.
 *
 * Order of preference, and why each step exists:
 *   1. `options.createUserMessage` — injectable, so a test never depends on the
 *      harness being importable;
 *   2. a LAZY `import('@deepseek-ai/dsh-llm')` — correct ids and freezing when
 *      the plugin happens to run inside the harness tree;
 *   3. the plain-object fallback — always available, never throws.
 *
 * The lazy step is not an optimisation: a STATIC import would throw
 * `ERR_MODULE_NOT_FOUND` from the plugin directory and take the whole plugin
 * down at load (verified on this machine).
 */
function makeMessageFactory(options = {}) {
  if (typeof options.createUserMessage === 'function') {
    return async (text) => options.createUserMessage({
      content: [{ type: 'text', text: String(text) }],
      source: PROTOCOL_SOURCE
    });
  }

  let creator;
  let attempted = false;
  return async (text) => {
    if (!attempted) {
      attempted = true;
      try {
        const mod = await import('@deepseek-ai/dsh-llm');
        if (typeof mod?.createUserMessage === 'function') creator = mod.createUserMessage;
      } catch {
        creator = undefined;
      }
    }
    if (typeof creator === 'function') {
      try {
        return creator({ content: [{ type: 'text', text: String(text) }], source: PROTOCOL_SOURCE });
      } catch {
        creator = undefined;
      }
    }
    return plainUserMessage(text);
  };
}

// ───────────────────────────────────────────────────────────── human detection

/** The text of one message, whatever shape the content blocks take. */
function messageText(message) {
  if (!message) return '';
  if (typeof message.content === 'string') return message.content;
  if (Array.isArray(message.content)) {
    return message.content.map((block) => asText(block)).filter(Boolean).join('\n');
  }
  return asText(message.content);
}

/**
 * Is this message genuinely from the human?
 *
 * Three decoys are excluded by name because each one LOOKS like a user message
 * and each one would otherwise start a protocol on every single step:
 *   - `<system-reminder>` blocks the host appends to the inbox;
 *   - `Current runtime context` snapshots (the host rewrites them each turn);
 *   - a directive this router injected itself (source kind is ours).
 *
 * The source check is the load-bearing one: `source.kind === 'user'` is the only
 * value the human's own typing carries, and every ecosystem producer declares
 * its own kind instead.
 *
 * The one deliberate exception is `<goal_round>` ROUND 1 (`T3`): the host
 * rewrites `/goal <objective>` into a message whose source is
 * `{kind: "goal", round: 1}` — quoted from session `a6763e44` seq=14. Without
 * this exception the first turn of every goal session silently lost its
 * protocol. Round 2+ stays rejected: it is a continuation, not an instruction.
 *
 * @param {object} message a UserMessage-shaped object
 * @returns {boolean}
 */
export function isHumanMessage(message) {
  if (!message || typeof message !== 'object') return false;
  if (message.role !== 'user') return false;

  const source = message.source || {};
  if (source.kind === PROTOCOL_SOURCE.kind) return false;

  const text = messageText(message).trim();
  if (!text) return false;
  if (/<system-reminder>/i.test(text)) return false;
  if (/current runtime context/i.test(text)) return false;
  if (text.startsWith('Protocol (')) return false;

  if (source.kind === 'user') return true;
  // Only the goal producer gets the second look, and only for Round 1.
  if (source.kind === 'goal') return Boolean(goalRoundObjective(text));
  return false;
}

/**
 * The text the classifier should see for one human message.
 *
 * A Round 1 `<goal_round>` carries ~500 characters of host boilerplate around
 * the objective ("Continue working toward the objective in this same session…").
 * Classifying that whole envelope would let the boilerplate vote, so the
 * extracted objective replaces it entirely.
 *
 * @param {object} message a message already accepted by `isHumanMessage`
 * @returns {string} the text to classify
 */
function intentText(message) {
  const raw = messageText(message).trim();
  if ((message?.source || {}).kind !== 'goal') return raw;
  return goalRoundObjective(raw) || raw;
}

/** The newest human message in a batch, or undefined. */
export function findHumanMessage(messages) {
  if (!Array.isArray(messages)) return undefined;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (isHumanMessage(messages[i])) return messages[i];
  }
  return undefined;
}

// ───────────────────────────────────────────────────────────────── stop guard

/** Steer text used when the todo list still has an `in_progress` item. */
const CONTINUE_TEXT = 'Protocol (continue): the todo list still has an item in_progress, so this turn is not finished. '
  + 'Continue that item, or mark it completed/blocked with the reason before stopping. Do not stop while work remains.';

/**
 * Read the child session id out of a `subagent` tool result.
 *
 * Mirrors `controller.extractSubagentId` on purpose. The router and the
 * controller must agree on this, or `subagent/end` cannot be matched to the
 * dispatch that caused it — and the review counters would silently drift.
 *
 * @param {unknown} result the tool result, wrapped or unwrapped
 * @returns {string|null}
 */
export function readSubagentId(result) {
  if (!result) return null;
  if (typeof result === 'object') {
    if (typeof result.subagentId === 'string') return result.subagentId;
    if (result.kind === 'continuable' && typeof result.id === 'string') return result.id;
    const inner = result.value;
    if (inner && typeof inner === 'object') {
      if (typeof inner.subagentId === 'string') return inner.subagentId;
      if (inner.kind === 'continuable' && typeof inner.id === 'string') return inner.id;
    }
  }
  const text = typeof result === 'string'
    ? result
    : Array.isArray(result?.content)
      ? result.content.map((block) => block?.text || '').join(' ')
      : typeof result?.value === 'string'
        ? result.value
        : '';
  const match = /started subagent\s+([0-9a-zA-Z-]{6,})/i.exec(text);
  return match ? match[1] : null;
}

/**
 * How many writes since the last completed review justify asking for one.
 *
 * A policy choice, not a measurement: the audit found 10 of 25 sessions made
 * 100+ mutations with 0-1 delegations, so any threshold in the single digits
 * would have fired on them. Five is low enough to catch "finished a slice" and
 * high enough not to nag after a one-line edit.
 */
export const REVIEW_STEER_WRITE_THRESHOLD = 5;

/** The single steer that places a review where the evidence says it pays. */
const REVIEW_STEER_TEXT = 'Protocol (review placement): this turn has written several files and no '
  + 'independent review has completed since. Before stopping, dispatch ONE review of the finished '
  + 'work — `subagent` with the diff or file paths (not `subagent_fork`: a fork inherits your own '
  + 'transcript and cannot see it fresh). Carry its findings into a fix or state why each is declined.';

/**
 * Should the stop guard ask for a review before this turn ends?
 *
 * Placement is the whole point. The 183-replay study in the research corpus found
 * a second look AFTER a feature is finished catches real missed bugs in more
 * than half of features, while the same look at other checkpoints does not pay.
 * So this fires only when the parent is about to stop having written a lot and
 * nothing has reviewed it yet.
 *
 * Deliberately NOT a review counter or a quality score: the audit has no
 * instrumentation for whether a review was any good, and manufacturing a metric
 * here would be the "delegation share as KPI" mistake in another costume.
 *
 * @param {object} state
 * @param {number} state.writesSince     mutating calls since the last completed review
 * @param {number} state.pendingReviews  reviews dispatched but not yet finished
 * @param {number} state.steersUsed      steers already spent this turn
 * @returns {boolean} true when one review should be requested
 */
export function shouldSteerForReview({ writesSince = 0, pendingReviews = 0, steersUsed = 0 } = {}) {
  if (!Number.isFinite(writesSince) || writesSince < REVIEW_STEER_WRITE_THRESHOLD) return false;
  // A review already in flight IS the placement; steering again duplicates it.
  if (Number(pendingReviews) > 0) return false;
  if (Number(steersUsed) >= MAX_STEERS_PER_TURN) return false;
  return true;
}

/** Read a todo array out of a `tools/result` payload, tolerating every shape. */
function readTodos(exec, result) {
  const candidates = [
    result?.todos,
    result?.value?.todos,
    result?.result?.todos,
    exec?.arguments?.todos,
    exec?.args?.todos
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate;
  }
  return undefined;
}

// ────────────────────────────────────────────────────────────────── commands

/** Shared guard: a command with no usable invocation returns an error, never throws. */
function commandInput(invocation) {
  const raw = asText(invocation?.rawInput).trim();
  return { raw, agent: invocation?.agent };
}

const COMMAND_PROMPTS = {
  grill: (input) => 'Stage 0 interview (ONE round, then stop): call ask_user_question with at most four items: '
    + '(1) UI theme and density, (2) reference sites and real brand assets, (3) 2D SVG icons or 3D assets, '
    + '(4) the copy facts (names, prices, locations). Scan the repo first so you never ask what the code already answers. '
    + 'Then write docs/spec/ACTIVE-SPEC.md (<=150 lines): constraints, non-goals, acceptance commands. '
    + `Do NOT edit files under src/ or app/ in this stage. Request: ${input}`,

  spec: (input) => 'Spec stage: compile docs/spec/ACTIVE-SPEC.md, then cut it into vertical slices with the Architect '
    + '(delegate to role architect, provider nine-router). Each slice gets: goal, files it may touch, its deterministic '
    + 'oracle (typecheck/lint/test/build or a real browser check), and the reviewer family for the gate. Reuse the Stage 0 '
    + 'answers; do not re-interview. Keep the spec under 150 lines and list non-goals explicitly. '
    + `Do not write application code under src/ or app/ yet. Request: ${input}`,

  ship: (input) => 'Full pipeline, in order, no stage skipped: Stage 0 (one ask_user_question round, or an existing spec) '
    + '-> Spec (ACTIVE-SPEC.md + vertical slices) -> Slice Build (one slice end to end) -> Oracle (typecheck, lint, test, '
    + 'production build, real browser check) -> Gate (cross-family reviewer; BLOCK on same family). Report each stage with '
    + `its proving command. Ask only when a stage cannot be proven. Request: ${input}`
};

const COMMAND_DEFINITIONS = [
  {
    name: 'grill',
    description: 'Stage 0 interview (one round) plus an asset audit; writes docs/spec/ACTIVE-SPEC.md, no src/ edits',
    input: { hint: '<what you want built>' }
  },
  {
    name: 'spec',
    description: 'Compile docs/spec/ACTIVE-SPEC.md into vertical slices with the Architect',
    input: { hint: '<what you want built>' }
  },
  {
    name: 'ship',
    description: 'Full pipeline: Stage 0 -> Spec -> Slice Build -> Oracle -> Gate',
    input: { hint: '<what you want shipped>' }
  }
];

// ─────────────────────────────────────────────────────────────── the factory

/**
 * Build the protocol router.
 *
 * @param {object} ctx the host context (`ctx.on`, `ctx.commands`, `ctx.effect`)
 * @param {object} [options]
 * @param {string} [options.workspaceRoot] root used to look for docs/spec/ACTIVE-SPEC.md
 * @param {Function} [options.createUserMessage] injected message factory (tests)
 * @returns {{dispose: Function, classify: Function, checkWrite: Function, snapshot: Function}}
 */
export function protocolRouter(ctx, options = {}) {
  const workspaceRoot = options.workspaceRoot || process.cwd();
  const makeMessage = makeMessageFactory(options);
  const records = new Map();
  const offs = [];

  /** The record for one root session, created on first sight. */
  function recordFor(rootSessionId) {
    const key = typeof rootSessionId === 'string' && rootSessionId ? rootSessionId : 'unknown-root';
    let record = records.get(key);
    if (!record) {
      record = {
        rootSessionId: key,
        lastIntent: null,
        lastHumanText: '',
        lastInjectedKey: null,
        askedUserOrHasSpec: false,
        gateFired: false,
        gateReason: null,
        turn: null,
        steers: 0,
        hasInProgressTodo: false,
        waitingForHuman: false,
        // Fase 5: counted here so the stop guard can ask for a review at the
        // placement the evidence supports. Reset by a COMPLETED review, not by
        // a dispatched one.
        writesSinceReview: 0,
        pendingReviews: 0,
        // Child SESSION ids that were reviews, resolved from the tool result by
        // `readSubagentId`. This is what `subagent/end` matches against to tell
        // a reviewer from a worker — an earlier attempt also recorded launch
        // CALL ids here, but `subagent/end` never carries a call id, so that set
        // was written and never read. Removed rather than left as decoration.
        reviewChildSessions: new Set()
      };
      records.set(key, record);
    }
    return record;
  }

  /** Walk the parent chain to the root session id. */
  function rootSessionIdOf(agent) {
    const id = agent?.session?.id;
    if (typeof id !== 'string' || !id) return null;
    let resolved = id;
    let parent = agent?.session?.header?.parentSession;
    let depth = 0;
    while (typeof parent === 'string' && parent && depth < 32) {
      resolved = parent;
      depth += 1;
      const next = typeof ctx?.sessions?.get === 'function' ? ctx.sessions.get(resolved) : undefined;
      if (!next) break;
      parent = next?.header?.parentSession;
    }
    return resolved;
  }

  const isSubagent = (agent) => agent?.session?.header?.origin === 'subagent';

  /** Does docs/spec/ACTIVE-SPEC.md exist in the workspace? Never throws. */
  function specExists() {
    try {
      return existsSync(join(workspaceRoot, 'docs', 'spec', 'ACTIVE-SPEC.md'));
    } catch {
      return false;
    }
  }

  /** Fold every independent proof of Stage 0 into the record. */
  function refreshStageZero(record) {
    if (record.askedUserOrHasSpec) return;
    if (specExists()) record.askedUserOrHasSpec = true;
  }

  /** Absorb one human message: Stage 0 opt-out, dedupe key, intent. */
  function noteHumanMessage(record, message) {
    // `intentText` unwraps a Round 1 `<goal_round>` to its objective (`T3`).
    const text = intentText(message);
    record.lastHumanText = text.slice(0, 400);
    // The human answering a question means the interview is over.
    record.waitingForHuman = false;
    if (SKIP_GRILL_RE.test(text)) record.askedUserOrHasSpec = true;
    record.lastIntent = classifyIntent(text);
    return text;
  }

  function dedupeKey(message, text) {
    if (typeof message?.id === 'string' && message.id) return `id:${message.id}`;
    return `text:${text.slice(0, 200)}`;
  }

  // ── seam 1: agent/pre-step (auto-router, cache-safe injection) ────────────
  const preStep = async (payload, next) => {
    // A child must never inherit the parent's protocol: it has its own packet.
    if (!payload || isSubagent(payload.agent)) return next();

    const downstream = await next();
    if (!downstream || downstream.kind !== 'enter') return downstream;

    const human = findHumanMessage(payload.messages);
    if (!human) return downstream;

    const rootSessionId = rootSessionIdOf(payload.agent);
    if (!rootSessionId) return downstream;
    const record = recordFor(rootSessionId);
    const text = noteHumanMessage(record, human);

    const key = dedupeKey(human, text);
    if (record.lastInjectedKey === key) return downstream;

    const directive = renderDirective(record.lastIntent);
    // TRIVIAL_QA: zero tokens. Return the SAME object, not a copy.
    if (!directive) return downstream;

    const message = await makeMessage(directive);
    record.lastInjectedKey = key;
    return { ...downstream, messages: [...downstream.messages, message] };
  };

  // ── seam 2: tools/result (todo + question state) ──────────────────────────
  /**
   * Host `subagent/end` -> a review that finished stops being "in flight".
   *
   * ## Why this exists (a real bug, caught in review)
   *
   * `pendingReviews` was incremented at dispatch and NEVER decremented. After the
   * first review of a session the counter stayed above zero forever, so
   * `shouldSteerForReview` returned false for every later stop: the whole Fase 5
   * steer would have fired at most once per session and then gone permanently
   * dead — a guard that looks wired and is inert, which is the exact failure this
   * repo has already paid for twice (`touchChild`, `bridgeWorkerGuard`).
   *
   * A completed review also clears the write count, because the thing the
   * counter measures is "writes since the last completed review".
   *
   * @param {{id?: string, sessionId?: string, stopReason?: string}} info
   */
  const onSubagentEnd = (info = {}) => {
    try {
      const childSessionId = info.id || info.sessionId || null;
      if (!childSessionId) return;
      // The child session id names the CHILD; the counters live on the ROOT.
      // Resolve by walking up. The host returns Session objects with a
      // `.header`, while several fakes store the header itself, so accept both —
      // `verifyRestored` had to do the same thing for the same reason.
      const headerOf = (id) => {
        const entry = typeof ctx?.sessions?.get === 'function' ? ctx.sessions.get(id) : undefined;
        if (!entry) return null;
        return entry.header && typeof entry.header === 'object' ? entry.header : entry;
      };
      let resolved = childSessionId;
      let hop = headerOf(resolved);
      let depth = 0;
      while (hop && typeof hop.parentSession === 'string' && hop.parentSession && depth < 32) {
        resolved = hop.parentSession;
        hop = headerOf(resolved);
        depth += 1;
      }
      // If the walk could not see any session at all, fall back to the id the
      // event carried: a direct root-shaped id still matches a live record.
      const rootId = records.has(resolved) ? resolved
        : (records.has(childSessionId) ? childSessionId : null);
      if (!rootId) return;
      const record = records.get(rootId);

      // ONLY a review may move the review counters.
      //
      // An earlier version decremented for EVERY child end. A finishing WORKER
      // therefore zeroed `pendingReviews` and cleared `writesSinceReview`,
      // killing the steer in exactly the 100+-writes/0-reviews sessions it
      // exists for — and crediting a "completed review" that never ran.
      const isKnownReview = record.reviewChildSessions.has(String(childSessionId))
        || record.reviewChildSessions.has(String(resolved));
      if (!isKnownReview) return; // a worker (or an unknown child): not our business

      record.reviewChildSessions.delete(String(childSessionId));
      if (record.pendingReviews > 0) record.pendingReviews -= 1;
      // A review that completed is placement fulfilled; a failed one is not.
      const completed = String(info.stopReason || 'completed') === 'completed';
      if (completed && record.pendingReviews === 0) record.writesSinceReview = 0;
    } catch {
      // Never throw into a host event boundary.
    }
  };

  const onToolResult = async (exec, result) => {
    try {
      const agent = exec?.agent;
      if (!agent || isSubagent(agent)) return; // children are not the parent's business
      const rootSessionId = rootSessionIdOf(agent);
      if (!rootSessionId) return;
      const record = recordFor(rootSessionId);
      const name = String(exec?.name || '');

      if (name === 'todo_write') {
        const todos = readTodos(exec, result);
        record.hasInProgressTodo = Array.isArray(todos)
          && todos.some((todo) => todo && todo.status === 'in_progress');
        return;
      }

      if (name === 'ask_user_question') {
        record.waitingForHuman = true;
        record.askedUserOrHasSpec = true;
        return;
      }

      // ── Fase 5 counters ────────────────────────────────────────────────
      // A mutating call raises the write count; a review dispatch marks one as
      // in flight; a review COMPLETING clears both. Counted from the tool
      // result rather than the call so a refused write never inflates it.
      if (result?.isError === true) return; // a failed call changed nothing

      if (name === 'write' || name === 'edit') {
        record.writesSinceReview += 1;
        return;
      }
      if (name === 'bash') {
        // Only a mutating shell command counts; a read-only `ls` must not.
        const command = String(exec?.arguments?.command || '');
        if (/(^|[^0-9a-zA-Z])>{1,2}[^&=]|\btee\b|\bsed\s+-i\b|\brm\b|\bmv\b|\bcp\b|\bmkdir\b|\bgit (commit|add|push)\b/.test(command)) {
          record.writesSinceReview += 1;
        }
        return;
      }
      if (name === 'subagent' || name === 'subagent_fork') {
        // A dispatch that FAILED to start never reviews anything.
        if (result?.isError === true) return;
        const verdict = classifyDispatch({
          args: exec?.arguments || {},
          writesSince: record.writesSinceReview
        });
        if (!verdict.review) return;
        // Bind the child session id to the review set so `subagent/end` can tell
        // a reviewer from a worker. If no child session id is present in the
        // result (e.g. a synchronous foreground result), `subagent/end` can never
        // match it to decrement `pendingReviews`, so skip incrementing to avoid
        // wedging the Fase-5 steer (trade-off: at most MAX_STEERS_PER_TURN steers).
        const childSid = readSubagentId(result);
        if (!childSid) return;
        record.reviewChildSessions.add(String(childSid));
        record.pendingReviews += 1;
        return;
      }
    } catch {
      // An observer must never take the host down.
    }
  };

  // ── seam 3: agent/turn-stopping (bounded stop guard) ──────────────────────
  const turnStopping = async (payload) => {
    try {
      const agent = payload?.agent;
      if (!agent || isSubagent(agent)) return;
      const rootSessionId = rootSessionIdOf(agent);
      if (!rootSessionId) return;
      const record = recordFor(rootSessionId);

      // The reset is keyed on a REAL turn number.
      //
      // A missing `payload.turn` must not reset the counter: `null !== undefined`
      // is true, so a naive comparison resets on EVERY stop event and the cap
      // stops capping — measured: six stop events produced six steers. Fail
      // closed instead: without a turn number, the budget is global for this
      // session and still bounded at MAX_STEERS_PER_TURN.
      const turn = payload?.turn;
      if (typeof turn === 'number' && turn !== record.turn) {
        // A known previous turn means the human answered in between; an unset
        // turn is just the first observation and must not clear anything.
        if (record.turn !== null) record.waitingForHuman = false;
        record.turn = turn;
        record.steers = 0;
      }

      if (!record.hasInProgressTodo) {
        // No open todo: the work is presumably DONE, which is exactly the
        // placement the evidence favours for a second look.
        if (record.waitingForHuman) return;
        if (record.steers >= MAX_STEERS_PER_TURN) return;
        // A review already in flight IS the placement; do not duplicate it.
        const steer = shouldSteerForReview({
          writesSince: record.writesSinceReview,
          pendingReviews: record.pendingReviews,
          steersUsed: record.steers
        });
        if (!steer) return;
        record.steers += 1;
        // One shot: the request has been made, and repeating it would nag.
        record.writesSinceReview = 0;
        agent.steer(await makeMessage(REVIEW_STEER_TEXT));
        return;
      }
      if (record.waitingForHuman) return;
      if (record.steers >= MAX_STEERS_PER_TURN) return; // the whole point: a hard cap

      record.steers += 1;
      agent.steer(await makeMessage(CONTINUE_TEXT));
    } catch {
      // Same rule as the observer: never throw into the turn boundary.
    }
  };

  if (typeof ctx?.on === 'function') {
    offs.push(ctx.on('agent/pre-step', preStep));
    offs.push(ctx.on('tools/result', onToolResult));
    offs.push(ctx.on('subagent/end', onSubagentEnd));
    offs.push(ctx.on('agent/turn-stopping', turnStopping));
  }

  // ── commands: /grill, /spec, /ship ───────────────────────────────────────
  if (ctx?.commands && typeof ctx.commands.register === 'function') {
    for (const definition of COMMAND_DEFINITIONS) {
      const promptFor = COMMAND_PROMPTS[definition.name];
      const unregister = ctx.commands.register({
        name: definition.name,
        description: definition.description,
        input: definition.input,
        handler: async (invocation) => {
          const { raw, agent } = commandInput(invocation);
          if (!raw) {
            return { kind: 'error', text: `/${definition.name} needs input: ${definition.input.hint}` };
          }
          if (!agent || typeof agent.followup !== 'function') {
            return { kind: 'error', text: `/${definition.name} must be run inside a session (no agent to follow up on).` };
          }
          await agent.followup(await makeMessage(promptFor(raw)));
          return { kind: 'success', text: `/${definition.name}: protocol sent for "${raw.slice(0, 80)}".` };
        }
      });
      if (typeof unregister === 'function') offs.push(unregister);
    }
  }

  const router = {
    /**
     * Readiness gate, called by the controller (see the file header: this module
     * must NOT register through `tools.guard`).
     *
     * @param {{agent?: object, exec?: object}} input
     * @returns {string|undefined} a refusal to hand back to the model, or undefined
     */
    checkWrite({ agent, exec } = {}) {
      try {
        if (!agent || !exec) return undefined;
        const name = String(exec.name || '');
        if (!WRITE_TOOLS.has(name)) return undefined;

        const path = asText(exec?.arguments?.file_path || exec?.arguments?.path || exec?.arguments?.target);
        if (!path || !isApplicationPath(path)) return undefined; // allowlisted: never gated

        const rootSessionId = rootSessionIdOf(agent) || 'unknown-root';
        const record = recordFor(rootSessionId);
        refreshStageZero(record);

        const refusal = evaluateReadiness({ rootSessionId, path, state: records });
        if (!refusal) return undefined;

        // Fire at most once per root session.
        record.gateFired = true;
        record.gateReason = 'readinessGate';
        return refusal;
      } catch {
        // A guard that throws is worse than a guard that abstains.
        return undefined;
      }
    },

    classify: classifyIntent,

    /** A read-only view for tests and for a future `/routing protocol` command. */
    snapshot() {
      return {
        maxSteersPerTurn: MAX_STEERS_PER_TURN,
        workspaceRoot,
        roots: [...records.values()].map((record) => ({ ...record }))
      };
    },

    /** Nonhuman-readable status without a provider fan-out (see snapshot()). */
    get recordCount() {
      return records.size;
    },

    dispose() {
      for (const off of offs.reverse()) {
        try {
          if (typeof off === 'function') off();
        } catch {}
      }
      offs.length = 0;
      records.clear();
    }
  };

  // Cordis runs the body NOW and keeps the RETURNED function as the disposer;
  // `ctx.effect(() => { off() })` would tear everything down at boot.
  if (typeof ctx?.effect === 'function') ctx.effect(() => () => router.dispose());

  return router;
}
