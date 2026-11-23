/**
 * P1 — the protocol router (WP-3).
 *
 * ## What this file is allowed to assume
 *
 * Nothing about a live host. Every listener is driven through a FAKE `ctx` that
 * records `ctx.on(type, fn)` and lets the test invoke the listener itself, and
 * every tool event is a plain object. That is deliberate: the two seams this
 * module uses (`agent/pre-step`, `agent/turn-stopping`) are a waterfall and a
 * serial event, and their SHAPE is quoted from the installed `*.d.ts` in
 * `v4/evidence/wp3-seam-facts.md`; a fake that reverses that shape would let a
 * broken implementation look green.
 *
 * Three invariants get their own tests because each one is a live cost:
 *
 *   * `renderDirective('TRIVIAL_QA') === ''` — a status question must cost ZERO
 *     tokens. A "small" suffix here is paid on every trivial turn.
 *   * the returned message list must have `downstream.messages` as a strict
 *     PREFIX — the directive is appended last, so the provider prompt cache
 *     still hits on everything before it. Prepending, or editing the system
 *     prompt, would silently destroy that cache on every turn.
 *   * the stop guard must steer at most `MAX_STEERS_PER_TURN` times. The seam
 *     has NO return value that can refuse a stop, so an unbounded steer is an
 *     infinite loop by construction. The "5 stops, 2 steers" test is the whole
 *     safety proof.
 *
 * The readiness gate is asserted through `router.checkWrite(...)` (the method
 * the controller will call) AND through the pure `evaluateReadiness(...)`, so
 * neither the policy nor the wiring can drift alone.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = resolve(HERE, '..');
const INSTALLER = join(WORKSPACE, 'v3', 'install', 'apply-v3.mjs');
const SOURCE_PLUGIN = join(WORKSPACE, 'v3', 'plugin');
const TMP_ROOT = join(WORKSPACE, 'v4', '.tmp');

/**
 * Dynamic import so a missing module produces a readable RED per test instead
 * of one unreadable module-not-found crash for the whole file. The RED run is
 * `assert.fail('... (import failed: Cannot find module ...)')` — the honest
 * failure, not a skipped suite.
 */
let pr = {};
let loadError = null;
try {
  pr = await import(new URL('../v3/plugin/protocol-router.mjs', import.meta.url));
} catch (error) {
  loadError = error;
}

function requireModule() {
  const ok = typeof pr.protocolRouter === 'function'
    && typeof pr.classifyIntent === 'function'
    && typeof pr.renderDirective === 'function'
    && typeof pr.evaluateReadiness === 'function'
    && typeof pr.isApplicationPath === 'function'
    && typeof pr.MAX_STEERS_PER_TURN === 'number'
    && pr.PROTOCOL_SOURCE && pr.PROTOCOL_SOURCE.kind === 'protocol-router';
  if (ok) return;
  assert.fail(
    'v3/plugin/protocol-router.mjs must export protocolRouter, classifyIntent, renderDirective, '
    + 'evaluateReadiness, isApplicationPath, MAX_STEERS_PER_TURN and PROTOCOL_SOURCE'
    + (loadError ? ` (import failed: ${loadError.message})` : '')
  );
}

/** The refusal text is a SPEC string, not an implementation detail: pinned verbatim. */
const READINESS_EXPECTED = 'Pre-Execution Readiness Gate: Before writing application code in src/ or app/, '
  + 'complete Stage 0: either call ask_user_question (1 round: UI theme/density, references/brand assets, '
  + '2D Gemini SVG vs 3D, copy facts) OR write docs/spec/ACTIVE-SPEC.md if the user already specified all constraints.';

// ────────────────────────────────────────────────────────────── fake host + agents

let messageSeq = 0;

function humanMessage(text) {
  messageSeq += 1;
  return { id: `msg-human-${messageSeq}`, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] };
}

function makeRootAgent(id = 'root-wp3') {
  return {
    session: { id, header: { origin: 'user', parentSession: null } },
    options: { model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' },
    steers: [],
    steer(message) { this.steers.push(message); }
  };
}

function makeChildAgent(id = 'child-wp3', parent = 'root-wp3') {
  return {
    session: { id, header: { origin: 'subagent', parentSession: parent } },
    options: { model: 'ag/gemini-3.8-flash' },
    steers: [],
    steer(message) { this.steers.push(message); }
  };
}

/**
 * Minimal host context.
 *
 * `tools.guard` THROWS on purpose: the readiness gate must be a method the
 * controller calls, never a second registration point inside the controller's
 * seam (the packet forbids it, and two owners of one seam is how a guard goes
 * live twice).
 */
function makeHost() {
  const listeners = new Map();
  const offs = [];
  const commands = [];
  const effects = [];
  const ctx = {
    logger: { warn() {}, info() {}, error() {} },
    tools: {
      guard() {
        throw new Error('protocol-router must NOT register through tools.guard: the controller owns that seam');
      }
    },
    commands: {
      register(definition) {
        commands.push(definition);
        return () => {
          const at = commands.indexOf(definition);
          if (at >= 0) commands.splice(at, 1);
        };
      }
    },
    effect(execute) {
      // Real cordis: run NOW, keep the RETURNED function as the disposer.
      const result = execute();
      if (typeof result === 'function') effects.push(result);
      return result;
    },
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
      const off = () => {
        const list = listeners.get(type) || [];
        const at = list.indexOf(fn);
        if (at >= 0) list.splice(at, 1);
      };
      offs.push(off);
      return off;
    }
  };
  return {
    ctx,
    listeners,
    commands,
    effects,
    count: (type) => (listeners.get(type) || []).length,
    /**
     * Drive a waterfall exactly like cordis: the FIRST listener runs first and
     * its `next()` runs the rest, ending at `terminal`.
     */
    async waterfall(type, payload, terminal) {
      const fns = [...(listeners.get(type) || [])];
      let i = 0;
      const next = async () => (i < fns.length ? fns[i++](payload, next) : terminal());
      return next();
    },
    async emit(type, ...args) {
      for (const fn of [...(listeners.get(type) || [])]) await fn(...args);
    },
    dispose() {
      for (const fn of [...offs].reverse()) fn();
    }
  };
}

/** Run one `agent/pre-step` and return the decision the host would act on. */
async function runPreStep(host, { agent, messages, turn = 1, step = 1, downstream = null }) {
  const payload = { agent, messages, turn, step, signal: new AbortController().signal };
  return host.waterfall('agent/pre-step', payload, async () => (
    downstream || { kind: 'enter', messages: [...messages] }
  ));
}

async function feedToolResult(host, { agent, name, result, args = {} }) {
  await host.emit('tools/result', { name, callId: `call-${name}`, arguments: args, agent }, result);
}

async function stopTurn(host, agent, turn = 1) {
  await host.emit('agent/turn-stopping', { agent, turn, signal: new AbortController().signal });
}

function routerFor(host, options = {}) {
  requireModule();
  return pr.protocolRouter(host.ctx, { workspaceRoot: process.cwd(), ...options });
}

// ─────────────────────────────────────────────────────── A. exported surface

test('the exported constants pin the two safety limits', () => {
  requireModule();
  assert.equal(pr.MAX_STEERS_PER_TURN, 2, 'the stop guard is bounded at 2 steers per turn');
  assert.deepEqual(pr.PROTOCOL_SOURCE, { kind: 'protocol-router' }, 'the injected source kind is stable');
  assert.ok(Array.isArray(pr.INTENTS), 'INTENTS must be exported so a caller can enumerate them');
  assert.equal(pr.INTENTS.length, 6, `expected six intents, got ${pr.INTENTS.join(',')}`);
});

test('the factory returns the documented surface and registers the two seams', () => {
  requireModule();
  const host = makeHost();
  const router = routerFor(host);

  assert.equal(typeof router.dispose, 'function', 'dispose must be a function');
  assert.equal(typeof router.classify, 'function', 'classify must be a function');
  assert.equal(typeof router.snapshot, 'function', 'snapshot must be a function');
  assert.equal(typeof router.checkWrite, 'function', 'checkWrite must be a function for the controller to call');

  assert.ok(host.count('agent/pre-step') > 0, 'the directive must be injected through agent/pre-step');
  assert.ok(host.count('agent/turn-stopping') > 0, 'the stop guard must listen on agent/turn-stopping');
  assert.ok(host.count('tools/result') > 0, 'todo/question state only exists if tools/result is observed');

  // Nothing may go through the controller's seam.
  assert.doesNotThrow(() => router.dispose());
});

test('dispose() removes every listener it registered', () => {
  requireModule();
  const host = makeHost();
  const router = routerFor(host);
  assert.ok(host.count('agent/pre-step') > 0, 'precondition: subscribed');

  router.dispose();
  assert.equal(host.count('agent/pre-step'), 0, 'dispose must unsubscribe from agent/pre-step');
  assert.equal(host.count('agent/turn-stopping'), 0, 'dispose must unsubscribe from agent/turn-stopping');
  assert.equal(host.count('tools/result'), 0, 'dispose must unsubscribe from tools/result');
});

// ────────────────────────────────────────────────── B. classifyIntent (6 intents)

const INTENT_PROMPTS = {
  TRIVIAL_QA: [
    'status sekarang gimana?',
    'what is the current model route?',
    'berapa sisa kuota hari ini?',
    'ok makasih'
  ],
  BUGFIX: [
    'Kenapa build gagal dengan error TS2304?',
    'fix the crash in the parser, stacktrace attached',
    'tes gagal terus, tolong perbaiki',
    'server error 500 after the refactor, ada bug di sana'
  ],
  UI_OR_REDESIGN: [
    'redesign halaman landing, tampilannya terlalu ramai',
    'buatkan hero section dengan svg dan css grid',
    'the ui layout is a mess on mobile',
    'desain ulang dashboard, warnanya norak'
  ],
  FULLSTACK_BUILD: [
    'buatkan sistem booking tenis lengkap dengan prd',
    'bikin aplikasi kasir dari nol',
    'build a website for a resort from scratch',
    'implement the whole app end to end'
  ],
  BACKEND_FEATURE: [
    'tambahkan endpoint api untuk migration schema',
    'add a cron job and a sql migration',
    'write the auth database schema',
    'bikin endpoint api buat export csv' // 'bikin' alone must not outvote 2 backend nouns
  ],
  AUDIT_DEPLOY: [
    'audit keamanan dan cek kerentanan',
    'run a security audit before deploy',
    'siap rilis: build docker image lalu deploy',
    'deploy ke production dan cek kerentanan dulu'
  ]
};

for (const [intent, prompts] of Object.entries(INTENT_PROMPTS)) {
  test(`classifyIntent recognises ${intent} from ${prompts.length} realistic prompts`, () => {
    requireModule();
    for (const prompt of prompts) {
      assert.equal(pr.classifyIntent(prompt), intent, `"${prompt}" must classify as ${intent}`);
    }
  });
}

test('a build verb beats a question word', () => {
  requireModule();
  // A question form must not downgrade an explicit build request into TRIVIAL_QA:
  // that would be the "correct-looking" answer that costs the protocol entirely.
  assert.notEqual(
    pr.classifyIntent('Bisakah kamu buatkan landing page untuk resort?'),
    'TRIVIAL_QA',
    'an explicit build verb in a question must still route to a build intent'
  );
  assert.equal(
    pr.classifyIntent('Can you build the whole system for me?'),
    'FULLSTACK_BUILD',
    'a question word must not defeat "build" + "system"'
  );
});

test('a status question naming a build noun stays TRIVIAL_QA (zero tokens)', () => {
  requireModule();
  // "gimana status build terakhir?" mentions a build but is asking for status.
  // Without this rule every status poll would pay for a full protocol suffix.
  assert.equal(pr.classifyIntent('gimana status build terakhir?'), 'TRIVIAL_QA');
});

test('junk input is TRIVIAL_QA, never a crash', () => {
  requireModule();
  for (const value of [null, undefined, '', '   ', 42, {}, []]) {
    assert.equal(pr.classifyIntent(value), 'TRIVIAL_QA', `${JSON.stringify(value)} must be TRIVIAL_QA`);
  }
});

test('every returned intent is a member of INTENTS', () => {
  requireModule();
  const probes = [
    ...Object.values(INTENT_PROMPTS).flat(),
    'hello', 'ship it', 'tolong', '???'
  ];
  for (const probe of probes) {
    assert.ok(pr.INTENTS.includes(pr.classifyIntent(probe)), `"${probe}" returned an unknown intent`);
  }
});

// ────────────────────────── B2. X5/WP-A — intent-frame precision (T1, T2, T3)

/**
 * These tests exist because of a measured regression, not a hypothesis:
 *
 *   * `T1` — a benchmark session asked for a Markdown comparison table and got
 *     `BACKEND_FEATURE`, paying for the whole backend protocol on a `TRIVIAL_QA`
 *     turn (`ca312355` seq=1826, `3d41514e` seq=866).
 *   * `T2` — a pasted report that merely CONTAINED "gagal" inside a data block
 *     was classified `BUGFIX`, so every long paste got a diagnosis protocol.
 *   * `T3` — `<goal_round>` Round 1 arrives with `source.kind === "goal"`, which
 *     `isHumanMessage` rejects, so the first `/goal` turn got no directive.
 *
 * Each rule gets a POSITIVE and a NEGATIVE case. A one-sided rule is how the
 * first fix becomes the next false negative.
 */
test('T1 basis: a Markdown comparison table is not a DB schema (TRIVIAL_QA)', () => {
  requireModule();
  const prompts = [
    'jelaskan singkatnya gimana hasilnya dan buatkan tabel perbandingannya',
    'buatkan tabel ringkasan skor benchmark',
    'tolong bikin table perbandingan DS vs GLM',
    'kasih tabel hasil skor per paket',
    'buatkan tabel matriks rekap evaluasi'
  ];
  for (const prompt of prompts) {
    assert.equal(
      pr.classifyIntent(prompt),
      'TRIVIAL_QA',
      `"${prompt}" asks for a Markdown table, not a database migration`
    );
  }
});

test('T1 negative: a table WITH database context stays BACKEND_FEATURE', () => {
  requireModule();
  const prompts = [
    'buatkan tabel users dan bookings di database postgres',
    'buatkan tabel database untuk booking',
    'add a create table migration for the booking schema',
    'bikin tabel dengan foreign key ke tabel users',
    'alter table bookings tambah kolom status'
  ];
  for (const prompt of prompts) {
    assert.equal(
      pr.classifyIntent(prompt),
      'BACKEND_FEATURE',
      `"${prompt}" is real schema work and must keep the backend protocol`
    );
  }
});

test('T1 boundary: "tabel" alone is not a signal in either direction', () => {
  requireModule();
  // The word carries no intent by itself. Without DB context and without a
  // presentation word it must NOT create a backend task out of nothing.
  assert.notEqual(
    pr.classifyIntent('tolong rapikan tabel itu'),
    'BACKEND_FEATURE',
    'a bare "tabel" must not manufacture a backend task'
  );
  // ...and a presentation word must not suppress a real schema request either.
  assert.equal(
    pr.classifyIntent('buatkan tabel perbandingan di dalam database schema'),
    'BACKEND_FEATURE',
    'DB context must win over a presentation word'
  );
});

test('T2: a long pasted report does not inherit BUGFIX from quoted data', () => {
  requireModule();
  const pasted = [
    'cek hasil eksperimen aku ini, menurut kamu apakah ada yang bisa ditingkatkan dari setup kita?',
    '',
    '=== DATA TEMUAN ===',
    'P11 max_tokens 512 memotong output sehingga reasoning GLM gagal 13/24 item di pass-1.',
    'stacktrace: Error: boom at parser.js:3',
    'crash terjadi saat exception dilempar tanpa handler.',
    '=== END DATA ===',
    '',
    'tolong evaluasi arsitektur dan rekomendasikan perbaikan konkret'
  ].join('\n');
  assert.ok(pasted.length > 320, `the fixture must exceed the 320-char frame (${pasted.length})`);
  const intent = pr.classifyIntent(pasted);
  assert.notEqual(intent, 'BUGFIX', `a quoted failure is data, not a diagnosis request (got ${intent})`);
});

test('T1 boundary: the DDL verb branch cannot manufacture backend work', () => {
  requireModule();
  // `DB_TABLE_DDL_RE` is the branch that admits "buatkan tabel booking" with no
  // other schema word. Its failure mode is over-admission, so the negative side
  // is pinned here: a table being DESCRIBED, shown, or complained about is not
  // a request to create one.
  const notBackend = [
    'tolong rapikan tabel itu',
    'show me the tabel',
    'tabel ini jelek sekali',
    'to table a debate',
    // NOTE: "tables in postgres" is deliberately NOT here — `postgres` is
    // itself a BACKEND_TOKEN, so that message IS backend work by the older,
    // independent rule. Listing it would have asserted the wrong behaviour.
    'the tables look misaligned in the report'
  ];
  for (const prompt of notBackend) {
    assert.notEqual(pr.classifyIntent(prompt), 'BACKEND_FEATURE',
      `"${prompt}" describes a table, it does not request schema work`);
  }
  // The positive side of the same branch.
  for (const prompt of ['buatkan tabel users', 'buat tabel-tabel baru di database']) {
    assert.equal(pr.classifyIntent(prompt), 'BACKEND_FEATURE',
      `"${prompt}" is a create request and needs the backend protocol`);
  }
});

test('T1 boundary: the schema-context window is 40 characters, exactly', () => {
  requireModule();
  // Without this, `DB_TABLE_CONTEXT_WINDOW` could be mutated to 4, 400, or
  // Infinity and every other test would still pass: a value of 400 re-creates
  // the original false positive slower, and a value of 4 turns the whole rule
  // off. The probe uses `kolom`, which is a schema word but NOT a
  // BACKEND_TOKEN, so nothing else can mask the measurement.
  //
  // "tabel " is 6 characters, so the measured window edge sits at gap 34:
  // 6 + 34 = 40 characters between the start of the noun and the context word.
  assert.equal(pr.classifyIntent(`tabel ${'x'.repeat(34)} kolom`), 'BACKEND_FEATURE',
    'a schema word exactly at the window edge must count');
  assert.equal(pr.classifyIntent(`tabel ${'x'.repeat(35)} kolom`), 'TRIVIAL_QA',
    'a schema word one character past the edge must NOT count (window is bounded, not unbounded)');
});

test('T1 boundary: the presentation window is 40 characters, exactly', () => {
  requireModule();
  // The other half of the window pin. `DB_TABLE_PRESENTATION_WINDOW` decides how
  // far AFTER the noun a presentation qualifier still vetoes the DDL branch; a
  // mutant that widened it to 400 would silently re-create the T1 false
  // positive for any "buatkan tabel ... perbandingan" separated by filler.
  assert.equal(pr.classifyIntent(`buatkan tabel ${'y'.repeat(20)} perbandingan`), 'TRIVIAL_QA',
    'a presentation qualifier inside the window must veto the DDL branch');
  assert.equal(pr.classifyIntent(`buatkan tabel ${'y'.repeat(60)} perbandingan`), 'BACKEND_FEATURE',
    'a presentation qualifier past the window must NOT veto it (window is bounded)');
});

test('T2 boundary: the frame edge budget is 200 characters, exactly', () => {
  requireModule();
  // A mutant that widened `INTENT_FRAME_EDGE` to 1000 kept every other test
  // green: the signals in the existing fixtures all sat within 200 chars of an
  // edge, so a wider frame caught the same words. This fixture puts a BACKEND
  // signal 590 characters in — invisible to a 200-char edge, visible to a
  // 1000-char one — and moves the human's real request to the tail.
  const nested = `halo ${'z'.repeat(590)} buatkan endpoint api ${'y'.repeat(1000)} apa pendapatmu`;
  assert.ok(nested.length > 800, 'fixture must be long enough for the edge to matter');
  assert.equal(pr.classifyIntent(nested), 'TRIVIAL_QA',
    'a signal beyond the 200-char edge must NOT be seen (the frame is bounded, not "the whole middle")');
});

test('T2 boundary: the frame span is 320 characters, exactly', () => {
  requireModule();
  // And the span itself: `INTENT_FRAME_SPAN` gates the dangling-fence rule, so a
  // mutant of 10 vs 320 flips whether a SHORT message keeps its own fence tail.
  // 322 chars is above the span; 60 chars is below it.
  // Two fixtures, and the difference between them IS the span:
  //   * long: the human's own words are benign, and every BUGFIX word sits
  //     inside the dangling fence tail -> above the span, the tail is data;
  //   * short: the same shape, but the whole message is below the span -> the
  //     tail is treated as the human's own words and the message stays BUGFIX.
  //
  // The first draft of this test used `kenapa gagal?` as the preamble, which is
  // itself a BUGFIX signal, so it asserted BUGFIX on both sides and pinned
  // nothing. A fixture whose HEAD already carries the signal cannot test the
  // TAIL.
  const longTail = `tolong review arsitektur ini ${'z'.repeat(300)} \`\`\`js crash error gagal stacktrace`;
  assert.ok(longTail.length > 330, `fixture must sit clearly above the span (${longTail.length})`);
  assert.notEqual(pr.classifyIntent(longTail), 'BUGFIX',
    'above the span, a dangling fence tail is data');

  const shortTail = 'tolong review \`\`\`js crash error';
  assert.ok(shortTail.length < 320, 'the short fixture must sit below the span');
  assert.equal(pr.classifyIntent(shortTail), 'BUGFIX',
    'below the span, a dangling fence tail is the human\'s own words');
});

// ───────────────── X5/Gate-2 — defects found by the cross-family reviewer ────

test('SECURITY: stripNonIntentBlocks stays linear on a line of "=" characters', () => {
  requireModule();
  // The pre-fix regex `={3,}[^\n]*={3,}` was CUBIC here. Measured before the
  // rewrite: 100 chars = 12 ms, 400 = 100 ms, 800 = 803 ms, 1600 = 6.4 s. A
  // single pasted separator line would have stalled every turn, so this is a
  // availability bug, not a style nit.
  //
  // The budget below is deliberately loose (a 4,000-char line in under a
  // second): it must fail on cubic behaviour and must not flake on a slow CI
  // box. The pre-fix code needed ~100 s here; the linear scanner needs < 1 ms.
  for (const size of [1000, 2000, 4000]) {
    const started = Date.now();
    pr.stripNonIntentBlocks(`${'='.repeat(size)}x`);
    const elapsed = Date.now() - started;
    assert.ok(elapsed < 1000, `stripping ${size} "=" characters took ${elapsed}ms; must be linear`);
  }
});

test('SECURITY: quote markers pair from the top, not symmetrically from the end', () => {
  requireModule();
  // A mutant that paired the Nth marker with the (last-N)th still stripped
  // everything, because the whole span got blanked either way. The difference
  // only shows with FOUR markers and prose between the middle pair: pairing from
  // the top blanks both blocks; pairing from the ends blanks the entire message
  // including the human's own requests.
  const fourMarkers = [
    'tolong buatkan endpoint api',      // request 1 (must survive)
    '=== DATA A ===',
    'crash gagal error stacktrace',
    '=== END A ===',
    'tolong buatkan migration schema',  // request 2 (must survive)
    '=== DATA B ===',
    'null pointer exception panic',
    '=== END B ==='
  ].join('\n');
  assert.equal(pr.classifyIntent(fourMarkers), 'BACKEND_FEATURE',
    'both requests sit outside the marker blocks and must still vote');
  const stripped = pr.stripQuoteBlocks(fourMarkers);
  assert.match(stripped, /tolong buatkan endpoint api/, 'request 1 must survive stripping');
  assert.match(stripped, /tolong buatkan migration schema/, 'request 2 must survive stripping');
  assert.doesNotMatch(stripped, /crash gagal/, 'block A data must be gone');
  assert.doesNotMatch(stripped, /null pointer/, 'block B data must be gone');
});

test('SECURITY: a document qualifier between DDL verb and noun vetoes the match', () => {
  requireModule();
  // Reviewer finding: `DB_TABLE_DDL_RE` allows two words between verb and noun,
  // so "create a markdown table" was classified as a database task — the exact
  // false positive this work package removes, reintroduced through the branch
  // that exists to prevent false negatives.
  assert.equal(pr.classifyIntent('create a markdown table'), 'TRIVIAL_QA',
    '"create a markdown table" is a document, not DDL');
  assert.equal(pr.classifyIntent('buatkan tabel perbandingan'), 'TRIVIAL_QA',
    'a presentation qualifier in the gap must veto too');
  // ...and the veto must not swallow real DDL.
  assert.equal(pr.classifyIntent('create a table for bookings'), 'BACKEND_FEATURE',
    'a real create with no qualifier still needs the backend protocol');
});

test('SECURITY: schema context is never synthesised across the noun', () => {
  requireModule();
  // Reviewer finding: searching `${before} ${after}` joined the two sides and
  // turned "foreign tabel key" into "foreign  key", matching `foreign key`.
  assert.equal(pr.hasDbTableSignal('foreign tabel key'), false,
    'the gap must not be closed across the noun to manufacture "foreign key"');
  assert.equal(pr.hasDbTableSignal('tabel users dengan foreign key'), true,
    'real foreign-key context on one side still counts');
});

test('SECURITY: a Round 2 goal envelope cannot be rescued by quoted "Round: 1/" text', () => {
  requireModule();
  // Reviewer finding: the old `[\s\S]*?` between Objective and Round was
  // unanchored, so this input skipped the real `Round: 2/256` and matched the
  // quoted `Round: 1/256` in the body.
  const smuggled = '<goal_round>\nObjective: "buatkan api"\nRound: 2/256\n'
    + 'See Round: 1/256\n</goal_round>';
  assert.equal(pr.goalRoundObjective(smuggled), null,
    'the FIRST Round: after the objective decides, and it is not round 1');
  assert.equal(pr.isHumanMessage({
    id: 'm-smuggle', role: 'user', source: { kind: 'goal', round: 2 },
    content: [{ type: 'text', text: smuggled }]
  }), false, 'and such a message must not be treated as human input');
});

test('T2 boundary: a fenced block is stripped even with no other structure', () => {
  requireModule();
  // Without this, dropping `.replace(FENCE_BLOCK_RE, ' ')` entirely still left
  // every test green, because the `===` fixtures happened to carry the signal.
  const fenced = ['halo tolong review ini', '```', 'crash gagal error stacktrace', '```', 'apa rekomendasimu?'].join('\n');
  assert.ok(fenced.length < 320, 'fixture stays under the frame span so no edge trimming happens');
  assert.notEqual(pr.classifyIntent(fenced), 'BUGFIX',
    'a fenced block must not contribute BUGFIX signals');
});

test('T2 boundary: a dangling code fence is data only on a long message', () => {
  requireModule();
  // Long message whose fence never closes: the quoted body is DATA, so it must
  // not vote. Below the frame span the opposite is true — a two-line bug report
  // that happens to open a fence is still the human's own words, and stripping
  // it there would trade a false positive for a false negative.
  const longUnclosed = `tolong review\n\`\`\`js\nconst x = 1;\n${'gagal crash error\n'.repeat(30)}\napa rekomendasimu?`;
  assert.ok(longUnclosed.length > 320, 'fixture must exceed the frame span');
  assert.notEqual(pr.classifyIntent(longUnclosed), 'BUGFIX',
    'quoted code inside a dangling fence must not create a diagnosis request');

  assert.equal(pr.classifyIntent('kenapa gagal? \`\`\`js'), 'BUGFIX',
    'a SHORT message keeps its own words even with a dangling fence');
});

test('T2 negative: a genuine bug report with a stacktrace is still BUGFIX', () => {
  requireModule();
  const reports = [
    'kenapa build gagal, ini stacktrace-nya: TypeError at line 3',
    'server ini crash terus, tolong perbaiki',
    'tes gagal dengan error TS2304 setelah refactor',
    'ada bug di parser, reproduce: node x.mjs lalu panic'
  ];
  for (const report of reports) {
    assert.equal(pr.classifyIntent(report), 'BUGFIX', `"${report}" is a real bug report`);
  }
});

test('T2 boundary: the intent frame is a bounded prefix/suffix of the paste', () => {
  requireModule();
  requireModule();
  assert.equal(typeof pr.extractIntentFrame, 'function', 'extractIntentFrame must be exported for the tests');

  // Short text is returned whole: no truncation, no block stripping surprises.
  const short = 'kenapa build gagal?';
  assert.equal(pr.extractIntentFrame(short), short, 'short text must pass through unchanged');

  // A huge paste must be bounded by the 200 + 200 edge budget, never the whole text.
  const filler = 'lorem ipsum dolor sit amet '.repeat(400);
  const huge = `halo, cek ini\n=== D ===\n${filler}\n=== E ===\napa rekomendasimu?`;
  const frame = pr.extractIntentFrame(huge);
  assert.ok(frame.length <= 400, `the frame must be <= 400 chars, got ${frame.length}`);
  assert.match(frame, /halo, cek ini/, 'the opening instruction must survive');
  assert.match(frame, /apa rekomendasimu\?/, 'the closing instruction must survive');
  assert.doesNotMatch(frame, /=== D ===/, 'quoted data blocks must be stripped before framing');

  // No overlap: the frame may never be LONGER than its input, because a frame
  // that duplicates characters can double-count a signal word. Found by probing
  // 321-400 char inputs, where `200 + ' ' + 200` re-emitted the middle.
  for (const size of [100, 320, 321, 400, 401, 5000]) {
    const filler2 = 'A'.repeat(size);
    const out = pr.extractIntentFrame(filler2);
    assert.ok(out.length <= Math.max(size, 401), `frame ${out.length} must not exceed input ${size} + budget`);
    if (size <= 401) assert.equal(out.length, size, `a ${size}-char text must be returned whole, not re-emitted`);
  }
});

test('T3: a Round 1 <goal_round> message is human and injects its protocol once', async () => {
  requireModule();
  const host = makeHost();
  routerFor(host);
  const agent = makeRootAgent();

  const goalMessage = {
    id: 'msg-goal-round-1',
    role: 'user',
    // The live host tags this "goal", NOT "user": quoted from session
    // a6763e44 seq=14 (`source: {kind: "goal", round: 1}`).
    source: { kind: 'goal', goalId: 'goal-x5', revision: 1, round: 1 },
    content: [{
      type: 'text',
      text: '<goal_round>\nObjective: "buatkan tabel users dan bookings di database postgres"\n'
        + 'Round: 1/256\n\nContinue working toward the objective in this same session.\n</goal_round>'
    }]
  };

  assert.equal(pr.isHumanMessage(goalMessage), true, 'a Round 1 goal_round must be treated as the human turn');

  const downstream = { kind: 'enter', messages: [goalMessage] };
  const decision = await runPreStep(host, { agent, messages: [goalMessage], downstream });
  assert.notEqual(decision, downstream, 'the Round 1 objective must actually get a directive');
  assert.equal(decision.messages.length, 2, 'exactly one directive is appended');
  const text = decision.messages[1].content.map((block) => block.text).join(' ');
  assert.match(text, /BACKEND_FEATURE/, 'the OBJECTIVE is classified, not the boilerplate wrapper');

  // ...and it must not be injected a second time for the same message.
  const again = await runPreStep(host, { agent, messages: [goalMessage], downstream });
  assert.equal(again, downstream, 'the same goal_round must not inject twice (lastInjectedKey)');
});

test('T3 negative: Round 2+ <goal_round> never re-injects the directive', async () => {
  requireModule();
  const host = makeHost();
  routerFor(host);
  const agent = makeRootAgent();

  const round2 = {
    id: 'msg-goal-round-2',
    role: 'user',
    source: { kind: 'goal', goalId: 'goal-x5', revision: 2, round: 2 },
    content: [{
      type: 'text',
      text: '<goal_round>\nObjective: "buatkan tabel users dan bookings di database postgres"\n'
        + 'Round: 2/256\n\nContinue working toward the objective in this same session.\n</goal_round>'
    }]
  };

  assert.equal(pr.isHumanMessage(round2), false, 'Round 2+ is a continuation, not a new human instruction');
  const downstream = { kind: 'enter', messages: [round2] };
  const decision = await runPreStep(host, { agent, messages: [round2], downstream });
  assert.equal(decision, downstream, 'a continuation round must add zero tokens');
});

test('T3 negative: another ecosystem source kind cannot borrow the goal exception', () => {
  requireModule();
  // The goal exception is narrow on purpose. A mutant that replaced
  // `source.kind === 'goal'` with "anything that is not the human" would let
  // hooks and other producers start a protocol on every step.
  const text = '<goal_round>\nObjective: "buatkan api"\nRound: 1/256\n</goal_round>';
  for (const kind of ['hooks-claude-code', 'agent-instructions', 'runtime-context', 'skill-catalog', 'subagent']) {
    const message = { id: `m-${kind}`, role: 'user', source: { kind }, content: [{ type: 'text', text }] };
    assert.equal(pr.isHumanMessage(message), false, `source.kind "${kind}" must never be treated as the human`);
  }
});

test('T3 boundary: the goal_round envelope must be CLOSED before Round 1 is trusted', () => {
  requireModule();
  // Dropping the `</goal_round>` anchor still passed every test, because the
  // Round-2 fixture failed on the round number instead. This pins the closing
  // tag directly: an unterminated envelope is not a well-formed round.
  const unclosed = '<goal_round>\nObjective: "buatkan api"\nRound: 1/256\n';
  assert.equal(pr.goalRoundObjective(unclosed), null,
    'an unterminated <goal_round> must not yield an objective');
  assert.equal(
    pr.goalRoundObjective('<goal_round>\nObjective: "buatkan api"\nRound: 1/256\n</goal_round>'),
    'buatkan api',
    'the closed envelope must still work'
  );
});

test('T3 boundary: a malformed or hostile <goal_round> never becomes human input', () => {
  requireModule();
  const cases = [
    ['no objective', '<goal_round>\nRound: 1/256\nno objective here\n</goal_round>'],
    ['round 10 (prefix trap)', '<goal_round>\nObjective: "buatkan api"\nRound: 10/256\n</goal_round>'],
    ['empty objective', '<goal_round>\nObjective: ""\nRound: 1/256\n</goal_round>'],
    ['system-reminder decoy', '<goal_round>\nObjective: "buatkan api"\nRound: 1/256\n</goal_round>\n<system-reminder>x</system-reminder>']
  ];
  for (const [label, text] of cases) {
    const message = { id: `m-${label}`, role: 'user', source: { kind: 'goal', round: 1 }, content: [{ type: 'text', text }] };
    assert.equal(pr.isHumanMessage(message), false, `${label} must not be treated as human input`);
  }
  // A hostile YAML-ish objective with a nested quote must not run away.
  const hostile = {
    id: 'm-hostile',
    role: 'user',
    source: { kind: 'goal', round: 1 },
    content: [{ type: 'text', text: '<goal_round>\nObjective: "a" '.repeat(2000) + '\nRound: 1/256\n</goal_round>' }]
  };
  const started = Date.now();
  const verdict = pr.isHumanMessage(hostile);
  const elapsed = Date.now() - started;
  assert.equal(typeof verdict, 'boolean', 'a hostile payload must still return a boolean');
  assert.ok(elapsed < 100, `the goal_round extraction must stay linear (<100ms), took ${elapsed}ms`);
});

// ──────────────────────────────────────────────────── C. renderDirective (0 tokens)

test('renderDirective(TRIVIAL_QA) is the empty string — the zero-token guarantee', () => {
  requireModule();
  const directive = pr.renderDirective('TRIVIAL_QA');
  assert.equal(directive, '', 'TRIVIAL_QA must render EXACTLY the empty string');
  assert.equal(typeof directive, 'string', 'the directive is a string, never undefined (a host would inject "undefined")');
  assert.equal(directive.length, 0);
});

test('every other intent renders a non-empty directive naming its skill', () => {
  requireModule();
  const expected = {
    BUGFIX: [/diagnosing-bugs/, /tdd/],
    UI_OR_REDESIGN: [/ui-craft/, /better-ui/],
    FULLSTACK_BUILD: [/prompt-to-spec/],
    BACKEND_FEATURE: [/ship-protocol/, /codebase-design/],
    AUDIT_DEPLOY: [/security-audit/]
  };
  for (const [intent, patterns] of Object.entries(expected)) {
    const text = pr.renderDirective(intent);
    assert.ok(text.length > 0, `${intent} must render a directive`);
    for (const pattern of patterns) {
      assert.match(text, pattern, `${intent} must name the skill ${pattern}`);
    }
    const words = text.trim().split(/\s+/).length;
    assert.ok(words <= 110, `${intent} directive is ${words} words; it is injected into every turn, keep it tight`);
  }
});

test('an unknown intent renders nothing rather than a guess', () => {
  requireModule();
  assert.equal(pr.renderDirective('NOT_AN_INTENT'), '', 'an unknown intent must not inject text');
  assert.equal(pr.renderDirective(null), '');
});

// ───────────────────────────────────────── D. agent/pre-step: cache-safe injection

test('a subagent never inherits the parent protocol', async () => {
  requireModule();
  const host = makeHost();
  routerFor(host);
  const child = makeChildAgent();
  const message = humanMessage('buatkan sistem booking tenis lengkap dengan prd');
  const downstream = { kind: 'enter', messages: [message] };

  const decision = await runPreStep(host, { agent: child, messages: [message], downstream });
  assert.equal(decision, downstream, 'a subagent step must return next() untouched, by identity');
  assert.equal(decision.messages.length, 1);
});

test('decoys are not human messages: system-reminder, runtime context, injected directive', async () => {
  requireModule();
  const host = makeHost();
  routerFor(host);
  const agent = makeRootAgent();

  const decoys = [
    ['system-reminder', { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '<system-reminder>\nCurrent todo list: 3 items\n</system-reminder>' }] }],
    ['runtime context', { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Current runtime context. This snapshot supersedes earlier ones.' }] }],
    ['an injected directive', { role: 'user', source: { kind: 'protocol-router' }, content: [{ type: 'text', text: 'Protocol (FULLSTACK_BUILD): build in vertical slices.' }] }]
  ];

  for (const [label, message] of decoys) {
    const downstream = { kind: 'enter', messages: [message] };
    const decision = await runPreStep(host, { agent, messages: [message], downstream });
    assert.equal(decision, downstream, `${label} must not be treated as a human turn`);
  }
});

test('a real human message gets exactly ONE directive appended LAST (cache-safe)', async () => {
  requireModule();
  const host = makeHost();
  const router = routerFor(host);
  const agent = makeRootAgent();

  const human = humanMessage('buatkan sistem booking tenis lengkap dengan prd');
  // The host may already have appended context from another plugin. Ours must
  // land after it, so everything before the directive is byte-identical.
  const otherContext = { role: 'user', source: { kind: 'hooks-claude-code' }, content: [{ type: 'text', text: 'hook context' }] };
  const downstream = { kind: 'enter', messages: [human, otherContext], startsRequestSeries: true };

  const decision = await runPreStep(host, { agent, messages: [human], downstream });

  assert.equal(decision.kind, 'enter');
  assert.equal(decision.startsRequestSeries, true, 'downstream fields must be preserved');
  assert.equal(decision.messages.length, 3, 'exactly one message is added');

  // The cache-safety proof: the returned prefix is deep-equal to downstream's.
  assert.deepStrictEqual(
    decision.messages.slice(0, downstream.messages.length),
    downstream.messages,
    'the messages before the injected one must be IDENTICAL (prompt-cache prefix)'
  );

  const injected = decision.messages[2];
  assert.equal(injected.role, 'user', 'the directive is a user message, never a system prompt change');
  assert.deepEqual(injected.source, pr.PROTOCOL_SOURCE, 'the source kind marks it as ours');
  const text = injected.content.map((block) => block.text).join(' ');
  assert.match(text, /FULLSTACK_BUILD|vertical slice/i, 'the directive must carry the protocol for the intent');
  assert.equal(router.snapshot().roots[0].lastIntent, 'FULLSTACK_BUILD', 'the record carries the classified intent');
});

test('a TRIVIAL_QA human message adds no message at all', async () => {
  requireModule();
  const host = makeHost();
  routerFor(host);
  const agent = makeRootAgent();
  const human = humanMessage('status sekarang gimana?');
  const downstream = { kind: 'enter', messages: [human] };

  const decision = await runPreStep(host, { agent, messages: [human], downstream });
  assert.equal(decision, downstream, 'a status question must return next() untouched (zero tokens)');
});

test('pre-step respects downstream.kind !== enter', async () => {
  requireModule();
  const host = makeHost();
  routerFor(host);
  const agent = makeRootAgent();
  const human = humanMessage('buatkan sistem booking tenis lengkap dengan prd');
  const downstream = { kind: 'reject' };

  const decision = await runPreStep(host, { agent, messages: [human], downstream });
  assert.deepEqual(decision, { kind: 'reject' }, 'a rejected step must never gain a directive');
  assert.equal(decision.messages, undefined);
});

test('the same human message is not injected twice within a turn', async () => {
  requireModule();
  const host = makeHost();
  routerFor(host);
  const agent = makeRootAgent();
  const human = humanMessage('buatkan sistem booking tenis lengkap dengan prd');
  const downstream = { kind: 'enter', messages: [human] };

  const first = await runPreStep(host, { agent, messages: [human], downstream });
  const second = await runPreStep(host, { agent, messages: [human], downstream });

  assert.equal(first.messages.length, 2, 'the first step injects');
  assert.equal(second, downstream, 'a re-delivered human message must not double the directive');
});

// ────────────────────────────────────────────────────────── E. readiness gate

test('evaluateReadiness: application paths are gated, everything else is free', () => {
  requireModule();
  const empty = new Map();
  empty.set('root-a', { askedUserOrHasSpec: false, gateFired: false });

  assert.equal(
    pr.evaluateReadiness({ rootSessionId: 'root-a', path: 'src/App.tsx', state: empty }),
    READINESS_EXPECTED,
    'the refusal text is a spec string and must match verbatim'
  );
  assert.ok(pr.evaluateReadiness({ rootSessionId: 'root-a', path: 'app/page.tsx', state: empty }));

  // The escape hatches: these must NEVER block, or the agent deadlocks.
  for (const path of [
    'docs/spec/ACTIVE-SPEC.md', 'docs/spec/notes.md', 'design-system/tokens.json',
    'tests/app.test.ts', 'README.md', 'package.json', 'src', 'vite.config.ts'
  ]) {
    assert.equal(
      pr.evaluateReadiness({ rootSessionId: 'root-a', path, state: empty }),
      undefined,
      `${path} must always be writable`
    );
  }
});

test('evaluateReadiness: satisfied or already-fired never refuses', () => {
  requireModule();
  const satisfied = new Map();
  satisfied.set('root-b', { askedUserOrHasSpec: true, gateFired: false });
  assert.equal(pr.evaluateReadiness({ rootSessionId: 'root-b', path: 'src/App.tsx', state: satisfied }), undefined);

  const fired = new Map();
  fired.set('root-c', { askedUserOrHasSpec: false, gateFired: true });
  assert.equal(
    pr.evaluateReadiness({ rootSessionId: 'root-c', path: 'src/App.tsx', state: fired }),
    undefined,
    'the gate fires at most once; a second refusal is how a turn is wasted'
  );

  // Fail-closed on an unknown session: no record means Stage 0 never happened.
  assert.equal(pr.evaluateReadiness({ rootSessionId: 'unknown', path: 'src/x.ts', state: satisfied }), READINESS_EXPECTED);
  assert.equal(pr.evaluateReadiness({ rootSessionId: 'root-a', path: 'src/x.ts' }), READINESS_EXPECTED);
});

test('isApplicationPath accepts absolute and nested paths, rejects allowlisted dirs', () => {
  requireModule();
  assert.equal(pr.isApplicationPath('/home/someone/proj/src/App.tsx'), true);
  assert.equal(pr.isApplicationPath('./src/App.tsx'), true);
  assert.equal(pr.isApplicationPath('app/page.tsx'), true);
  assert.equal(pr.isApplicationPath('docs/spec/src/example.md'), false, 'an allowlisted dir wins over a later src/ segment');
  assert.equal(pr.isApplicationPath('tests/src/helper.ts'), false);
  assert.equal(pr.isApplicationPath(''), false);
  assert.equal(pr.isApplicationPath(null), false);
});

test('checkWrite blocks a src/ write before Stage 0, with the verbatim text', () => {
  requireModule();
  const host = makeHost();
  const router = routerFor(host, { workspaceRoot: mkdtempSync(join(tmpdir(), 'wp3-nowrite-')) });
  const agent = makeRootAgent();

  const refusal = router.checkWrite({
    agent,
    exec: { name: 'write', arguments: { file_path: 'src/App.tsx' }, agent }
  });
  assert.equal(refusal, READINESS_EXPECTED, 'the refusal must be the exact actionable text');
  assert.equal(router.snapshot().roots[0].gateReason, 'readinessGate', 'the reason must be recorded');
});

test('checkWrite allows src/ after ask_user_question was called', async () => {
  requireModule();
  const host = makeHost();
  const router = routerFor(host, { workspaceRoot: mkdtempSync(join(tmpdir(), 'wp3-asked-')) });
  const agent = makeRootAgent();

  await feedToolResult(host, { agent, name: 'ask_user_question', result: { answers: [{ kind: 'other', text: 'dark, dense' }] } });

  assert.equal(
    router.checkWrite({ agent, exec: { name: 'edit', arguments: { file_path: 'src/App.tsx' }, agent } }),
    undefined,
    'asking the human satisfies Stage 0 for the root session'
  );
});

test('checkWrite allows src/ when docs/spec/ACTIVE-SPEC.md exists in the workspace', () => {
  requireModule();
  const workspaceRoot = mkdtempSync(join(tmpdir(), 'wp3-spec-'));
  try {
    mkdirSync(join(workspaceRoot, 'docs', 'spec'), { recursive: true });
    writeFileSync(join(workspaceRoot, 'docs', 'spec', 'ACTIVE-SPEC.md'), '# Active spec\n\nStage 0 done.\n');

    const host = makeHost();
    const router = routerFor(host, { workspaceRoot });
    const agent = makeRootAgent('root-spec');

    assert.equal(
      router.checkWrite({ agent, exec: { name: 'write', arguments: { file_path: 'src/App.tsx' }, agent } }),
      undefined,
      'an existing ACTIVE-SPEC.md is proof that Stage 0 already happened'
    );
  } finally {
    rmSync(workspaceRoot, { recursive: true, force: true });
  }
});

test('checkWrite allows the spec file itself, before the spec exists', () => {
  requireModule();
  const host = makeHost();
  const router = routerFor(host, { workspaceRoot: mkdtempSync(join(tmpdir(), 'wp3-selfspec-')) });
  const agent = makeRootAgent('root-selfspec');

  assert.equal(
    router.checkWrite({ agent, exec: { name: 'write', arguments: { file_path: 'docs/spec/ACTIVE-SPEC.md' }, agent } }),
    undefined,
    'writing the spec must never be gated, or the agent cannot satisfy the gate'
  );
  assert.equal(
    router.checkWrite({ agent, exec: { name: 'write', arguments: { file_path: 'design-system/tokens.json' }, agent } }),
    undefined
  );
});

test('checkWrite allows src/ with the explicit skip-grill phrase', async () => {
  requireModule();
  const host = makeHost();
  const router = routerFor(host, { workspaceRoot: mkdtempSync(join(tmpdir(), 'wp3-skip-')) });
  const agent = makeRootAgent('root-skip');
  const human = humanMessage('skip grill, langsung eksekusi tanpa tanya soal tema');

  await runPreStep(host, { agent, messages: [human], downstream: { kind: 'enter', messages: [human] } });

  assert.equal(
    router.checkWrite({ agent, exec: { name: 'write', arguments: { path: 'src/App.tsx' }, agent } }),
    undefined,
    'the user explicitly opting out must be honoured'
  );
});

test('checkWrite fires at most once per root session', () => {
  requireModule();
  const host = makeHost();
  const router = routerFor(host, { workspaceRoot: mkdtempSync(join(tmpdir(), 'wp3-once-')) });
  const agent = makeRootAgent('root-once');
  const exec = { name: 'write', arguments: { file_path: 'src/App.tsx' }, agent };

  assert.equal(router.checkWrite({ agent, exec }), READINESS_EXPECTED, 'the first write is refused');
  assert.equal(router.checkWrite({ agent, exec }), undefined, 'the second write must not be refused again');
  assert.equal(router.checkWrite({ agent, exec }), undefined, 'and never a third time');
});

test('checkWrite ignores non-write tools, unknown paths and junk execs', () => {
  requireModule();
  const host = makeHost();
  const router = routerFor(host, { workspaceRoot: mkdtempSync(join(tmpdir(), 'wp3-ignore-')) });
  const agent = makeRootAgent('root-ignore');

  assert.equal(router.checkWrite({ agent, exec: { name: 'read', arguments: { file_path: 'src/App.tsx' }, agent } }), undefined);
  assert.equal(router.checkWrite({ agent, exec: { name: 'bash', arguments: { command: 'echo hi' }, agent } }), undefined);
  assert.equal(router.checkWrite({ agent, exec: { name: 'write', arguments: {}, agent } }), undefined);
  assert.equal(router.checkWrite({}), undefined);
  assert.equal(router.checkWrite(), undefined);
  assert.doesNotThrow(() => router.checkWrite({ agent: null, exec: null }));
});

// ───────────────────────────────────────────────────────── F. bounded stop guard

test('the stop guard steers at most twice across five stops (no infinite loop)', async () => {
  requireModule();
  const host = makeHost();
  routerFor(host);
  const agent = makeRootAgent('root-stop');

  await feedToolResult(host, {
    agent,
    name: 'todo_write',
    result: { todos: [{ content: 'slice 1', status: 'in_progress' }, { content: 'slice 2', status: 'pending' }] }
  });

  for (let i = 0; i < 5; i += 1) await stopTurn(host, agent, 7);

  assert.equal(agent.steers.length, pr.MAX_STEERS_PER_TURN, `expected exactly ${pr.MAX_STEERS_PER_TURN} steers across five stops`);
  for (const steer of agent.steers) {
    assert.equal(steer.role, 'user', 'a steer is a user message');
    assert.deepEqual(steer.source, pr.PROTOCOL_SOURCE, 'the steer is marked with our source');
    assert.match(steer.content.map((block) => block.text).join(' '), /in_progress|continue|lanjut/i);
  }
});

test('no steer while a question is pending', async () => {
  requireModule();
  const host = makeHost();
  routerFor(host);
  const agent = makeRootAgent('root-wait');

  await feedToolResult(host, { agent, name: 'todo_write', result: { todos: [{ content: 'x', status: 'in_progress' }] } });
  await feedToolResult(host, { agent, name: 'ask_user_question', result: { answers: [] } });

  await stopTurn(host, agent, 3);
  assert.equal(agent.steers.length, 0, 'a stop after asking the human must be silent');
});

test('no steer when nothing is in progress', async () => {
  requireModule();
  const host = makeHost();
  routerFor(host);
  const agent = makeRootAgent('root-nothing');

  await feedToolResult(host, { agent, name: 'todo_write', result: { todos: [{ content: 'x', status: 'completed' }] } });
  await stopTurn(host, agent, 4);
  assert.equal(agent.steers.length, 0, 'a finished todo list must not be steered');

  // A session that never wrote a todo list is never steered at all.
  const quiet = makeRootAgent('root-quiet');
  await stopTurn(host, quiet, 4);
  assert.equal(quiet.steers.length, 0);
});

test('the steer counter resets on a new turn', async () => {
  requireModule();
  const host = makeHost();
  const router = routerFor(host);
  const agent = makeRootAgent('root-reset');

  await feedToolResult(host, { agent, name: 'todo_write', result: { todos: [{ content: 'x', status: 'in_progress' }] } });

  await stopTurn(host, agent, 1);
  await stopTurn(host, agent, 1);
  await stopTurn(host, agent, 1);
  assert.equal(agent.steers.length, 2, 'capped within turn 1');

  await stopTurn(host, agent, 2);
  assert.equal(agent.steers.length, 3, 'a new turn gets a fresh budget');

  const root = router.snapshot().roots.find((entry) => entry.rootSessionId === 'root-reset');
  assert.equal(root.turn, 2, 'the snapshot tracks the current turn');
  assert.equal(root.steers, 1, 'and the steer count within it');
});

test('a subagent turn is never steered by the parent protocol', async () => {
  requireModule();
  const host = makeHost();
  routerFor(host);
  const child = makeChildAgent('child-stop');

  await feedToolResult(host, { agent: child, name: 'todo_write', result: { todos: [{ content: 'x', status: 'in_progress' }] } });
  await stopTurn(host, child, 9);
  assert.equal(child.steers.length, 0, 'a child must not inherit the parent stop protocol');
});

test('a stop event with NO turn number still respects the cap', async () => {
  // Measured before this test existed: with `payload.turn === undefined`, a naive
  // `record.turn !== turn` comparison reset the counter on EVERY stop, so six
  // stop events produced six steers and the "infinite loop is impossible" claim
  // was false on that path. The host types say `turn` is present, but a guard
  // whose safety depends on a field the host MIGHT omit is not a guard.
  requireModule();
  const host = makeHost();
  routerFor(host);
  const agent = makeRootAgent('root-noturn');

  await feedToolResult(host, { agent, name: 'todo_write', result: { todos: [{ content: 'x', status: 'in_progress' }] } });

  for (let i = 0; i < 6; i += 1) {
    await host.emit('agent/turn-stopping', { agent, signal: new AbortController().signal });
  }
  assert.equal(agent.steers.length, pr.MAX_STEERS_PER_TURN, 'without a turn number the budget is session-wide, not per event');
});

test('an unreadable todo list never steers (fail quiet, not fail loud)', async () => {
  requireModule();
  const host = makeHost();
  routerFor(host);
  const agent = makeRootAgent('root-junk');

  await feedToolResult(host, { agent, name: 'todo_write', result: null, args: {} });
  await stopTurn(host, agent, 1);
  assert.equal(agent.steers.length, 0);

  // A malformed event must not throw into the host.
  await assert.doesNotReject(() => host.emit('tools/result', null, null));
  await assert.doesNotReject(() => host.emit('agent/turn-stopping', null));
});

// ─────────────────────────────────────────────────────────────── G. commands

test('the three protocol commands are registered with descriptions', () => {
  requireModule();
  const host = makeHost();
  routerFor(host);
  const names = host.commands.map((definition) => definition.name).sort();
  assert.deepEqual(names, ['grill', 'ship', 'spec'], `expected /grill /spec /ship, got ${names.join(',')}`);
  for (const definition of host.commands) {
    assert.equal(typeof definition.handler, 'function', `/${definition.name} needs a handler`);
    assert.ok(String(definition.description || '').length > 10, `/${definition.name} needs a real description`);
  }
});

/** Invoke one command definition the way the host would. */
function makeInvocation(rawInput) {
  const followups = [];
  const agent = {
    session: { id: 'root-cmd', header: { origin: 'user', parentSession: null } },
    options: { model: 'hive/deepseek-ai/deepseek-v4.1-flash-1017' },
    followup(message) { followups.push(message); return Promise.resolve(); },
    steer() {}
  };
  return {
    followups,
    invocation: { commandId: 'cmd-1', agent, rawInput, attachments: [], signal: new AbortController().signal }
  };
}

const COMMAND_EXPECTATIONS = {
  grill: [/ask_user_question/i, /ACTIVE-SPEC\.md/, /src\//, /do not|jangan/i],
  spec: [/ACTIVE-SPEC\.md/, /vertical slice/i, /architect/i],
  ship: [/Stage 0/, /spec/i, /slice/i, /oracle/i, /gate/i]
};

for (const [name, patterns] of Object.entries(COMMAND_EXPECTATIONS)) {
  test(`/${name} follows up with its locked instruction and returns success`, async () => {
    requireModule();
    const host = makeHost();
    routerFor(host);
    const definition = host.commands.find((entry) => entry.name === name);
    assert.ok(definition, `/${name} must be registered`);

    const { invocation, followups } = makeInvocation('a resort tennis booking site');
    const result = await definition.handler(invocation);

    assert.equal(result.kind, 'success', `/${name} must return {kind:'success'}`);
    assert.ok(String(result.text || '').length > 0, `/${name} must tell the human what it started`);
    assert.equal(followups.length, 1, `/${name} must feed the agent exactly one message`);

    const message = followups[0];
    assert.equal(message.role, 'user');
    assert.deepEqual(message.source, pr.PROTOCOL_SOURCE, `/${name} must mark its message source`);
    const text = message.content.map((block) => block.text).join(' ');
    assert.match(text, /resort tennis booking/i, `/${name} must carry the raw input`);
    for (const pattern of patterns) assert.match(text, pattern, `/${name} instruction must mention ${pattern}`);
  });
}

test('each command rejects empty input without touching the agent', async () => {
  requireModule();
  const host = makeHost();
  routerFor(host);

  for (const name of ['grill', 'spec', 'ship']) {
    const definition = host.commands.find((entry) => entry.name === name);
    for (const rawInput of ['', '   ', undefined]) {
      const { invocation, followups } = makeInvocation(rawInput);
      const result = await definition.handler(invocation);
      assert.equal(result.kind, 'error', `/${name} with ${JSON.stringify(rawInput)} must return {kind:'error'}`);
      assert.ok(String(result.text || '').length > 0, `/${name} must explain the usage`);
      assert.equal(followups.length, 0, `/${name} must not follow up on an invalid invocation`);
    }
  }
});

test('a command invoked without an agent returns an error, never throws', async () => {
  requireModule();
  const host = makeHost();
  routerFor(host);
  const definition = host.commands.find((entry) => entry.name === 'ship');
  const result = await definition.handler({ commandId: 'c', rawInput: 'x', attachments: [], signal: undefined });
  assert.equal(result.kind, 'error');
});

// ──────────────────────────────────────────────── H. installer: module + wiring

/**
 * Throwaway-copy install.
 *
 * `--apply` against `~/Projects/dsh-routingV2` is forbidden (the operator's live
 * plugin), so the copy is built under `v4/.tmp/` and the installer is pointed at
 * it. The copy starts WITHOUT the protocol step, otherwise the installer would
 * report "(already done)" and prove no anchor works.
 */
function copyPluginInputs(from, to) {
  const names = readdirSync(from, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((name) => {
      if (name.includes('.bak-')) return false;
      if (name === 'routing-state.json') return false;
      return name === 'index.js' || name === 'package.json' || name.endsWith('.mjs');
    })
    .sort();
  mkdirSync(to, { recursive: true });
  for (const name of names) cpSync(join(from, name), join(to, name));
  return names;
}

function runInstaller(dir, extraEnv = {}) {
  return spawnSync(process.execPath, [INSTALLER, '--apply'], {
    encoding: 'utf8',
    env: { ...process.env, ROUTING_PLUGIN_DIR: dir, ...extraEnv }
  });
}

test('the installer copies protocol-router.mjs and wires it idempotently', async () => {
  requireModule();
  assert.ok(existsSync(INSTALLER), `installer not found at ${INSTALLER}`);
  assert.ok(existsSync(SOURCE_PLUGIN), `plugin source not found at ${SOURCE_PLUGIN}`);

  const workdir = join(TMP_ROOT, `wp3-installer-${process.pid}`);
  const resolved = resolve(workdir);
  assert.ok(resolved.startsWith(join(TMP_ROOT) + '/'), 'refusing to clean a path outside v4/.tmp');

  const ledger = join(resolved, 'ledger.jsonl');
  try {
    copyPluginInputs(SOURCE_PLUGIN, resolved);

    // Construct the pre-state instead of asserting it.
    //
    // The copy carries whatever the REAL plugin carries. Before `--apply` ran,
    // that meant no wiring; afterwards it means the wiring is already there, and
    // an assertion would then fail for the wrong reason — "the product is
    // installed" reported as "the installer is broken". Stripping the wiring
    // lines makes the anchor get exercised identically in both worlds.
    // Strip the wiring as a BLOCK, not line by line.
    //
    // A naive `filter(line => !/protocolRouter/.test(line))` leaves the
    // continuation lines (`workspaceRoot: ...`, `});`) behind and produces a
    // syntax error — the test then fails with "Unexpected token ')'", which
    // looks like an installer bug instead of a test-harness bug. The regex
    // removes each statement together with its trailing comment banner, and the
    // `node --check` below proves the result still parses.
    // Strip ONLY the apply() wiring, not the `export { ... } from
    // './protocol-router.mjs'` block: the real plugin now has BOTH, and a
    // pattern that removed every mention of the name also removed the export
    // block, so the assertion below still found `protocolRouter` and failed.
    // Each statement is matched with its own trailing comment banner.
    const sourceText = readFileSync(join(resolved, 'index.js'), 'utf8');
    const stripped = sourceText
      .replace(/^import \{ protocolRouter \} from '\.\/protocol-router\.mjs';\n/m, '')
      .replace(/\n(?:[ \t]*\/\/[^\n]*\n)*[ \t]*const protocolRouterInstance = protocolRouter\(ctx, \{[\s\S]*?\n[ \t]*\}\);/, '')
      .replace(/\n(?:[ \t]*\/\/[^\n]*\n)*[ \t]*delegation\.setProtocolRouter\(protocolRouterInstance\);/, '')
      .replace(/\n(?:[ \t]*\/\/[^\n]*\n)*[ \t]*ctx\.effect\(\(\) => \(\) => protocolRouterInstance\.dispose\(\)\);/, '')
      .replace(/\n(?:[ \t]*\/\/[^\n]*\n)*[ \t]*\/\/[^\n]*protocol router[^\n]*\n/g, '\n');
    writeFileSync(join(resolved, 'index.js'), stripped);
    // Assert on the WIRING, not on the bare name: the installed plugin also
    // re-exports the module surface (`protocolRouter, classifyIntent, ...`),
    // which is a legitimate mention that has nothing to do with apply()
    // subscribing to the events. Checking the name alone made this test fail
    // once the re-export step landed.
    assert.ok(
      !/protocolRouter\(ctx,/.test(stripped) && !/setProtocolRouter\(protocolRouterInstance/.test(stripped),
      'the constructed pre-state must have no apply() wiring'
    );
    const syntax = spawnSync(process.execPath, ['--check', join(resolved, 'index.js')], { encoding: 'utf8' });
    assert.equal(syntax.status, 0,
      `the constructed pre-state must still parse (else the test proves nothing): ${syntax.stderr}`);

    const first = runInstaller(resolved, { ROUTING_GUARD_LEDGER: ledger });
    const firstOut = `${first.stdout || ''}${first.stderr || ''}`;
    assert.equal(first.status, 0, `installer failed:\n${firstOut}`);
    assert.match(firstOut, /ok\s+protocol router/, `installer must report the protocol step:\n${firstOut}`);

    const installed = join(resolved, 'index.js');
    const after = readFileSync(installed, 'utf8');
    assert.match(after, /import \{ protocolRouter \} from '\.\/protocol-router\.mjs';/, 'a local import is required to call it');
    assert.match(after, /protocolRouter\(ctx/, 'the step must call the factory inside apply()');
    assert.ok(existsSync(join(resolved, 'protocol-router.mjs')), 'the module must be copied to the target');

    // The patched plugin must actually load and subscribe.
    const mod = await import(pathToFileURL(installed).href);
    const host = makePluginHost();
    await mod.apply(host.ctx, { stateFile: null });
    assert.ok(host.count('agent/pre-step') > 0, 'the installed plugin must subscribe to agent/pre-step');
    assert.ok(host.count('agent/turn-stopping') > 0, 'the installed plugin must subscribe to agent/turn-stopping');
    const names = host.commands.map((definition) => definition.name);
    for (const name of ['grill', 'spec', 'ship']) {
      assert.ok(names.includes(name), `/${name} must be registered by the installed plugin`);
    }

    // Second run: nothing to do, and index.js is untouched.
    const second = runInstaller(resolved, { ROUTING_GUARD_LEDGER: ledger });
    const secondOut = `${second.stdout || ''}${second.stderr || ''}`;
    assert.equal(second.status, 2, `second run must exit 2 ("nothing to do"), got ${second.status}:\n${secondOut}`);
    assert.match(secondOut, /protocol router .*\(already done\)/, `second run must mark the step done:\n${secondOut}`);
    assert.equal(readFileSync(installed, 'utf8'), after, 'the second run must not rewrite index.js');
  } finally {
    rmSync(resolved, { recursive: true, force: true });
  }
});

/**
 * A host good enough to boot the INSTALLED plugin: it needs `tools.guard`,
 * `sessions`, the tui/command registries and a system-prompt section, because
 * `apply()` touches all of them.
 */
function makePluginHost() {
  const listeners = new Map();
  const commands = [];
  const effects = [];
  let guardFn = null;
  const ctx = {
    tools: { guard(fn) { guardFn = fn; return () => { guardFn = null; }; } },
    sessions: { get: () => undefined, list: () => [] },
    tuiCommandTrees: { register() {} },
    tuiDialogs: { register() {} },
    commands: { register(definition) { commands.push(definition); return () => {}; } },
    systemPrompt: { section() {} },
    logger: { warn() {}, info() {}, error() {} },
    effect(execute) {
      const result = execute();
      if (typeof result === 'function') effects.push(result);
      return result;
    },
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
      const off = () => {
        const list = listeners.get(type) || [];
        const at = list.indexOf(fn);
        if (at >= 0) list.splice(at, 1);
      };
      return off;
    }
  };
  return {
    ctx,
    commands,
    effects,
    get guard() { return guardFn; },
    count: (type) => (listeners.get(type) || []).length
  };
}

/**
 * The readiness gate must be reachable from the REAL guard chain.
 *
 * `protocol-router` deliberately does not register its own `tools.guard` — a
 * second owner of that seam is how a guard goes live twice. It exposes
 * `checkWrite` instead, and the controller calls it. That indirection had a
 * measured failure mode while this packet was being built: a block-scoped
 * router instance made `checkWrite` unreachable and the gate was INERT, with
 * every unit test still green because they all called `evaluateReadiness`
 * directly. These tests therefore go through `delegationController`, which is
 * the same entry point the host uses.
 */
import { delegationController } from '../v3/plugin/controller.mjs';
import { makeSessions, makeAgent, toolExec } from './harness.mjs';

function chainWith(router, { workspaceRoot = '/tmp/wp3-wired' } = {}) {
  let captured = null;
  const tools = { guard(fn) { captured = fn; return () => {}; } };
  const state = {
    getProfile: () => ({ id: 'default', maxActiveChildren: 2 }),
    delegation: 'auto',
    save() {}
  };
  delegationController(tools, makeSessions(), state, {
    statePath: null,
    pathEnforce: 'block',
    workspaceRoot,
    protocolRouter: router
  });
  if (typeof captured !== 'function') throw new Error('the controller did not register a guard');
  return captured;
}

test('the REAL chain refuses a src/ write through the router readiness gate', () => {
  // A router-shaped stub: the point under test is the WIRING, so the decision
  // is made explicit here and the router's own rules are covered above.
  const router = {
    checkWrite: ({ exec }) => (exec.name === 'write' && String(exec.arguments?.file_path || '').includes('/src/')
      ? 'READINESS_GATE_TRIPPED'
      : undefined)
  };
  const guard = chainWith(router);
  const agent = makeAgent({ sessionId: 'root-wired' });

  assert.equal(
    guard(toolExec({ agent, name: 'write', args: { file_path: '/tmp/wp3-wired/src/App.tsx' } })),
    'READINESS_GATE_TRIPPED',
    'a src/ write must be refused by the readiness gate once the router is wired'
  );
  assert.equal(
    guard(toolExec({ agent, name: 'write', args: { file_path: '/tmp/wp3-wired/docs/spec/ACTIVE-SPEC.md' } })),
    undefined,
    'the spec escape hatch must stay open, or the agent deadlocks'
  );
});

test('the REAL chain abstains when no router is installed', () => {
  const guard = chainWith(undefined);
  const agent = makeAgent({ sessionId: 'root-norouter' });
  assert.equal(
    guard(toolExec({ agent, name: 'write', args: { file_path: '/tmp/wp3-wired/src/App.tsx' } })),
    undefined,
    'an absent router must not break ordinary writes (older installations)'
  );
});

test('a throwing router cannot take the write tool down', () => {
  const router = { checkWrite() { throw new Error('router exploded'); } };
  const guard = chainWith(router);
  const agent = makeAgent({ sessionId: 'root-throwing' });
  assert.equal(
    guard(toolExec({ agent, name: 'write', args: { file_path: '/tmp/wp3-wired/src/App.tsx' } })),
    undefined,
    'a guard that throws is worse than a guard that abstains'
  );
});

test('the REAL router and the REAL chain agree end to end', async () => {
  const { protocolRouter } = await import('../v3/plugin/protocol-router.mjs');
  const handlers = new Map();
  const ctx = {
    on(event, fn) { handlers.set(event, fn); return () => handlers.delete(event); },
    commands: { register() { return () => {}; } },
    effect(fn) { return fn(); }
  };
  const router = protocolRouter(ctx, { workspaceRoot: '/tmp/wp3-e2e' });
  try {
    const guard = chainWith(router, { workspaceRoot: '/tmp/wp3-e2e' });
    const agent = makeAgent({ sessionId: 'root-e2e' });
    const refusal = guard(toolExec({
      agent, name: 'write', args: { file_path: '/tmp/wp3-e2e/src/components/Hero.tsx' }
    }));
    assert.ok(refusal, 'the real router must refuse a src/ write before Stage 0');
    assert.match(String(refusal), /Pre-Execution Readiness Gate/);

    // …and the same write is allowed once Stage 0 happened.
    const preStepped = handlers.get('agent/pre-step');
    if (preStepped) {
      await preStepped({
        agent,
        messages: [{ role: 'user', content: [{ type: 'text', text: 'ask me first' }], source: { kind: 'user' } }],
        turn: 1,
        signal: new AbortController().signal
      }, async () => ({ kind: 'enter', messages: [] }));
    }
    const after = guard(toolExec({
      agent, name: 'write', args: { file_path: '/tmp/wp3-e2e/src/components/Hero.tsx' }
    }));
    assert.equal(after, undefined, 'after a router-observed human turn the write must be allowed');
  } finally {
    router.dispose?.();
  }
});

/**
 * Late binding: the REAL apply() order must still produce a live gate.
 *
 * `apply()` constructs the controller first (it owns `tools.guard`) and the
 * router second (it owns `agent/pre-step`), so the router CANNOT be passed
 * through `delegationController`'s options — it does not exist yet. Without a
 * setter the gate would be permanently inert in the shipped plugin while every
 * test that constructs both objects up-front stayed green, which is precisely
 * the failure mode this packet already hit once.
 */
test('the gate works when the router is installed AFTER construction', async () => {
  const { protocolRouter } = await import('../v3/plugin/protocol-router.mjs');
  const handlers = new Map();
  const ctx = {
    on(event, fn) { handlers.set(event, fn); return () => handlers.delete(event); },
    commands: { register() { return () => {}; } },
    effect(fn) { return fn(); }
  };

  // 1. Build the controller the way apply() does: no router option.
  let captured = null;
  const tools = { guard(fn) { captured = fn; return () => {}; } };
  const state = {
    getProfile: () => ({ id: 'default', maxActiveChildren: 2 }),
    delegation: 'auto',
    save() {}
  };
  const controller = delegationController(tools, makeSessions(), state, {
    statePath: null, pathEnforce: 'block', workspaceRoot: '/tmp/wp3-late'
  });

  // 2. Before the router arrives the gate abstains (older installation).
  const agent = makeAgent({ sessionId: 'root-late' });
  const write = toolExec({
    agent, name: 'write', args: { file_path: '/tmp/wp3-late/src/App.tsx' }
  });
  assert.equal(captured(write), undefined, 'no router yet: ordinary writes still work');

  // 3. Now attach it, exactly as the installer does.
  const router = protocolRouter(ctx, { workspaceRoot: '/tmp/wp3-late' });
  try {
    controller.setProtocolRouter(router);
    const refusal = captured(write);
    assert.ok(refusal, 'after late binding the gate must actually fire');
    assert.match(String(refusal), /Pre-Execution Readiness Gate/);
  } finally {
    router.dispose?.();
    controller.dispose?.();
  }
});

test('setProtocolRouter refuses an object without checkWrite', () => {
  const tools = { guard() { return () => {}; } };
  const state = {
    getProfile: () => ({ id: 'default', maxActiveChildren: 2 }),
    delegation: 'auto',
    save() {}
  };
  const controller = delegationController(tools, makeSessions(), state, { statePath: null });
  assert.throws(() => controller.setProtocolRouter({ notAWriteCheck: true }), /checkWrite/);
  assert.doesNotThrow(() => controller.setProtocolRouter(null));
});
