/**
 * G1 — dispatch preflight and child timeouts.
 *
 * ## Two holes this closes
 *
 * **The missing `@workspace:` directive.** An `ocp/*` route is a leaf that runs
 * its own tools inside its own working directory. Without the directive it
 * lands in an empty scratch directory and then reports every path as missing —
 * which reads like a broken bridge rather than a malformed packet. One of my
 * own reviewer dispatches died exactly this way and cost a whole review cycle.
 *
 * **No child timeout.** The bridge's own default is 1800 s and the plugin kept
 * no clock at all, so a stuck child held its slot until the process ended. The
 * OpenCode sibling recorded a child pinned 332 minutes on a permission prompt
 * nobody could answer. The free-tier bridge has the same shape.
 *
 * ## Why a clock is injected
 *
 * Timeouts are the one part of a guard that cannot be tested honestly against
 * the wall clock: a suite that actually sleeps 20 minutes is a suite nobody
 * runs. Every function here takes `now` as an argument, so a test advances time
 * instead of waiting for it. The default is `Date.now`, so production code
 * needs no adapter.
 *
 * ## Thresholds live in one object
 *
 * A timeout that is defined in three places is a timeout that disagrees with
 * itself. `CHILD_TIMEOUTS` is the single source, overridable by environment for
 * tuning without a code change.
 */

/** Single source of truth for every child deadline. */
export const CHILD_TIMEOUTS = Object.freeze({
  /** No new part from the child for this long: assume it is wedged. */
  stallMs: Number(process.env.ROUTING_STALL_MS || 20 * 60 * 1000),
  /** Absolute ceiling for one child, regardless of activity. */
  wallClockMs: Number(process.env.ROUTING_WALL_CLOCK_MS || 120 * 60 * 1000),
  /** A child waiting on a permission prompt this long is auto-denied. */
  permissionMs: Number(process.env.ROUTING_PERMISSION_MS || 5 * 60 * 1000),
  /** How long a finished child is remembered before its slot is reclaimed. */
  forgetMs: Number(process.env.ROUTING_FORGET_MS || 60 * 1000)
});

/** Routes whose leaf runs its own tools in its own workspace. */
export const DIRECTIVE_REQUIRED_PREFIXES = ['ocp/'];

/**
 * Where the workspace directive must appear.
 *
 * The bridge parses the FIRST non-empty line only: a directive buried in prose
 * is ignored, and a directive found anywhere in the text would let a pasted log
 * hijack the packet. This constant mirrors that rule so the two agree.
 */
export const DIRECTIVE_WINDOW_CHARS = 200;

const DIRECTIVE_RE = /^\s*@workspace:\s*(\S+)\s*$/i;

/**
 * A workspace name must be a plain relative path under the bridge's root.
 *
 * Presence alone is not enough. The bridge resolves the value under
 * `~/Projects`, but a guard that only checks "the directive exists" accepts
 * `@workspace:../../../etc` and lets the leaf work outside the intended tree.
 * The bridge is the enforcement point; this is the early, legible refusal.
 */
export const WORKSPACE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;

/** Why a workspace value is unacceptable, or null when it is fine. */
export function validateWorkspaceName(name) {
  if (typeof name !== 'string' || !name.trim()) return 'workspace name is empty';
  if (name.startsWith('/')) return 'workspace must be relative to the projects root, not absolute';
  if (name.startsWith('~')) return 'workspace must not use a home shortcut';
  if (name.split('/').includes('..')) return 'workspace must not traverse upward';
  if (name === '.' || name.startsWith('./')) return 'workspace must name a project, not the current directory';
  if (!WORKSPACE_NAME_RE.test(name)) {
    return 'workspace may contain only letters, digits, dot, dash and underscore, separated by "/"';
  }
  return null;
}

/**
 * Extract the workspace directive from a packet prompt.
 *
 * @returns {string|null} the workspace name, or null when absent
 */
export function parseWorkspaceDirective(prompt) {
  if (typeof prompt !== 'string' || !prompt) return null;
  // Only the head of the prompt counts, matching the bridge's own rule.
  const head = prompt.slice(0, DIRECTIVE_WINDOW_CHARS);
  const lines = head.split('\n');

  // The directive must be the first line that carries content. DSH prepends a
  // status banner and appends reminders, so a strict "line 0" rule rejects real
  // packets; a permissive "any line" rule accepts a pasted log.
  let sawContent = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = DIRECTIVE_RE.exec(trimmed);
    if (match) return match[1];
    // A short plain banner line is tolerated before the directive; anything
    // that looks like content ends the search.
    if (sawContent) return null;
    sawContent = true;
    if (trimmed.length > 120) return null;
  }
  return null;
}

/** True when this route needs a workspace directive. */
export function needsWorkspaceDirective(model) {
  const id = String(model || '');
  return DIRECTIVE_REQUIRED_PREFIXES.some((prefix) => id.startsWith(prefix));
}

/**
 * Decide whether a subagent dispatch may proceed on shape alone.
 *
 * @returns {{decision:'allow'|'block', code?:string, reason?:string}}
 */
export function evaluateDispatchShape({ model, args = {} }) {
  if (!needsWorkspaceDirective(model)) return { decision: 'allow' };

  const prompt = String(args.prompt || '');
  const workspace = parseWorkspaceDirective(prompt);
  if (workspace) {
    const problem = validateWorkspaceName(workspace);
    if (problem) {
      return {
        decision: 'block',
        code: 'INVALID_WORKSPACE_DIRECTIVE',
        reason: `the @workspace: directive value "${workspace}" is not usable: ${problem}. `
          + 'It must be a path relative to the projects root, e.g. `@workspace:my-repo`.'
      };
    }
    return { decision: 'allow', workspace };
  }

  return {
    decision: 'block',
    code: 'MISSING_WORKSPACE_DIRECTIVE',
    reason: `route "${model}" runs its own tools inside its own workspace, so it needs a `
      + '`@workspace:<path-relative-to-~/Projects>` line as the first content line of the '
      + 'prompt. Without it the leaf lands in an empty scratch directory and reports every '
      + 'file as missing.'
  };
}

/**
 * Track children so a stuck one can be detected and aborted.
 *
 * Deliberately not a `Map` keyed by session id: a resumed `task_id` never emits
 * a creation event, so the registry must accept an entry created by whoever
 * dispatches it, not only by whoever observes a session.
 */
export class ChildRegistry {
  constructor(limits = CHILD_TIMEOUTS) {
    this.limits = limits;
    this.children = new Map();
  }

  /**
   * Register a child at dispatch time, before any session exists.
   *
   * ## Why one entry carries three identities
   *
   * Three different ids name the same child, and conflating them was a real
   * defect: `verifyRestored()` compared the internal `${root}#${seq}` key with
   * the durable session ids `sessions.list()` returns, so it could never match.
   *
   *   `id`         internal bookkeeping key, `${root}#${seq}` — exists only in
   *                this process
   *   `callId`     the tool call that launched it — the only id the guard has at
   *                dispatch time, because the child session does not exist yet
   *   `sessionId`  the durable child session id — the only id that can be
   *                matched against `sessions.list()` or handed to
   *                `subagents.interrupt()`
   */
  start(id, { model = null, now = Date.now(), callId = null } = {}) {
    if (!id) throw new Error('child id is required');
    this.children.set(id, {
      id,
      callId: callId || null,
      sessionId: null,
      model,
      startedAt: now,
      lastPartAt: now,
      waitingForPermissionSince: null,
      aborted: null
    });
    return this.children.get(id);
  }

  /** Attach the tool call id when it only becomes known after `start`. */
  bindCall(id, callId) {
    const child = this.children.get(id);
    if (!child || !callId) return null;
    child.callId = callId;
    return child;
  }

  /**
   * Attach the durable child session id, once the host reports it.
   *
   * Returns the entry even when it was already bound, so the caller can notice
   * two runs claiming one registry slot instead of silently overwriting.
   */
  bindSession(id, sessionId) {
    const child = this.children.get(id);
    if (!child || !sessionId) return null;
    child.sessionId = sessionId;
    return child;
  }

  /** The registry entry a tool call id belongs to, or null. */
  findByCallId(callId) {
    if (!callId) return null;
    for (const child of this.children.values()) {
      if (child.callId === callId) return child;
    }
    return null;
  }

  /** The registry entry a durable session id belongs to, or null. */
  findBySessionId(sessionId) {
    if (!sessionId) return null;
    for (const child of this.children.values()) {
      if (child.sessionId === sessionId) return child;
    }
    return null;
  }

  /** Record that the child produced something, so stall detection resets. */
  touch(id, { now = Date.now() } = {}) {
    const child = this.children.get(id);
    if (!child) return null;
    child.lastPartAt = now;
    // Activity means it is not stuck on a prompt any more.
    child.waitingForPermissionSince = null;
    return child;
  }

  /** Mark the child as blocked on a permission request. */
  waitForPermission(id, { now = Date.now() } = {}) {
    const child = this.children.get(id);
    if (!child) return null;
    if (child.waitingForPermissionSince === null) child.waitingForPermissionSince = now;
    return child;
  }

  /** Forget a finished child. */
  finish(id) {
    return this.children.delete(id);
  }

  /** Forget everything older than the forget threshold. */
  prune({ now = Date.now() } = {}) {
    let removed = 0;
    for (const [id, child] of this.children) {
      // An aborted child is kept until it is explicitly finished, so the abort
      // is not silently retried by a second dispatch of the same packet.
      if (child.aborted) continue;
      if (now - child.startedAt > this.limits.wallClockMs + this.limits.forgetMs) {
        this.children.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  /**
   * Which children have exceeded a limit?
   *
   * Returns a list rather than mutating state, so the caller decides whether to
   * abort (block mode) or only record (warn mode).
   */
  expired({ now = Date.now() } = {}) {
    const out = [];
    for (const child of this.children.values()) {
      if (child.aborted) continue;

      if (child.waitingForPermissionSince !== null
        && now - child.waitingForPermissionSince > this.limits.permissionMs) {
        out.push({
          id: child.id,
          code: 'PERMISSION_TIMEOUT',
          elapsedMs: now - child.waitingForPermissionSince,
          limitMs: this.limits.permissionMs,
          reason: `child waited ${Math.round((now - child.waitingForPermissionSince) / 1000)}s on a `
            + 'permission prompt with no human to answer it; denied automatically'
        });
        continue;
      }

      if (now - child.startedAt > this.limits.wallClockMs) {
        out.push({
          id: child.id,
          code: 'WALL_CLOCK_EXCEEDED',
          elapsedMs: now - child.startedAt,
          limitMs: this.limits.wallClockMs,
          reason: `child ran ${Math.round((now - child.startedAt) / 60000)} minutes, above the `
            + `${Math.round(this.limits.wallClockMs / 60000)}-minute ceiling`
        });
        continue;
      }

      if (now - child.lastPartAt > this.limits.stallMs) {
        out.push({
          id: child.id,
          code: 'STALLED',
          elapsedMs: now - child.lastPartAt,
          limitMs: this.limits.stallMs,
          reason: `child produced nothing for ${Math.round((now - child.lastPartAt) / 60000)} minutes`
        });
      }
    }
    return out;
  }

  /** Mark a child aborted so it is not reported twice. */
  markAborted(id, code) {
    const child = this.children.get(id);
    if (child) child.aborted = code;
    return child;
  }

  get size() {
    return this.children.size;
  }
}

/**
 * Guard for one child, used by a scheduler that polls.
 *
 * Returns the reason string to abort, or undefined to keep waiting. Kept
 * separate from `ChildRegistry` so a caller can use the registry for
 * bookkeeping without adopting this policy.
 */
export function childTimeoutGuard(registry, id, { now = Date.now() } = {}) {
  const expired = registry.expired({ now }).find((entry) => entry.id === id);
  if (!expired) return undefined;
  registry.markAborted(id, expired.code);
  return expired.reason;
}

// ---------------------------------------------------------------------------
// Dispatch-contract guards
// ---------------------------------------------------------------------------
//
// These two lived in the plugin's own `index.js` and were NEVER carried into the
// v3 controller when it was rebuilt around the v3 guards. They stayed exported
// and unit-callable, so they looked alive while every dispatch bypassed them —
// a migration omission rather than a deletion.
//
// The cost was paid at the API instead of at preflight. Two failure classes in
// the measured corpus are exactly what they prevent:
//   - `Bridge route "ocp/..." runs a local CLI subprocess and cannot execute in
//     the foreground` (3 occurrences)
//   - `Effort contract: ... does not advertise reasoning_effort support`
//     (2 occurrences)
//
// They live HERE, not in `index.js`, because the controller imports this module:
// a guard that the chain can never reach is the defect being fixed.

/** Routes dispatched through a local CLI subprocess. */
export const BRIDGE_PREFIXES = ['ocp/'];

/** The only route that accepts `reasoning_effort` (probed: low/medium/high). */
export const EFFORT_CAPABLE = new Set(['hive/deepseek-ai/deepseek-v4.1-flash-1017']);

/** Levels the effort-capable route actually accepts. */
export const EFFORT_LEVELS = new Set(['low', 'medium', 'high']);

const DISPATCH_TOOL_NAMES = ['subagent', 'subagent_fork'];

/**
 * A bridge route cannot run in the foreground, and cannot take full access.
 *
 * @param {{name?: string, arguments?: object}} exec
 * @returns {string|undefined} denial reason, or undefined to allow
 */
export function bridgeWorkerGuard(exec) {
  if (!DISPATCH_TOOL_NAMES.includes(exec?.name)) return undefined;
  const args = exec.arguments || {};
  const model = String(args.model || '');
  if (!BRIDGE_PREFIXES.some((prefix) => model.startsWith(prefix))) return undefined;
  if (args.run_in_background === false) {
    return `Bridge route "${model}" runs a local CLI subprocess and cannot execute in the `
      + 'foreground. Set run_in_background: true or omit the field.';
  }
  if (args.permissions === 'danger-full-access') {
    return `Bridge route "${model}" runs OpenCode's own tools inside bwrap, so DSH permissions `
      + 'do NOT apply on that path. It cannot use full access. Scope the packet workspace '
      + 'instead, and expect the leaf to read/write files itself rather than asking for context.';
  }
  return undefined;
}

/**
 * `reasoning_effort` is only meaningful on the routes that advertise it.
 *
 * An omitted model means "inherit the parent route", which the host supports.
 * Resolving that to `''` and blocking was a false positive on the happy path —
 * the one route that accepts effort at all was refused when the field was
 * inherited.
 *
 * `undefined` is the only acceptable absence: null, '' and 0 are explicit values
 * the API treats as malformed or as a guess.
 *
 * @param {{name?: string, arguments?: object, agent?: object}} exec
 * @param {string} [parentModel] the model this session is actually on
 * @returns {string|undefined} denial reason, or undefined to allow
 */
export function effortContractGuard(exec, parentModel) {
  if (!DISPATCH_TOOL_NAMES.includes(exec?.name)) return undefined;
  const args = exec.arguments || {};
  const model = args.model ? String(args.model) : String(parentModel || '');
  const effort = args.reasoning_effort;

  if (effort === undefined) return undefined;
  if (effort === null || effort === '') {
    return 'Effort contract: omit reasoning_effort entirely rather than sending null or an '
      + 'empty string.';
  }
  if (!EFFORT_CAPABLE.has(model)) {
    return `Effort contract: "${model || '(inherited)'}" does not advertise reasoning_effort `
      + `support. Omit the field entirely (no empty string, default, null, auto, or guessed `
      + `level). Only ${[...EFFORT_CAPABLE].join(', ')} accept it.`;
  }
  if (typeof effort !== 'string' || !EFFORT_LEVELS.has(effort.trim())) {
    return `Effort contract: "${effort}" is not an advertised level for ${model}. `
      + `Use one of ${[...EFFORT_LEVELS].join(', ')} or omit the field.`;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// S4b — corrective hints
// ---------------------------------------------------------------------------
//
// ## What this is
//
// Every rule here describes a payload the API REJECTS after a full round trip,
// and every message names the exact repair so one retry is enough. These are
// not policy refusals: they are the error text the API would have returned,
// delivered before the call is paid for.
//
// ## The measured evidence
//
// `research/agentic-deepdive/DREAMING-LATEST.md` §3, last 7 days, 79 dispatches.
// Four of them used a BARE or unprefixed model id, which cannot resolve to a
// route:
//
//     | `gemini-3.8-flash`      | 2 | 2.5% |
//     | `claude-sonnet-5-5`     | 1 | 1.3% |
//     | `gemini-4-argon`        | 1 | 1.3% |
//     | `zai-org/glm-5.3-flash` | 1 | 1.3% |
//
// The same file shows `update_goal` is rare (1 call) and error-free, but the
// failure mode is structural rather than frequent: `objective` and
// `max_goal_rounds` are only meaningful on `action: "edit"`, and a model that
// has once seen them there keeps attaching them to every action. One refusal
// that names the accepted shape ends that.
//
// ## Ordering
//
// These run FIRST in the controller chain. They are the cheapest check (a few
// string comparisons, no filesystem, no clock) and the most actionable refusal,
// so a malformed payload never pays for a path walk or a review classification.

/**
 * Provider prefixes that name a resolvable route.
 *
 * Source of truth: `nine-api models` on the live gateway. `cbai/` (CodeBuddy
 * Intl) and `cx/` (Codex) were added 2026-11-18 when the roster moved onto
 * them. `ag/` stays listed even though the gateway now serves ZERO routes
 * under it: the prefix still parses, so a stale dispatch gets a clean upstream
 * 404 instead of a misleading "unrecognised prefix" suggestion here.
 */
export const KNOWN_MODEL_PREFIXES = ['ag/', 'zd/', 'hive/', 'oc/', 'ocp/', 'mmf/', 'cbai/', 'cx/'];

/**
 * `update_goal` actions that accept ONLY their own action-specific field.
 *
 * `edit` is the one action that legitimately carries `objective` and
 * `max_goal_rounds`; every other action rejects them.
 */
export const GOAL_EDIT_ONLY_FIELDS = ['objective', 'max_goal_rounds'];

/** `update_goal` actions that do not accept the edit-only fields. */
export const GOAL_NON_EDIT_ACTIONS = ['blocked', 'complete', 'pause', 'resume'];

/**
 * Repair table for bare ids, keyed by the id as it was actually dispatched.
 *
 * Values are the roster routes the id must be spelled as. Anything absent is
 * repaired by prefixing `ag/` and labelled as a guess — never silently.
 *
 * ## Rewritten 2026-11-18
 *
 * Every value used to point at `ag/*`. The gateway now serves ZERO `ag/*`
 * routes, so a "helpful" repair that suggested one sent the caller straight to
 * a 404. The table now points at measured-live routes only, and the entries
 * that had no live equivalent were REMOVED rather than left to rot.
 */
export const MODEL_REPAIRS = Object.freeze({
  'claude-sonnet-5-5': 'zd/claude-sonnet-5-5',
  'claude-sonnet-5-5-high': 'zd/claude-sonnet-5-5',
  'glm-5.3': 'hive/zai-org/glm-5.3-flash',
  'luna': 'cx/gpt-5.6-luna',
  'mimo-v2.6-flash': 'oc/mimo-v2.6-flash-free',
  'zai-org/glm-5.3-flash': 'hive/zai-org/glm-5.3-flash',
  'deepseek-v4.1-flash': 'hive/deepseek-ai/deepseek-v4.1-flash-1017',
  // The Gemini tier family is KEPT even though `ag/*` no longer resolves.
  //
  // These entries earn their three lines: a caller typing a bare Gemini id is
  // told that the TIER SUFFIX is what is missing — a specific, actionable
  // message — instead of being sent to the gateway for a 404. The route itself
  // is dead; the diagnostic is not.
  'gemini-4-hydrogen': 'ag/gemini-4-hydrogen-high',
  'gemini-4-hydrogen-high': 'ag/gemini-4-hydrogen-high',
  'gemini-4-hydrogen-xhigh': 'ag/gemini-4-hydrogen-xhigh',
  'gemini-4-hydrogen-medium': 'ag/gemini-4-hydrogen-medium',
  'gemini-4-hydrogen-low': 'ag/gemini-4-hydrogen-low',
  'gemini-4-argon': 'ag/gemini-4-argon',
  'gemini-4-argon-high': 'ag/gemini-4-argon-high',
  'gemini-3.8-flash': 'ag/gemini-3.8-flash',
  // Prefixed Claude ids for tiers whose `ag/*` route is gone. Kept for the same
  // diagnostic reason as the Gemini family above: the caller learns the exact
  // intended pair instead of a generic guess, and the live `zd/` route is still
  // reachable by typing its real id.
  'claude-sonnet-5-5-high': 'ag/claude-sonnet-5-5-high',
  'claude-opus-5-5-high': 'ag/claude-opus-5-5-high'
});

/**
 * Prefixed model ids that parse but cannot resolve.
 *
 * The Hydrogen tier table is kept verbatim: those ids are still well-formed
 * strings, and a caller that types one should be told the tier suffix is
 * mandatory rather than being sent to the gateway for a 404.
 */
export const UNSUFFIXED_MODEL_REPAIRS = Object.freeze({
  'ag/gemini-4-hydrogen':
    'Invalid subagent route: "ag/gemini-4-hydrogen" returns 404 upstream because an explicit '
    + 'thinking-tier suffix is required. Use { provider: "nine-router", model: '
    + '"ag/gemini-4-hydrogen-high" } (default), or "-xhigh", "-medium", "-low". '
    + 'NOTE: the whole `ag/*` prefix is no longer served by the gateway; use a live route '
    + 'from `nine-api models` instead.'
});

const VALID_HYDROGEN_ROUTES = new Set([
  'ag/gemini-4-hydrogen-high',
  'ag/gemini-4-hydrogen-xhigh',
  'ag/gemini-4-hydrogen-medium',
  'ag/gemini-4-hydrogen-low'
]);

function isNonCanonicalHydrogen(rawId) {
  const trimmed = rawId.trim().toLowerCase();
  if (!/(?:^|\/)gemini-4-hydrogen(?:$|[-_\s])/i.test(trimmed) && trimmed !== 'ag/gemini-4-hydrogen') {
    return false;
  }
  return !VALID_HYDROGEN_ROUTES.has(rawId);
}

/**
 * The high-quota alternative offered alongside a Claude route.
 *
 * Was `ag/claude-sonnet-4-6` — a route the gateway no longer serves at all,
 * which meant the "helpful alternative" in the refusal message was itself a
 * dead end. Points at the one live Claude route now.
 */
export const CLAUDE_HIGH_QUOTA_REPAIR = 'zd/claude-sonnet-5-5';

/** True when the id names a resolvable route. */
export function hasKnownModelPrefix(model) {
  const id = String(model ?? '');
  return KNOWN_MODEL_PREFIXES.some((prefix) => id.startsWith(prefix));
}

/**
 * Rule 1: an edit-only field on an action that rejects it.
 *
 * @returns {string|undefined}
 */
function updateGoalPayloadHint(args) {
  const action = args.action;
  if (!GOAL_NON_EDIT_ACTIONS.includes(action)) return undefined;

  const carried = GOAL_EDIT_ONLY_FIELDS.filter((field) => args[field] !== undefined);
  if (!carried.length) return undefined;

  const retryField = action === 'blocked' ? 'blocked_reason' : '<action-specific field>';
  return 'Invalid update_goal payload: omit "objective" and "max_goal_rounds" when action is '
    + `"${action}" (they are only allowed when action === "edit"). Retry with ONLY: `
    + `{ goal_id, revision, action: "${action}", ${retryField} }.`;
}

/**
 * Rule 2: only the root human-facing agent may create a goal.
 *
 * @param {object} context
 * @returns {string|undefined}
 */
function createGoalOriginHint(context) {
  if (context.origin !== 'subagent') return undefined;
  return 'create_goal is only permitted on the root human-facing agent. Do not call create_goal '
    + 'from a subagent; complete your assigned packet and return findings to the parent.';
}

/**
 * Rule 3: a dispatch whose model id cannot resolve to a route.
 *
 * ## Why an absent model is legal
 *
 * Omitting `model` means "inherit the parent route", which the host supports
 * and every role relies on. Blocking that would refuse the happy path — the
 * same false positive `effortContractGuard` already had to be fixed for.
 *
 * ## Why `provider` and `model` must now travel together (measured)
 *
 * This function used to let a prefixed id through WITHOUT `provider`, on the
 * argument that "the prefix is what makes an id resolvable; `provider` comes
 * from the roster". That argument was wrong, and the transcripts say so:
 *
 *   provider + model :  98 dispatches -> 76 ok
 *   model, no provider:   6 dispatches ->  0 ok
 *
 * All six failures were the same host error: "child LLM `provider` and `model`
 * must be supplied together". The host does NOT default the provider from the
 * prefix, so the old rule spent six API round-trips to learn something a string
 * comparison could have refused. (Audit 2026-11-12, Fase 2.)
 *
 * The mirror case — `provider` with no `model` — cannot resolve a route either.
 *
 * @param {string} model the value as dispatched
 * @param {object} args the dispatch arguments
 * @returns {string|undefined}
 */
function dispatchRouteHint(model, args) {
  // `undefined` is inheritance; `null`/`''` are explicit malformed values and
  // fall through to the repair message.
  if (model === undefined) return undefined;

  const id = String(model);
  const trimmed = id.trim();
  const lower = trimmed.toLowerCase();
  const provider = args && typeof args.provider === 'string' ? args.provider.trim() : '';

  // An id that cannot resolve is the MORE actionable refusal: the repair message
  // below names both the missing field and the corrected id in one round. Check
  // it first so a bare `claude-sonnet-5-5` is not answered with a pairing lecture.
  if (!hasKnownModelPrefix(id)) {
    if (hasKnownModelPrefix(lower) && isNonCanonicalHydrogen(id)) {
      return `Invalid subagent route: "${id}" returns 404 upstream (case/prefix/suffix mismatch). `
        + 'Use { provider: "nine-router", model: "ag/gemini-4-hydrogen-high" } (default), '
        + 'or "-xhigh", "-medium", "-low".';
    }
    const repaired = MODEL_REPAIRS[trimmed] || MODEL_REPAIRS[lower];
    const suggestion = repaired || `ag/${trimmed}`;
    const isGuess = !repaired;
    // A suggestion that itself points at a dead prefix is worse than no
    // suggestion: the caller follows it verbatim and lands on a 404. `ag/*` is
    // no longer served by the gateway, so those hints are flagged rather than
    // presented as the fix.
    const suggestsDead = String(suggestion).startsWith('ag/');
    const highQuota = String(suggestion).startsWith('ag/claude-')
      && suggestion !== CLAUDE_HIGH_QUOTA_REPAIR
      ? ` (or "${CLAUDE_HIGH_QUOTA_REPAIR}" for high-quota product/UI review)`
      : '';

    let message = 'Invalid subagent route. Supply BOTH provider: "nine-router" and the full '
      + `prefixed model id — did you mean { provider: "nine-router", model: "${suggestion}" }`
      + `${highQuota}?`;
    if (isGuess) {
      message += ` "${id}" is unrecognised, so the "ag/" prefix there is a guess: verify the route `
        + 'exists (nine-api models) before retrying.';
    }
    if (suggestsDead) {
      message += ' WARNING: the `ag/*` prefix is no longer served by the gateway (both Antigravity '
        + 'credentials were sanctioned). That hint is kept only to explain the expected shape — '
        + 'run `nine-api models` and pick a live route such as `zd/claude-sonnet-5-5`, '
        + '`cx/gpt-5.6-luna`, or `hive/deepseek-ai/deepseek-v4.1-flash-1017`.';
    }
    return message;
  }

  if (Object.hasOwn(UNSUFFIXED_MODEL_REPAIRS, id)) {
    return UNSUFFIXED_MODEL_REPAIRS[id];
  }

  if (isNonCanonicalHydrogen(id)) {
    return `Invalid subagent route: "${id}" returns 404 upstream because an exact allowlisted `
      + 'thinking-tier suffix is required. Use { provider: "nine-router", model: '
      + '"ag/gemini-4-hydrogen-high" } (default), or "-xhigh", "-medium", "-low".';
  }

  // The id resolves. The only remaining question is whether the host can route
  // it — and it cannot without `provider`. Measured: 6 of 6 such dispatches
  // failed with "provider and `model` must be supplied together".
  if (provider === '') {
    return 'Dispatch shape: `provider` and `model` must be supplied together. '
      + `Send { provider: "nine-router", model: "${id}" } — the host does not infer the `
      + 'provider from the model prefix, so a model without a provider always fails.';
  }

  return undefined;
}

/**
 * Corrective hints for a tool payload the API would reject.
 *
 * Runs FIRST in the controller chain: it is pure string work, it never touches
 * the filesystem, and it is the refusal a model can act on immediately.
 *
 * @param {{name?: string, arguments?: object, agent?: object}} exec
 * @param {{origin?: string}} [context] `origin` is the calling session's origin
 * @returns {string|undefined} the repair message, or undefined to allow
 */
export function evaluateToolContractHints(exec, context = {}) {
  const name = String(exec?.name ?? '');
  const args = exec?.arguments || {};

  if (name === 'update_goal') return updateGoalPayloadHint(args);
  if (name === 'create_goal') {
    // `origin` may be supplied directly (unit call) or read from the session
    // header (real exec), so the chain does not need to reshape the exec.
    const origin = context.origin ?? exec?.agent?.session?.header?.origin;
    return createGoalOriginHint({ origin });
  }
  if (name === 'subagent' || name === 'subagent_fork') {
    // Mirror case first: a provider with no model names no route at all, and
    // `dispatchRouteHint` returns early on `model === undefined` (inheritance).
    const providerOnly = typeof args.provider === 'string' && args.provider.trim() !== ''
      && args.model === undefined;
    if (providerOnly) {
      return 'Dispatch shape: `provider` was supplied without `model`. Send both — '
        + `{ provider: "${args.provider}", model: "<full prefixed id>" } — or omit both to `
        + 'inherit the parent route.';
    }
    return dispatchRouteHint(args.model, args);
  }
  return undefined;
}
