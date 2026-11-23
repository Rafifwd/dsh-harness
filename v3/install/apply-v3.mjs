#!/usr/bin/env node
/**
 * Install the v3 guard modules into `dsh-routingV2`.
 *
 * ## Contract
 *
 *   (no flag)   dry-run: report what would change, write nothing
 *   --apply     perform the change
 *
 * Exit codes: 0 ok, 1 an anchor is missing (nothing written), 2 nothing to do.
 *
 * ## Idempotent per step, not as a whole
 *
 * An earlier version had a single "is this already wired?" guard at the top.
 * When a later step was added (the persistence re-exports), that guard declared
 * success and skipped it — the modules were on disk, `index.js` was not updated,
 * and twelve tests failed for a reason that looked like a code bug.
 *
 * Every step here checks only itself, so re-running on an older installation
 * UPGRADES it instead of silently doing nothing.
 */
import { readFileSync, writeFileSync, existsSync, copyFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const TARGET = process.env.ROUTING_PLUGIN_DIR || join(HERE, '..', '..', '..', 'dsh-routingV2');
const INDEX = join(TARGET, 'index.js');
const SOURCE = join(HERE, '..', 'plugin');

const apply = process.argv.includes('--apply');
const dryRun = !apply;

if (!existsSync(INDEX)) {
  console.error(`not found: ${INDEX}`);
  console.error('Set ROUTING_PLUGIN_DIR to the dsh-routingV2 directory.');
  process.exit(1);
}

// ---------------------------------------------------------------- module copy
// The script owns the module copies. Trusting a human to have run `cp` first
// silently installed a stale controller once already.
//
// Every module a copied module IMPORTS has to be listed here, not just the
// modules the installer wires into `index.js`. `controller.mjs` imports
// `repeat-guard.mjs`, so omitting it installed a controller whose import
// resolved to nothing: the plugin threw ERR_MODULE_NOT_FOUND at load and every
// guard was therefore absent, while the copy step truthfully reported success
// for the files it did know about.
const MODULES = [
  'family.mjs', 'review-gate.mjs', 'dispatch-guard.mjs',
  'path-guard.mjs', 'shell-parse.mjs', 'repeat-guard.mjs',
  'controller.mjs', 'persistence.mjs',
  // WP-3. Appended at the end, never inserted mid-list: the order above is the
  // order the copy report has always printed, and a human diffing two installs
  // should not see unrelated lines move.
  'protocol-router.mjs'
];

const missing = MODULES.filter((name) => !existsSync(join(SOURCE, name)));
if (missing.length) {
  console.error(`source modules missing in ${SOURCE}: ${missing.join(', ')}`);
  process.exit(1);
}

let copied = 0;
for (const name of MODULES) {
  const from = join(SOURCE, name);
  const to = join(TARGET, name);
  const after = readFileSync(from, 'utf8');
  const before = existsSync(to) ? readFileSync(to, 'utf8') : null;
  if (before === after) continue;
  if (!dryRun) copyFileSync(from, to);
  copied += 1;
  console.log(`  ${dryRun ? 'would copy' : 'copied    '} ${name}`);
}
if (!copied) console.log('  --  modules already up to date');

// ------------------------------------------------------------------ the edit
let src = readFileSync(INDEX, 'utf8');
const problems = [];
let changed = false;

/** Replace one occurrence, failing loudly if the anchor is absent or repeated. */
function swap(label, from, to) {
  const at = src.indexOf(from);
  if (at < 0) { problems.push(`${label}: anchor not found`); return; }
  if (src.indexOf(from, at + 1) >= 0) { problems.push(`${label}: anchor is ambiguous`); return; }
  src = src.slice(0, at) + to + src.slice(at + from.length);
  changed = true;
  console.log(`  ok  ${label}`);
}

/** Report a step as done if its marker is present, without touching anything. */
function already(label, marker) {
  if (!src.includes(marker)) return false;
  console.log(`  --  ${label} (already done)`);
  return true;
}

/** Replace a whole function body, given its opening line. */
function replaceFunction(label, signature, replacement, marker) {
  if (already(label, marker)) return;
  const start = src.indexOf(signature);
  if (start < 0) { problems.push(`${label}: signature not found`); return; }
  let depth = 0;
  let end = start;
  for (let i = src.indexOf('{', start); i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') { depth -= 1; if (depth === 0) { end = i + 1; break; } }
  }
  src = src.slice(0, start) + replacement + src.slice(end);
  changed = true;
  console.log(`  ok  ${label}`);
}

console.log(`\ntarget: ${INDEX}`);
console.log(dryRun ? 'mode: dry-run (no files written)' : 'mode: APPLY');
console.log('');

// 1. Imports.
if (!already('imports', "from './controller.mjs'")) {
  swap(
    'imports',
    'const runFile = promisify(execFile);',
    "const runFile = promisify(execFile);\n"
    + "import { family as v3Family } from './family.mjs';\n"
    + "import { selfReviewGuard as v3SelfReviewGuard } from './review-gate.mjs';\n"
    + "import { delegationController as v3DelegationController } from './controller.mjs';"
  );
}

// 2. family() delegates.
replaceFunction(
  'family()',
  'export function family(model) {',
  'export function family(model) {\n  return v3Family(model);\n}',
  'return v3Family(model);'
);

// 3. selfReviewGuard() delegates, forwarding options.
replaceFunction(
  'selfReviewGuard()',
  'export function selfReviewGuard(exec, liveReader) {',
  [
    'export function selfReviewGuard(exec, liveReader, options = {}) {',
    '  // v3: the decision lives in review-gate.mjs so it can be tested directly.',
    '  // `liveReader` may be the reader function or an already-resolved model id.',
    "  const resolved = typeof liveReader === 'function' ? liveReader() : liveReader;",
    '  const parentModel = resolveParentModel(() => resolved, exec?.agent?.options?.model);',
    '  return v3SelfReviewGuard(exec, parentModel, {',
    "    enforce: options.enforce || process.env.ROUTING_ENFORCE || 'block',",
    '    record: options.record',
    '  });',
    '}'
  ].join('\n'),
  'return v3SelfReviewGuard(exec, parentModel, {'
);

// 4. Controller delegates. The legacy implementation is kept, unused, as the
//    rollback path.
// 4. Controller delegates. Written so an OLDER wrapper is upgraded rather than
//    skipped: a previous release emitted one that forwarded only three options,
//    and a marker-based skip left `statePath` out forever.
const WRAPPER = [
  '//',
  '// Options are FORWARDED WHOLE, then the environment defaults are applied.',
  '//',
  '// This wrapper used to rebuild the object field by field, listing five keys.',
  '// Every option added to the controller afterwards (`repeatTracker` was the',
  '// first) was therefore silently dropped in the INSTALLED plugin while every',
  '// test passed against the workspace modules — a test double the copy happily',
  '// accepts and the real installation quietly discards. Measured: `repeatTracker`',
  '// reached `controller.mjs` and never reached the guard, so the P0 repeat guard',
  '// was inert in the only place it was supposed to run.',
  '//',
  '// Spreading first and only then filling defaults means a NEW option needs no',
  '// change here at all, which is the only version of this that stays correct.',
  'export function delegationController(tools, sessions, state = null, options = {}) {',
  '  return v3DelegationController(tools, sessions, state, {',
  '    ...options,',
  '    workspaceRoot: options.workspaceRoot || process.env.ROUTING_WORKSPACE_ROOT,',
  "    pathEnforce: options.pathEnforce || process.env.ROUTING_PATH_ENFORCE || 'warn',",
  "    enforce: options.enforce || process.env.ROUTING_ENFORCE || 'block',",
  '    statePath: options.statePath',
  '  });',
  '}'
].join('\n');

{
  const wrapperAt = src.indexOf('export function delegationController(tools, sessions, state = null, options = {}) {');
  const legacyAt = src.indexOf('export function delegationController(tools, sessions, state = null) {');

  /**
   * Start of the wrapper INCLUDING its leading comment block.
   *
   * WRAPPER begins with `//` lines, but `indexOf` found only the `export`
   * line. Comparing from there meant the installed text never matched the
   * template (the comments were outside the compared slice), so every run
   * reported "upgraded" and rewrote the file — an installer that is never
   * idempotent is one nobody can trust to report what changed.
   */
  const commentBlockStart = (at) => {
    let lineStart = src.lastIndexOf('\n', at) + 1;
    while (lineStart > 0) {
      const previousEnd = lineStart - 1;
      const previousStart = src.lastIndexOf('\n', previousEnd - 1) + 1;
      const previous = src.slice(previousStart, previousEnd);
      if (!previous.trimStart().startsWith('//')) break;
      lineStart = previousStart;
    }
    return lineStart;
  };

  if (wrapperAt >= 0) {
    const wrapperStart = commentBlockStart(wrapperAt);
    // Find the end of the wrapper: the next `function delegationControllerLegacy`
    // or the next `\nfunction ` at column 0.
    let end = src.indexOf('function delegationControllerLegacy', wrapperAt);
    if (end < 0) end = src.indexOf('\nexport ', wrapperAt + 10);
    if (end < 0) end = src.length;
    const current = src.slice(wrapperStart, end).trimEnd();
    if (current === WRAPPER) {
      console.log('  --  delegationController() (already done)');
    } else {
      src = src.slice(0, wrapperStart) + WRAPPER + '\n\n' + src.slice(end);
      changed = true;
      console.log('  ok  delegationController() upgraded');
    }
  } else if (legacyAt >= 0) {
    let depth = 0;
    let end = legacyAt;
    for (let i = src.indexOf('{', legacyAt); i < src.length; i += 1) {
      if (src[i] === '{') depth += 1;
      else if (src[i] === '}') { depth -= 1; if (depth === 0) { end = i + 1; break; } }
    }
    src = src.slice(0, legacyAt) + WRAPPER + '\n\nfunction delegationControllerLegacy(tools, sessions, state = null) {' + src.slice(end);
    changed = true;
    console.log('  ok  delegationController()');
  } else {
    problems.push('delegationController(): neither a wrapper nor the legacy signature was found');
  }
}

// 5. Re-export the v3 surface. Each block is checked independently so a block
//    added in a later release (persistence) still gets installed.
const REEXPORTS = [
  {
    marker: 'isIndependentReviewer,',
    label: 're-export family',
    block: [
      '// v3 guard surface.',
      'export {',
      '  sameFamily, isIndependentReviewer, unverifiablePair,',
      '  modelName, UNKNOWN_FAMILY, FAMILY_TOKENS, FAMILY_PATTERNS',
      "} from './family.mjs';",
      '',
      ''
    ].join('\n')
  },
  {
    marker: 'classifyDispatch,',
    label: 're-export review gate',
    block: [
      'export {',
      '  evaluateReviewDispatch, classifyDispatch,',
      '  EXAMINE_STEMS, PRODUCE_STEMS, DEBUG_STEMS',
      "} from './review-gate.mjs';",
      '',
      ''
    ].join('\n')
  },
  {
    // WP-2/2C. The exemption constants are new, so they get their own insert-only
    // block: extending the review-gate block above would have been reported
    // "(already done)" on an existing installation and the symbols would never
    // be exported.
    marker: 'MECHANICAL_RUNNER_VERBS,',
    label: 're-export review-gate exemption (2C)',
    block: [
      'export {',
      '  MECHANICAL_RUNNER_VERBS, MECHANICAL_OBJECT_STEMS,',
      "} from './review-gate.mjs';",
      '',
      ''
    ].join('\n')
  },
  {
    marker: 'evaluateDispatchShape,',
    label: 're-export dispatch guard',
    block: [
      'export {',
      '  ChildRegistry, CHILD_TIMEOUTS, childTimeoutGuard,',
      '  evaluateDispatchShape, parseWorkspaceDirective, validateWorkspaceName, needsWorkspaceDirective',
      "} from './dispatch-guard.mjs';",
      '',
      ''
    ].join('\n')
  },
  {
    marker: 'tokenizeShell,',
    label: 're-export path guard',
    block: [
      'export {',
      '  pathGuard, evaluatePath, safeResolve, isInside,',
      '  defaultReadAllowlist, tokenizeShell, shellWriteTargets',
      "} from './path-guard.mjs';",
      '',
      ''
    ].join('\n')
  },
  {
    // WP-2/2A. Its own block, not an extension of the dispatch-guard one above:
    // that block's marker (`evaluateDispatchShape,`) already matches on every
    // installation, so an extended block would be reported "(already done)" and
    // the new symbol would never be exported. Insert-only is what makes this
    // safe; a separate block is what makes it effective.
    marker: 'evaluateToolContractHints,',
    label: 're-export corrective hints (S4b)',
    block: [
      'export {',
      '  evaluateToolContractHints, hasKnownModelPrefix, KNOWN_MODEL_PREFIXES,',
      '  MODEL_REPAIRS, GOAL_EDIT_ONLY_FIELDS, GOAL_NON_EDIT_ACTIONS',
      "} from './dispatch-guard.mjs';",
      '',
      ''
    ].join('\n')
  },
  {
    // WP-2/2B. Same reasoning, and the marker is a CONTENT symbol
    // (`REPEAT_GUARDED_TOOLS`) so the block cannot go stale when a symbol is
    // added to it later.
    marker: 'REPEAT_GUARDED_TOOLS,',
    label: 're-export repeat guard (P0)',
    block: [
      'export {',
      '  REPEAT_GUARDED_TOOLS, DEFAULT_MAX_FREE_ATTEMPTS, DEFAULT_MAX_TRACKED,',
      '  normalizeErrorSignature, readToolResult, RepeatTracker,',
      '  getDefaultRepeatTracker, setDefaultRepeatTracker',
      "} from './repeat-guard.mjs';",
      '',
      ''
    ].join('\n')
  },
  {
    // Pre-existing surface drift, closed 2026-11-13.
    //
    // These nine names have been exported by the workspace shim for a while and
    // were NEVER registered here, so a real `--apply` produced a plugin whose
    // surface disagreed with the shim — verified against the live plugin before
    // this change: all nine were absent. Nothing caught it because the suite
    // imports the shim.
    //
    // Its OWN block again (append-only mechanism, no duplicate names). Grouped
    // by source module so the reason each name exists stays readable.
    marker: 'WORKSPACE_NAME_RE,',
    label: 're-export drifted surface names (pre-existing)',
    block: [
      "export { LAUNCH_TOOLS, SlotBook, isLaunchTool } from './controller.mjs';",
      "export { WORKSPACE_NAME_RE, DIRECTIVE_REQUIRED_PREFIXES } from './dispatch-guard.mjs';",
      "export { PATH_ARGS, PATH_TOOLS } from './path-guard.mjs';",
      "export { REVIEW_NOUN_STEMS } from './review-gate.mjs';",
      "export { SIGNATURE_MAX } from './repeat-guard.mjs';",
      '',
      ''
    ].join('\n')
  },
  {
    // Fase 5 (audit 2026-11-12). Its OWN block, exporting only the TWO new
    // symbols, for the same reason the X5 block above is separate: the installer
    // mechanism is append-only, so re-listing an already-exported name is
    // `SyntaxError: Duplicate export` and the whole plugin refuses to load.
    //
    // Found by checking the INSTALLED surface instead of the workspace shim:
    // the shim got these two names by hand, the installer never added them, so a
    // real `--apply` produced a plugin whose export surface disagreed with the
    // shim — the exact divergence `AGENTS.md` invariant #1 exists to prevent.
    marker: 'shouldSteerForReview,',
    label: 're-export review-placement steer (Fase 5)',
    block: [
      'export {',
      '  REVIEW_STEER_WRITE_THRESHOLD, shouldSteerForReview, readSubagentId',
      "} from './protocol-router.mjs';",
      '',
      ''
    ].join('\n')
  },
  {
    // WP-3. The protocol router is IMPORTED by the apply() wiring step, so the
    // feature itself works without this block — but a caller (and the test
    // suite) cannot reach `classifyIntent`, the readiness gate, or the steer cap
    // from the plugin surface. Found by checking the INSTALLED exports rather
    // than the workspace shim: the shim had this block, the installer never
    // added it, so the two surfaces disagreed.
    // X5/WP-A. Its OWN block, exporting only the four NEW symbols.
    //
    // The mechanism is append-only, so re-listing the old symbols was a real
    // bug: on an already-installed plugin the old block still exists, and
    // `export { INTENTS } from ...` twice is `SyntaxError: Duplicate export of
    // 'INTENTS'` — the whole plugin refuses to load. Caught by
    // `the installer copies protocol-router.mjs and wires it idempotently`,
    // which builds its pre-state from the LIVE plugin rather than from a
    // pre-apply snapshot. `export ... from` creates no local binding, so two
    // statements over the same module are legal as long as the NAMES differ.
    marker: 'extractIntentFrame,',
    label: 're-export intent-frame helpers (X5/WP-A)',
    block: [
      'export {',
      '  extractIntentFrame, stripNonIntentBlocks, stripQuoteBlocks, hasDbTableSignal,',
      '  goalRoundObjective',
      "} from './protocol-router.mjs';",
      '',
      ''
    ].join('\n')
  },
  {
    label: 're-export persistence',
    // The marker is CONTENT, not a comment: when `LedgerStore` was appended to
    // this block, a comment-based marker already matched and the install
    // silently kept the old export list — `apply()` then threw
    // `LedgerStore is not defined` at boot. Content markers cannot go stale
    // that way, because the new symbol is literally what the marker checks for.
    marker: 'LedgerStore, defaultLedgerPath',
    block: [
      'export {',
      '  StateStore, STATE_VERSION, snapshot, pruneSnapshot, dedupeReservations,',
      '  restoredCapacity, verifyRestored, makeRestoredEntry, defaultStatePath,',
      '  LedgerStore, defaultLedgerPath',
      "} from './persistence.mjs';",
      '',
      ''
    ].join('\n')
  }
];

/**
 * Install one re-export block if its symbols are not already exported.
 *
 * ## Why this is insert-only, and why the marker is CONTENT
 *
 * Two bugs came from being cleverer than this:
 *
 * 1. A comment-based marker (`// v3 guard surface.`) matched as soon as the
 *    COMMENT existed, so a block that later gained a symbol (`LedgerStore`) was
 *    never updated and `apply()` threw `LedgerStore is not defined` at boot.
 * 2. A regex-based "replace the block from this module" matched text INSIDE a
 *    comment (`// export { ... }`) and inside other blocks, corrupting
 *    `index.js` into invalid syntax — the plugin would not load at all.
 *
 * So: the marker is a symbol the block must contain, and the only action is
 * APPEND a block that is missing entirely. Never rewrite an existing block;
 * a human decides when an existing block needs surgery.
 */
for (const entry of REEXPORTS) {
  const { marker, label, block } = entry;
  if (already(label, marker)) continue;
  const anchor = 'export function apply(ctx, config) {';
  const at = src.indexOf(anchor);
  if (at < 0) { problems.push(`${label}: apply() anchor not found`); continue; }
  src = src.slice(0, at) + block + src.slice(at);
  changed = true;
  console.log(`  ok  ${label}`);
}

// 5b. Local import for symbols the plugin USES, not just re-exports.
//
// `export { X } from './m'` creates NO local binding, so a re-export block is
// not enough for `apply()` to call `new LedgerStore(...)`. Restoring from a
// backup that predates this import left the plugin throwing
// `LedgerStore is not defined` at boot while every re-export looked correct.
{
  const marker = "import { LedgerStore, defaultLedgerPath } from './persistence.mjs';";
  if (!src.includes(marker)) {
    const at = src.indexOf("import { delegationController as v3DelegationController } from './controller.mjs';");
    if (at < 0) {
      problems.push('ledger import: controller import anchor not found');
    } else {
      const lineEnd = src.indexOf('\n', at) + 1;
      src = src.slice(0, lineEnd) + marker + '\n' + src.slice(lineEnd);
      changed = true;
      console.log('  ok  ledger import');
    }
  } else {
    console.log('  --  ledger import (already done)');
  }
}

// 6. Work tools note (cosmetic; keeps the ownership comment with the constant).
if (!already('WORK_TOOLS note', '// v3 owns this list')) {
  swap(
    'WORK_TOOLS note',
    "export const WORK_TOOLS = new Set(['bash', 'edit', 'write']);",
    "// v3 owns this list; the name is kept so callers do not change.\nexport const WORK_TOOLS = new Set(['bash', 'edit', 'write']);"
  );
}

// 7. Host event wiring.
//
// Without this step every slot-release fix is INERT: `bindSessionStart()` and
// `endSession()` exist and are tested, but nothing calls them, so the cap still
// only recovers through the 120-minute reaper. A reviewer caught exactly this
// ("grep bindSessionStart in the plugin → zero hits").
//
// ## Why `ctx.effect(() => { off() })` is WRONG here, and was shipped once
//
// `ctx.effect(execute)` runs `execute` IMMEDIATELY and only keeps what it
// RETURNS as the disposer. So `ctx.effect(() => { offEnd(); })` unsubscribes at
// plugin-boot time — the listener never sees a single event. Verified against
// cordis 4.0.4:
//
//     effect(()=>{off()})   -> off() runs now        (listener dead)
//     effect(()=>()=>off()) -> off() runs on dispose (correct)
//
// `ctx.on()` already registers its own disposal on the current fiber, so an
// explicit effect is not needed at all. Two separate `ctx.on` calls are used
// and nothing else, which removes the failure mode entirely rather than
// depending on getting the closure shape right.
const HOST_WIRING = [
  '  // Host lifecycle: bind the durable child session id and free the slot when',
  '  // the child actually ends. `subagent` is continuable — the tool returns in',
  '  // under a second while the child keeps working — so `tools/result` is used',
  '  // only to READ the id, never to release.',
  '  //',
  '  // No ctx.effect wrapper: ctx.on already registers disposal on this fiber, and',
  '  // `ctx.effect(() => { off() })` would run off() IMMEDIATELY (cordis 4.0.4),',
  '  // silently killing the listener. Verified, not assumed.',
  '  if (typeof ctx?.on !== \'function\') {',
  '    throw new Error(\'routing: host ctx.on is required for slot release; without it a finished child can only be reclaimed by the 120-minute reaper\');',
  '  }',
  '  ctx.on(\'subagent/start\', info => delegation.bindSessionStart(info));',
  '  ctx.on(\'subagent/end\', info => delegation.endSession(info));',
  '  // The child id is only available in the tool RESULT; the call id is only',
  '  // available here. Pairing them is the one deterministic binding.',
  '  ctx.on(\'tools/result\', (exec, result) => {',
  '    if (!exec || (exec.name !== \'subagent\' && exec.name !== \'subagent_fork\')) return;',
  '    delegation.settleLaunch({ callId: exec.callId, result });',
  '  });',
  ''
].join('\n');

// Idempotent PER STEP, not per block.
//
// An earlier version guarded the whole wiring block on one marker
// (`ctx.on('subagent/end'`). When the restore reconciliation was appended to
// that same block later, the marker already existed, so the new lines were
// skipped forever — installed `index.js` had the lifecycle listeners but no
// `verifyRestored` caller. That is the exact defect the file header warns
// about ("idempotent per step, not as a whole"), walked into again.
//
// Each concern therefore gets its own marker and its own check.
const WIRING_STEPS = [
  {
    label: 'host lifecycle wiring (subagent/start, subagent/end, tools/result)',
    marker: "ctx.on('subagent/end'",
    block: HOST_WIRING
  },
  {
    label: 'guard ledger sink',
    marker: 'new LedgerStore(',
    block: [
      '  // Send guard decisions to a durable ledger. Without this the plugin relies',
      '  // on `record` defaulting to a no-op, so every warn-mode decision (and the',
      '  // data that would justify switching warn -> block) is discarded.',
      '  const guardLedger = new LedgerStore(defaultLedgerPath());',
      '  delegation.setRecordSink(entry => {',
      '    guardLedger.write(entry);',
      '    guardLedger.rotateIfNeeded();',
      '  });',
      ''
    ].join('\n')
  },
  {
    label: 'workflow slot release and agent audit',
    marker: "ctx.on('workflow/end'",
    block: [
      '  // A workflow spawns agents through `subagents.start(...)` directly, so they',
      '  // never reach tools.guard and cannot be gated. Its SLOT is enforceable',
      '  // because the tool call itself is visible, and the agents are recorded so',
      '  // the bypass is a ledger fact rather than an assumption.',
      '  ctx.on(\'workflow/end\', info => delegation.endWorkflow(info));',
      '  ctx.on(\'workflow/agent-start\', (info, agent) => delegation.noteWorkflowAgent(agent));',
      ''
    ].join('\n')
  },
  {
    label: 'restore reconciliation (verifyRestored + periodic sweep)',
    marker: 'delegation.verifyRestored(',
    block: [
      '  // Reconcile what was restored from the previous process against the sessions',
      '  // the host says are alive. Without this call every restored child stays',
      '  // `unverified` forever and blocks until the 120-minute ceiling.',
      '  if (typeof ctx?.sessions?.list === \'function\') {',
      '    try {',
      '      delegation.verifyRestored(ctx.sessions.list());',
      '    } catch (error) {',
      '      // A host that cannot answer yet leaves the grace window in charge;',
      '      // that is bounded and safe, so it must never take the plugin down.',
      '      delegation.recordStartupError(error);',
      '    }',
      '  }',
      '  // A session can disappear after startup, and the grace window only moves',
      '  // while guards are evaluated, so re-check on a slow timer.',
      '  const restoredSweep = setInterval(() => {',
      '    try {',
      '      if (typeof ctx?.sessions?.list === \'function\') delegation.verifyRestored(ctx.sessions.list());',
      '    } catch {}',
      '  }, 30000);',
      '  if (typeof restoredSweep.unref === \'function\') restoredSweep.unref();',
      '  ctx.effect(() => () => clearInterval(restoredSweep));',
      ''
    ].join('\n')
  }
];

for (const step of WIRING_STEPS) {
  if (src.includes(step.marker)) {
    console.log(`  --  ${step.label} (already done)`);
    continue;
  }
  const anchor = '  ctx.effect(() => delegation.dispose);';
  const at = src.indexOf(anchor);
  if (at < 0) {
    problems.push(`${step.label}: delegation.dispose anchor not found`);
    continue;
  }
  const after = at + anchor.length;
  src = src.slice(0, after) + '\n' + step.block + src.slice(after);
  changed = true;
  console.log(`  ok  ${step.label}`);
}

// 7b. Repeat guard: feed it from `tools/result`.
//
// ## Why this is a separate step, anchored on the tools/result block
//
// The guard CHAIN can consult the tracker all it likes, but a tracker nothing
// feeds has no history and therefore refuses nothing — the same "exported but
// never called" defect that kept `bridgeWorkerGuard` out of the chain for a
// release. The failures arrive on `tools/result` AFTER execution, so the
// observer is the only place they can be collected.
//
// The anchor is the EXISTING listener, and the new line is appended to a NEW
// `ctx.on` rather than merged into it: the existing listener returns early for
// anything that is not a dispatch, and merging would either lose the repeat
// signal for `edit`/`write` or change the slot-release path's behaviour.
//
// Idempotent on a CONTENT marker (`delegation.recordToolResult(`), so a second
// run reports "(already done)" instead of registering a duplicate listener.
const REPEAT_WIRING_MARKER = 'delegation.recordToolResult(';
const REPEAT_WIRING_ANCHOR = [
  '  ctx.on(\'tools/result\', (exec, result) => {',
  '    if (!exec || (exec.name !== \'subagent\' && exec.name !== \'subagent_fork\')) return;',
  '    delegation.settleLaunch({ callId: exec.callId, result });',
  '  });'
].join('\n');

if (src.includes(REPEAT_WIRING_MARKER)) {
  console.log('  --  repeat guard (tools/result -> RepeatTracker) (already done)');
} else {
  const at = src.indexOf(REPEAT_WIRING_ANCHOR);
  if (at < 0) {
    problems.push('repeat guard: tools/result anchor not found');
  } else {
    const block = [
      '',
      '  // P0 repeat guard: every tool result feeds the per-session failure counter.',
      '  // The tracker ignores the tools it does not guard (`read`, `grep`, `bash`,',
      '  // ...), so a TDD red->green loop that re-reads a failing assertion is never',
      '  // blocked by its own runs. `recordToolResult` is a bare function reference',
      '  // for its disposer, so it must not use `this` — it does not.',
      '  ctx.on(\'tools/result\', (exec, result) => {',
      '    delegation.recordToolResult({ exec, result });',
      '  });'
    ].join('\n');
    const end = at + REPEAT_WIRING_ANCHOR.length;
    src = src.slice(0, end) + '\n' + block + src.slice(end);
    changed = true;
    console.log('  ok  repeat guard (tools/result -> RepeatTracker)');
  }
}

// 7d. Child activity -> the stall clock.
//
// ## Why this step exists
//
// `ChildRegistry.touch()` documented itself as "record that the child produced
// something, so stall detection resets" and had ZERO production callers —
// measured: `grep -rn "\.touch("` matched only `plugin-tests/g1b-timeouts`.
// `lastPartAt` was therefore written once by `start()`, so the STALLED verdict
// degraded into "this child has been running for `stallMs`" and would flag a
// healthy long generation as wedged. That is the total-duration basis the fix
// is meant to remove; the LAST-activity basis needs a feed.
//
// The feed is `agent/assistant-stream`, verified present in the installed host
// (`dsh-agent-loop/lib/index.js` emits it per chunk frame; the event is
// declared in `dsh-agent/lib/types/runtime-types.d.ts`). Its payload carries
// `agent.session.id`, which is the same id `subagent/start` and `tools/result`
// bind, so `touchChild` resolves by session id and falls back to the call id.
//
// A listener for an agent this guard never admitted returns null inside
// `touchChild` and is ignored: the event fires for every agent in the process,
// including the root and workflow children.
const ACTIVITY_WIRING_MARKER = 'delegation.touchChild(';
const ACTIVITY_WIRING_ANCHOR = [
  '  ctx.on(\'tools/result\', (exec, result) => {',
  '    delegation.recordToolResult({ exec, result });',
  '  });'
].join('\n');

if (src.includes(ACTIVITY_WIRING_MARKER)) {
  console.log('  --  child activity (agent/assistant-stream -> stall clock) (already done)');
} else {
  const at = src.indexOf(ACTIVITY_WIRING_ANCHOR);
  if (at < 0) {
    problems.push('child activity: tools/result repeat-guard anchor not found');
  } else {
    const block = [
      '',
      '  // G1c: child activity resets the STALL clock. Without this feed `lastPartAt`',
      '  // is frozen at dispatch time, so a child that streams for longer than the',
      '  // stall deadline is reported wedged while it is demonstrably healthy.',
      '  // `touchChild` ignores agents this guard did not admit (it returns null),',
      '  // because the host emits this event for every agent in the process.',
      '  ctx.on(\'agent/assistant-stream\', payload => {',
      '    const childSessionId = payload?.agent?.session?.id;',
      '    if (!childSessionId) return;',
      '    delegation.touchChild({ sessionId: childSessionId });',
      '  });'
    ].join('\n');
    const end = at + ACTIVITY_WIRING_ANCHOR.length;
    src = src.slice(0, end) + '\n' + block + src.slice(end);
    changed = true;
    console.log('  ok  child activity (agent/assistant-stream -> stall clock)');
  }
}

// 7d-ii. Child outcome instrumentation (Fase 1, audit 2026-11-12).
//
// ## Why this step exists
//
// The audit could count dispatches but not tell whether any child's work was
// ever USED, so every proposed delegation change was unfalsifiable. The
// controller now exposes `observeParentToolCall` and `recordChildFinalText`;
// without a host feed they would be the same "exported but never called" defect
// this installer has already had to fix twice (`touchChild`, `bridgeWorkerGuard`).
//
// Two feeds, both anchored on text that already exists:
//   `tools/result` is the only place the child's final message arrives, so it
//   feeds `recordChildFinalText`. Every root tool call is observed so the
//   use-window can close.
//
// Both handlers resolve by session id and ignore anything they cannot place, so
// the root session, workflow children and grandchildren are inert.
const OUTCOME_WIRING_MARKER = 'observeParentToolCall(';
const OUTCOME_WIRING_ANCHOR = [
  "  ctx.on('agent/assistant-stream', payload => {",
  '    const childSessionId = payload?.agent?.session?.id;',
  '    if (!childSessionId) return;',
  '    delegation.touchChild({ sessionId: childSessionId });',
  '  });'
].join('\n');

if (src.includes(OUTCOME_WIRING_MARKER)) {
  console.log('  --  child outcome instrumentation (already done)');
} else {
  const at = src.indexOf(OUTCOME_WIRING_ANCHOR);
  if (at < 0) {
    problems.push('child outcome: child-activity anchor not found');
  } else {
    const wiring = [
      '',
      '  // Fase 1: child outcome instrumentation. The audit could count dispatches',
      '  // but not whether a child\'s work was ever used, which made every',
      '  // delegation change unfalsifiable.',
      '  ctx.on(\'tools/result\', (exec, result) => {',
      '    if (!exec) return;',
      '    delegation.recordChildFinalText({',
      '      childSessionId: exec.sessionId || exec.session?.id || null,',
      '      text: typeof result === \'string\' ? result : (result && result.text) || \'\'',
      '    });',
      '    delegation.observeParentToolCall({',
      '      sessionId: exec.sessionId || exec.session?.id || null,',
      '      toolName: exec.name,',
      '      args: exec.arguments || {}',
      '    });',
      '  });'
    ].join('\n');
    const end = at + OUTCOME_WIRING_ANCHOR.length;
    src = src.slice(0, end) + '\n' + wiring + src.slice(end);
    changed = true;
    console.log('  ok  child outcome instrumentation');
  }
}

// 7c. Protocol router wiring (WP-3).
//
// Two separate edits, each idempotent on its OWN content marker:
//   a. the local import — `export { X } from './m'` creates no local binding, so
//      a re-export block alone leaves `protocolRouter` undefined at runtime
//      (the same defect that shipped `LedgerStore is not defined` at boot);
//   b. the `apply()` call — without it the module is on disk, exported, tested
//      and completely inert.
//
// Why the anchor is the `delegation.dispose` effect: it is the one line every
// installation in this series already has, and the new block is INSERTED after
// it, so nothing above it is reordered. Why `ctx.effect(() => () => ...)`: the
// body of `ctx.effect` runs immediately and only its RETURN value is kept as a
// disposer (verified against cordis 4.0.4), so the arrow must be nested.
const PROTOCOL_IMPORT = "import { protocolRouter } from './protocol-router.mjs';";
const PROTOCOL_IMPORT_ANCHOR = "import { delegationController as v3DelegationController } from './controller.mjs';";
const PROTOCOL_WIRING_MARKER = 'protocolRouter(ctx';
const PROTOCOL_WIRING_ANCHOR = '  ctx.effect(() => delegation.dispose);';

if (src.includes(PROTOCOL_IMPORT)) {
  console.log('  --  protocol router import (already done)');
} else {
  const at = src.indexOf(PROTOCOL_IMPORT_ANCHOR);
  if (at < 0) {
    problems.push('protocol router import: controller import anchor not found');
  } else {
    const lineEnd = src.indexOf('\n', at) + 1;
    src = src.slice(0, lineEnd) + PROTOCOL_IMPORT + '\n' + src.slice(lineEnd);
    changed = true;
    console.log('  ok  protocol router import');
  }
}

if (src.includes(PROTOCOL_WIRING_MARKER)) {
  console.log('  --  protocol router (already done)');
} else {
  const at = src.indexOf(PROTOCOL_WIRING_ANCHOR);
  if (at < 0) {
    problems.push('protocol router: delegation.dispose anchor not found');
  } else {
    const block = [
      '',
      '  // WP-3 protocol router: classifies the human message and appends ONE',
      '  // cache-safe directive (never a system-prompt edit, never a prepend), plus a',
      '  // bounded stop guard and the /grill, /spec, /ship commands.',
      '  //',
      '  // The readiness gate is NOT registered here: `tools.guard` belongs to the',
      '  // controller, and a second owner of that seam is how a guard goes live twice.',
      '  // The instance is therefore attached to `delegation` as `checkWrite` so the',
      '  // controller can call it from its own chain without a second registration.',
      '  // It is `const` at apply() scope on purpose: a block-scoped one would be',
      '  // unreachable from anywhere else and the gate would be inert.',
      '  const protocolRouterInstance = protocolRouter(ctx, {',
      '    workspaceRoot: process.env.ROUTING_WORKSPACE_ROOT || process.cwd()',
      '  });',
      '  // Late-bound on purpose: this step runs AFTER the controller was built, so',
      '  // the router cannot be handed to `delegationController` at construction time.',
      '  // A plain property assignment would LOOK wired and guard nothing.',
      '  delegation.setProtocolRouter(protocolRouterInstance);',
      '  // Nested arrow: ctx.effect runs the body immediately and keeps only what it',
      '  // RETURNS as the disposer (cordis 4.0.4), so `() => dispose()` here would',
      '  // dispose at boot and leave every listener dead.',
      '  ctx.effect(() => () => protocolRouterInstance.dispose());'
    ].join('\n');
    const end = at + PROTOCOL_WIRING_ANCHOR.length;
    src = src.slice(0, end) + '\n' + block + src.slice(end);
    changed = true;
    console.log('  ok  protocol router');
  }
}

// 7f. Roster constants — POST-Antigravity edition (2026-11-18).
//
// Every `ag/*` route was removed from the gateway after both Google accounts
// were sanctioned, so the five Option A+ symbols that held `ag/*` ids are
// re-pointed at measured-live routes. The SYMBOL NAMES are kept deliberately:
// `test/test-routing.mjs` and the v3 migration test import them by name, so a
// rename is a breaking change for cosmetic gain. Read the VALUE, not the name.
//
// Measured 2026-11-18 via `nine-api models` + per-model liveness probe:
//   84 registered -> 55 answering -> every pick below replies.
// `zd/*` is used for EXACTLY ONE model (`claude-sonnet-5-5`) by explicit user
// decision; the other 22 live zd routes stay out of the roster.
const HYDROGEN_CONSTS_LINES = [
  "export const HYDROGEN_XHIGH = 'zd/claude-sonnet-5-5';",
  "export const HYDROGEN_HIGH = 'cx/gpt-5.6-luna';",
  "export const HYDROGEN_MEDIUM = 'zd/gemini-3.8-flash';",
  "export const ARGON = 'cx/gpt-5.6-luna[1m]';",
  "export const ARGON_HIGH = 'zd/claude-sonnet-5-5';",
  "export const SONNET_REVIEWER = 'zd/claude-sonnet-5-5';",
  // These two predate Option A+ and also held dead `ag/*` ids.
  "export const GEMINI_FLASH = 'zd/gemini-3.8-flash';",
  "export const ZD_REVIEWER = 'zd/claude-sonnet-5-5';"
];

// ## REPAIR, never INSERT
//
// The first version of this step inserted the whole block after the `ARGON`
// anchor. That was safe only on a machine that had never been installed: on an
// existing install every symbol was already on disk, so the insert produced a
// SECOND `export const HYDROGEN_XHIGH` and `node --check` failed with
// "Identifier 'HYDROGEN_XHIGH' has already been declared".
//
// The correct shape is to rewrite each line in place, matching the symbol name
// and accepting any current value (literal or legacy constant identifier). An
// idempotent second run finds every line already correct and writes nothing.
{
  let constsRepaired = 0;
  let constsMissing = [];
  for (const expected of HYDROGEN_CONSTS_LINES) {
    const name = /^export const ([A-Z0-9_]+) =/.exec(expected)[1];
    const current = new RegExp(`^export const ${name} = (?:'[^']*'|[A-Z0-9_]+);$`, 'm');
    const found = current.exec(src);
    if (!found) {
      constsMissing.push(name);
      continue;
    }
    if (found[0] === expected) continue;
    const at = src.indexOf(found[0]);
    src = src.slice(0, at) + expected + src.slice(at + found[0].length);
    constsRepaired += 1;
    changed = true;
  }
  if (constsMissing.length) {
    problems.push(
      `roster constants: missing ${constsMissing.join(', ')}; refusing to insert `
      + `(an insert risks a duplicate declaration)`
    );
  } else if (constsRepaired > 0) {
    console.log(`  ok  roster constants (repaired ${constsRepaired})`);
  } else {
    console.log('  --  roster constants (already done)');
  }
}

// 8. ROSTER roles (POST-Antigravity roster, 2026-11-18).
//
// Three roles the roster originally lacked: `architect` (design decisions),
// `product_gate` (pre-ship gate) and `svg_author`. They are INSERTED before
// `last_resort` rather than appended, so `last_resort` stays the final key.
//
// Every route below was verified live on 2026-11-18. Family spread is deliberate
// and is what keeps `review-gate.mjs` able to enforce review independence:
//   deepseek (hive, cbai, oc) · glm (cbai, hive) · claude (zd) · kimi (cbai) · mimo (oc)
const ROSTER_ROLE_NAMES = ['architect', 'product_gate', 'svg_author'];
const ROSTER_ROLE_BLOCK = [
  "  architect: { provider: 'nine-router', model: 'zd/claude-sonnet-5-5' },",
  // `product_gate` rides the Pro instance and `nemotron` as of 2026-11-19.
  //
  // CAPABILITY LOSS, RECORDED: it used to grade on a Claude route
  // (`ag/claude-sonnet-4-6` -> `cbai/kimi-k3`). `cbai` is out of credits
  // (HTTP 429 code 14018, resets on a timer) and no Claude route is free of a
  // family clash with this roster's authors, so the gate now runs on
  // `oc/nemotron-3.5-lightning-free`: 128k ctx, vision FALSE. That is a real
  // downgrade for a product/UI gate and it is a deliberate trade, not an
  // oversight. Revisit when a vision-capable non-clashing route is live.
  "  product_gate: { provider: 'nine-router', model: 'oc/nemotron-3.5-lightning-free' },",
  "  svg_author: { provider: 'nine-router', model: 'zd/gemini-3.8-flash' },"
].join('\n');

const ROSTER_MANAGED_LINES = [
  "  worker_backup: { provider: 'nine-router', model: 'oc/deepseek-v4.1-flash-free' },",
  "  reader: { provider: 'nine-router', model: 'cx/gpt-5.6-luna' },",
  "  reviewer_backup: { provider: 'nine-router', model: 'zd/claude-sonnet-4-6' },",
  "  director: { provider: 'nine-router', model: 'cx/gpt-5.6-luna[1m]' },",
  "  multimodal: { provider: 'nine-router', model: 'zd/gemini-4-argon' },",
  "  visual: { provider: 'nine-router', model: 'oc/mimo-v2.6-flash-free' },",
  "  architect: { provider: 'nine-router', model: 'zd/claude-sonnet-5-5' },",
  "  product_gate: { provider: 'nine-router', model: 'oc/nemotron-3.5-lightning-free' },",
  "  svg_author: { provider: 'nine-router', model: 'zd/gemini-3.8-flash' },"
];

{
  const HAVE = "  last_resort: { provider: 'nine-router', model: OCP_WORKER }";
  // Match the role KEY, not the provider: `product_gate` rides
  // `nine-router-nonpro`, so a check anchored on `provider: 'nine-router'`
  // would report it missing forever and re-insert a duplicate key on every run.
  const present = ROSTER_ROLE_NAMES.filter((role) => new RegExp(`\\n  ${role}: \\{ provider: '`).test(src));

  let inserted = false;
  if (present.length === 0) {
    inserted = swap('ROSTER roles', HAVE, `${ROSTER_ROLE_BLOCK}\n${HAVE}`);
  } else if (present.length < ROSTER_ROLE_NAMES.length) {
    problems.push(
      `ROSTER roles: only ${present.join(', ')} present; refusing to guess the rest `
      + `(expected all of ${ROSTER_ROLE_NAMES.join(', ')})`
    );
  }

  // ## REPAIR, not just insert
  //
  // Only the roles this script owns are rewritten, and only when the line
  // differs from the Option A+ line below. Matches both single-quoted literal
  // models and legacy constant identifiers (`GEMINI_FLASH`, `ZD_REVIEWER`, `ARGON`).
  const expectedRoles = new Map(
    ROSTER_MANAGED_LINES.map((line) => {
      const match = /^  ([a-z_]+): \{ provider: '([^']+)', model: '([^']+)' \},$/.exec(line);
      return match ? [match[1], match[0]] : null;
    }).filter(Boolean)
  );
  let repaired = 0;
  for (const [role, expectedLine] of expectedRoles) {
    const current = new RegExp(`^  ${role}: \\{ provider: '[^']+', model: (?:'[^']+'|[A-Z0-9_]+) \\},$`, 'm');
    const found = current.exec(src);
    if (!found) continue;
    if (found[0] === expectedLine) continue;
    const at = src.indexOf(found[0]);
    src = src.slice(0, at) + expectedLine + src.slice(at + found[0].length);
    repaired += 1;
    changed = true;
  }

  if (present.length === ROSTER_ROLE_NAMES.length) {
    if (repaired > 0) console.log(`  ok  ROSTER roles (repaired ${repaired})`);
    else console.log('  --  ROSTER roles (already done)');
  } else if (!inserted && repaired > 0) {
    console.log(`  ok  ROSTER roles (repaired ${repaired})`);
  }
}

// 8b. Roster prose (stale architect comment & PROFILES.default.description).
{
  // Three generations of the architect comment can be on disk depending on when
  // a machine was last installed; all of them are rewritten to the current one.
  const ARCH_COMMENTS = [
    '  // Reachable on explicit request only. Never chosen by the roster.',
    '  // Primary architect (Option A+): Hydrogen xhigh.'
  ];
  const NEXT_ARCH_COMMENT = '  // Primary architect: Claude Sonnet 5.5 (Zed).';
  const DESCS = [
    "    description: 'One roster: Hive worker, Gemini reader, Hive GLM reviewer with a Zed Claude fallback, Argon direction.',",
    "    description: 'Hybrid-Balanced Option A+: DeepSeek/Hydrogen workers, Hydrogen medium reader, GLM/Sonnet 5.5 reviewers, Argon director.',"
  ];
  const NEXT_DESC = "    description: '2026-11-19 roster: Hive DeepSeek worker, Codex Luna reader, Hive GLM reviewer with a Zed Claude backup, Codex Luna director.',";

  let proseChanged = 0;
  for (const stale of ARCH_COMMENTS) {
    if (src.includes(stale)) {
      src = src.replace(stale, NEXT_ARCH_COMMENT);
      proseChanged += 1;
      changed = true;
    }
  }
  for (const stale of DESCS) {
    if (src.includes(stale)) {
      src = src.replace(stale, NEXT_DESC);
      proseChanged += 1;
      changed = true;
    }
  }
  if (proseChanged > 0) console.log(`  ok  roster prose (updated ${proseChanged})`);
  else console.log('  --  roster prose (already done)');
}

if (problems.length) {
  console.error('\nREFUSING TO WRITE:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

if (!changed && !copied) {
  console.log('\nnothing to do — installation is current');
  process.exit(2);
}

if (dryRun) {
  console.log('\ndry-run complete — re-run with --apply to write');
  process.exit(0);
}

const backup = `${INDEX}.bak-v3-${new Date().toISOString().replace(/[:.]/g, '-')}`;
copyFileSync(INDEX, backup);
writeFileSync(INDEX, src);
try { rmSync(`${INDEX}.v3-tmp`, { force: true }); } catch {}

console.log(`\nbackup: ${backup}`);
console.log('wrote index.js');
console.log('\nverify with:');
console.log(`  ROUTING_PLUGIN=${INDEX} node ${join(HERE, '..', '..', 'plugin-tests', 'run.mjs')}`);
