/**
 * Guard test harness.
 *
 * The plugin under test is imported READ-ONLY from its own repo. Nothing here
 * writes to it, and nothing here touches the network: a guard is a pure
 * decision function, so a test can call it directly once the runtime surface it
 * expects exists.
 *
 * What the harness fakes, and why each fake is shaped the way it is:
 *
 *   tools.guard(fn)  — the plugin captures its guard through this. The harness
 *                      keeps the captured function so a test can invoke it.
 *   sessions.get(id) — used by ownership checks to walk up the parent chain.
 *   RoutingState     — the plugin reads profile + delegation mode from it, so
 *                      the fake must expose the same two accessors.
 *   clock            — timeout behaviour is time-dependent; a real wait would
 *                      make the suite slow and flaky.
 *
 * Every helper returns a decision string (block) or undefined (allow), matching
 * the plugin's own contract, so a test asserts on behaviour rather than on
 * internal names.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const WORKSPACE_ROOT = join(HERE, '..');

/** Where the plugin lives. Override with ROUTING_PLUGIN for a fork/other checkout. */
export const PLUGIN_PATH = process.env.ROUTING_PLUGIN
  || join(WORKSPACE_ROOT, 'v3', 'plugin', 'index.js');

let cached = null;

/** Import the plugin once. Throws a message that names the path when absent. */
export async function loadPlugin() {
  if (cached) return cached;
  try {
    cached = await import(PLUGIN_PATH);
    return cached;
  } catch (error) {
    throw new Error(
      `cannot import the routing plugin from ${PLUGIN_PATH} (${error.code || error.message}). `
      + 'Set ROUTING_PLUGIN to the correct index.js path.'
    );
  }
}

/**
 * A session tree.
 *
 * `roots` are top-level sessions; every entry maps id -> {origin, parentSession}
 * so ownership checks can walk the chain exactly as the plugin does.
 */
export function makeSessions(tree = {}) {
  const store = new Map(Object.entries(tree));
  return {
    get: (id) => store.get(id),
    set: (id, header) => store.set(id, header),
    has: (id) => store.has(id)
  };
}

/** A fake top-level agent with a stable session id. */
export function makeAgent({ sessionId = 'root-session', model = 'ag/gemini-3.8-flash', origin = 'user' } = {}) {
  return {
    session: { id: sessionId, header: { origin, parentSession: null } },
    options: { model }
  };
}

/** A fake child agent, whose header points at its parent. */
export function makeChildAgent({ sessionId = 'child-session', parentSession = 'root-session', model = 'hive/deepseek-ai/deepseek-v4.1-flash-1017' } = {}) {
  return {
    session: { id: sessionId, header: { origin: 'subagent', parentSession } },
    options: { model }
  };
}

/**
 * A routing state the plugin can read.
 *
 * Mirrors the two accessors the guard actually calls; it is deliberately not a
 * full RoutingState, because a test that needs the real state machine should
 * construct the real class.
 */
/**
 * Fake routing state.
 *
 * The plugin used to expose three profiles; it now exposes one roster with a
 * single child cap. Tests that passed 'eco'/'balanced'/'critical' are kept
 * working through `CAP_ALIASES` so the suite still expresses the INTENT of each
 * case (one child vs two) instead of encoding a profile name that no longer
 * exists. A profile name is a UI detail; the cap is the behaviour under test.
 */
const CAP_ALIASES = { eco: 1, balanced: 2, critical: 2, default: 2 };

export function makeState({ profile = 'default', delegation = 'auto', cap = null } = {}) {
  const resolvedCap = cap ?? CAP_ALIASES[profile] ?? 2;
  return {
    currentProfile: profile,
    delegation,
    getProfile() { return { id: profile, maxActiveChildren: resolvedCap }; },
    setProfile(id) { this.currentProfile = id; },
    save() {}
  };
}

/**
 * Build a guard and hand back a function that evaluates one exec.
 *
 * Returns { guard, controller, dispose } so a test can also reach controller
 * state (has/set/reason) when the question is about the controller rather than
 * one decision.
 */
export async function makeGuard({
  profile = 'balanced',
  delegation = 'auto',
  sessions = makeSessions(),
  plugin = null,
  // The path guard ships in warn mode by default, so a test asserting a BLOCK
  // must ask for block explicitly rather than assume it.
  pathEnforce = 'block',
  workspaceRoot = process.cwd(),
  // `null` disables persistence entirely. Tests must never inherit the
  // operator's real state file: an earlier harness wrote to
  // ~/.dsh/routing-guard-state.json and poisoned later runs with children that
  // had never been dispatched in them.
  statePath = null,
  // The controller takes an `enforce` option ('block' | 'warn'). It was not
  // forwarded, so no test could ever exercise warn mode — which is how a real
  // bug (warn returning early and skipping the rest of the chain) survived.
  enforce = 'block'
} = {}) {
  const mod = plugin || await loadPlugin();
  const state = makeState({ profile, delegation });
  let captured = null;
  const tools = {
    guard(fn) {
      captured = fn;
      return () => { captured = null; };
    }
  };
  const controller = mod.delegationController(tools, sessions, state, { pathEnforce, workspaceRoot, statePath, enforce });
  if (typeof captured !== 'function') {
    throw new Error('plugin did not register a guard through tools.guard');
  }
  return {
    guard: captured,
    controller,
    state,
    sessions,
    dispose: () => controller.dispose?.(),
    /** Evaluate one tool call; returns the block reason or undefined. */
    evaluate: (exec) => captured(exec)
  };
}

/** Convenience: a subagent dispatch exec. */
/**
 * Convenience: a subagent dispatch exec.
 *
 * `callId` is included because the REAL host always provides one
 * (`ToolExecutionInput.callId`, dsh-tools/lib/types/index.d.ts:216) and it is
 * the only identity a guard has at dispatch time — a continuable `subagent`
 * returns in under a second, so the child session id does not exist yet.
 * A fake without it hides exactly the bug the release logic had.
 *
 * `exec.callId = null` disables it for a test that deliberately wants the
 * identity-less path.
 */
let callSeq = 0;
export function dispatchExec({
  agent, description = '', prompt = '', model, background = true, extra = {},
  callId = null
} = {}) {
  callSeq += 1;
  return {
    callId: callId === null ? `call-test-${callSeq}` : callId,
    name: 'subagent',
    arguments: {
      description,
      prompt,
      // The REAL host requires `provider` and `model` together: a model without
      // a provider fails with "child LLM `provider` and `model` must be supplied
      // together" (measured: 6 of 6 such dispatches failed, audit 2026-11-12).
      // The harness therefore mirrors the working shape, so a test that passes
      // here passes against the host. A fixture that omitted `provider` modelled
      // a dispatch that could never succeed, and 60+ tests were built on it.
      ...(model ? { provider: 'nine-router', model } : {}),
      ...(background !== undefined ? { run_in_background: background } : {}),
      ...extra
    },
    agent
  };
}

/**
 * A DELIBERATELY BROKEN dispatch: `model` with no `provider`.
 *
 * The host refuses this shape ("child LLM `provider` and `model` must be
 * supplied together" — measured 6 of 6 on 2026-11-12), so `dispatchExec` always
 * emits the healthy pair. That leaves no fixture for writing a negative test,
 * and a cross-family review flagged the drift risk: the next person testing
 * "model without provider must be refused" would have to hand-build the object
 * and might get the shape wrong.
 *
 * This helper exists so the broken shape has exactly one definition.
 *
 * @param {object} options same as `dispatchExec`, minus the provider injection
 */
export function brokenDispatchExec({
  agent, description = '', prompt = '', model = 'ag/gemini-3.8-flash', extra = {}, callId = null
} = {}) {
  callSeq += 1;
  return {
    callId: callId === null ? `call-broken-${callSeq}` : callId,
    name: 'subagent',
    arguments: {
      description,
      prompt,
      model,
      ...extra
    },
    agent
  };
}

/** Convenience: a plain tool exec (read/write/bash/...). */
export function toolExec({ agent, name = 'read', args = {} } = {}) {
  return { name, arguments: args, agent };
}

/**
 * Minimal assertion helpers, so a failing test prints the decision it got
 * instead of only "expected truthy".
 */
export function assertBlocked(decision, reasonPattern, label) {
  if (!decision) {
    throw new Error(`${label}: expected BLOCK, got ALLOW`);
  }
  if (reasonPattern && !reasonPattern.test(String(decision))) {
    throw new Error(`${label}: blocked but for the wrong reason.\n  expected match: ${reasonPattern}\n  got: ${decision}`);
  }
}

export function assertAllowed(decision, label) {
  if (decision) {
    throw new Error(`${label}: expected ALLOW, got BLOCK -> ${decision}`);
  }
}
