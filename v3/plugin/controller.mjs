/**
 * G1/G3 — a delegation controller that actually uses the v3 guards.
 *
 * ## Why this exists separately
 *
 * The plugin's `delegationController` closes over its own `isWorkTool` and
 * `selfReviewGuard`. Re-exporting a new guard does not reach inside that
 * closure — the same defect that made G0 rewrite 1 useless. The suite caught it
 * once already by calling the export and watching nothing change.
 *
 * So the controller is rebuilt here around the v3 guards, and the test harness
 * is pointed at THIS module rather than at the plugin's.
 *
 * ## What it adds over the plugin's version
 *
 * - dispatch shape (`@workspace:` for ocp routes) checked before anything else
 * - a real concurrency cap with slot reservation, released in `finally`
 * - child timeouts driven by an injected clock
 * - `workflow`/`ralph` blocked while delegation-only is on
 *
 * Each of those has a failing test in `test/guards/g1`/`g3` before the
 * implementation existed.
 */

import { evaluateReviewDispatch } from './review-gate.mjs';
import {
  CHILD_TIMEOUTS,
  ChildRegistry,
  bridgeWorkerGuard,
  effortContractGuard,
  evaluateToolContractHints,
  needsWorkspaceDirective,
  parseWorkspaceDirective
} from './dispatch-guard.mjs';
import { getDefaultRepeatTracker, readToolResult } from './repeat-guard.mjs';
import { pathGuard } from './path-guard.mjs';
import { family as familyOf } from './family.mjs';
import {
  StateStore, snapshot, pruneSnapshot, defaultStatePath, makeRestoredEntry
} from './persistence.mjs';

/** Tools that DO work rather than direct it. */
export const WORK_TOOLS = new Set(['bash', 'edit', 'write']);
export const WORK_TOOL_PREFIXES = ['mcp__puppeteer__', 'mcp__google_workspace__'];

/**
 * Tools that LAUNCH other work.
 *
 * `workflow` and `ralph` belong here and were missing: delegation-only blocked
 * the act of typing a file while permitting the act of orchestrating a swarm.
 * `subagent_fork` belongs here too — it spawns work like `subagent`.
 */
export const LAUNCH_TOOLS = new Set(['workflow', 'ralph', 'subagent', 'subagent_fork']);

export function isWorkTool(name) {
  if (WORK_TOOLS.has(String(name))) return true;
  return WORK_TOOL_PREFIXES.some((prefix) => String(name).startsWith(prefix));
}

export function isLaunchTool(name) {
  return LAUNCH_TOOLS.has(String(name));
}

/**
 * Slot accounting for active children.
 *
 * Reservation happens BEFORE the child exists, because the plugin's old
 * approach — counting sessions it observes — misses two cases: a resumed
 * `task_id` never emits a creation event, and three dispatches in one turn all
 * pass before any session appears.
 */
export class SlotBook {
  constructor() {
    this.owners = new Map(); // rootSessionId -> count
  }

  activeCount(rootId) {
    return this.owners.get(rootId) || 0;
  }

  reserve(rootId) {
    if (!rootId) throw new Error('reserve requires a root session id');
    const current = this.activeCount(rootId);
    this.owners.set(rootId, current + 1);
    return current + 1;
  }

  release(rootId) {
    const current = this.activeCount(rootId);
    if (current <= 1) {
      this.owners.delete(rootId);
      return 0;
    }
    this.owners.set(rootId, current - 1);
    return current - 1;
  }

  /** Release every slot held by a session, e.g. when it ends. */
  releaseAll(rootId) {
    this.owners.delete(rootId);
    return 0;
  }
}

/**
 * Build the delegation controller the harness drives.
 *
 * Signature mirrors the plugin's `delegationController(tools, sessions, state)`
 * so the harness can swap one for the other without changing its own shape.
 */
export function delegationController(tools, sessions, state = null, options = {}) {
  const enabled = new WeakSet();
  const roots = new Set();
  const overrides = new WeakMap();
  const slots = new SlotBook();
  // The registry and the path guard were exported but never called from here,
  // which made them decorative: a guard nothing invokes cannot guard anything.
  const children = new ChildRegistry();
  const workspaceRoot = options.workspaceRoot || process.env.ROUTING_WORKSPACE_ROOT || process.cwd();

  /**
   * The readiness gate, late-bound.
   *
   * `apply()` builds the controller first (it owns `tools.guard`) and the
   * protocol router afterwards (it owns `agent/pre-step`). Passing the router
   * through `options` is therefore impossible in the real wiring — the object
   * does not exist yet — so it arrives through a setter instead.
   *
   * A holder rather than a `let` keyed to `options` because the guard closure
   * captures it at registration time: mutating `options` later would work, but
   * it would also make the guard's behaviour depend on a caller's object, which
   * is exactly the kind of hidden coupling this file keeps out of the chain.
   */
  const readinessHolder = { router: options.protocolRouter || null };

  /**
   * The repeat tracker: the 4th identical failure of a call is refused.
   *
   * Injectable so a test can assert the counter directly instead of inferring
   * it from refusals, and so `apply()` can hand the SAME instance to the host's
   * `tools/result` listener — a tracker the chain consults but nothing feeds
   * would never see a failure.
   *
   * A module-level default is only safe because the tracker keys every counter
   * by session id, so two sessions sharing one process cannot interfere. It is
   * SHARED rather than per-controller because the guard chain and the host
   * `tools/result` listener are wired in different places: two instances would
   * mean the chain consults a tracker nothing feeds.
   */
  const repeatTracker = options.repeatTracker || getDefaultRepeatTracker();

  // Persistence is opt-in by path. Tests pass none, so nothing is written; a
  // deployed plugin gets the default under ~/.dsh, outside every workspace.
  //
  // The path is deliberately SHARED across processes: `StateStore.flush()`
  // merges by root instead of replacing the whole file, so one process cannot
  // erase another's live roots (measured: a root's write counter went 188 -> 42
  // with eight concurrent sessions). Partitioning by pid was tried and reverted
  // — it fixed the race but broke restore, because the pid changes every
  // restart, and surviving a restart is this file's whole purpose.
  const stateStore = options.statePath === null
    ? null
    : new StateStore(options.statePath || defaultStatePath());

  /** Persist what matters. Debounced inside the store. */
  const ownedRoots = new Set();

  function persist(now = Date.now()) {
    if (!stateStore) return;
    stateStore.save(snapshot({
      slots: slots.owners,
      reservedAt,
      children: [...children.children.values()],
      writesByRoot,
      reviewsByRoot,
      roots: [...ownedRoots],
      now
    }));
  }

  /**
   * Restore on startup: prune what cannot still be true, verify the rest.
   *
   * ## Why a nonzero write counter survives the idle window
   *
   * An independent cross-family review found this hole. `pruneSnapshot` drops a
   * counter row idle for more than 24 h, and `restore()` passed no
   * `activeRootIds` — so the protection depended entirely on a slot or child
   * having survived its own TTL. Crash, restart a day later with no surviving
   * children, and the parent's `writesByRoot` row is gone. `writesSince` then
   * reads 0, `classifyDispatch` rule 3 sees "the parent produced nothing", and
   * the parent's own output becomes reviewable by its own family — exactly the
   * failure the idle window exists to prevent, reachable by restart timing
   * alone.
   *
   * The fix does not need the host's live session list (which is unavailable
   * this early). A row that still carries a POSITIVE count is evidence that
   * un-reviewed work exists, and losing it is the dangerous direction, so it is
   * marked live. A zero row is not evidence of anything and is pruned normally.
   */
  function restore(now = Date.now()) {
    if (!stateStore) return { restoredChildren: 0, restoredSlots: 0 };
    const raw = stateStore.load();
    /**
     * Roots whose counter must not be pruned.
     *
     * `count > 0` only: a zero row says "nothing un-reviewed here", so dropping
     * it costs nothing. The set is built from the FILE, before pruning, because
     * after pruning the evidence is gone.
     */
    const liveRoots = new Set();
    for (const row of raw?.writes || []) {
      if (Array.isArray(row) && typeof row[1] === 'number' && row[1] > 0) liveRoots.add(String(row[0]));
    }
    for (const row of raw?.reviews || []) {
      if (Array.isArray(row) && typeof row[1] === 'number' && row[1] > 0) liveRoots.add(String(row[0]));
    }
    const pruned = pruneSnapshot(raw, {
      now,
      wallClockMs: CHILD_TIMEOUTS.wallClockMs,
      forgetMs: CHILD_TIMEOUTS.forgetMs,
      activeRootIds: liveRoots
    });
    if (!pruned) return { restoredChildren: 0, restoredSlots: 0 };

    let restoredSlots = 0;
    for (const entry of pruned.slots) {
      // A restored slot is only ever used to BLOCK: it is not released here,
      // because the safe direction after a crash is "assume the work is still
      // running". The reaper drops it once the TTL passes.
      slots.owners.set(entry.rootId, entry.count);
      restoredSlots += 1;
    }
    for (const entry of pruned.reservations) reservedAt.set(entry.key, entry.at);
    for (const entry of pruned.writes) writesByRoot.set(entry[0], entry[1]);
    for (const entry of pruned.reviews) reviewsByRoot.set(entry[0], entry[1]);

    let restoredChildren = 0;
    for (const child of pruned.children) {
      const entry = makeRestoredEntry(child);
      children.children.set(entry.id, {
        ...entry,
        lastPartAt: entry.startedAt,
        waitingForPermissionSince: null,
        aborted: child.aborted ?? null
      });
      restoredChildren += 1;
    }
    return { restoredChildren, restoredSlots };
  }

  /**
   * Mark restored children that the host confirms are still alive.
   *
   * ## Why this exists, and why it is separate from `restore()`
   *
   * `restore()` runs at construction time, before any session may be queried,
   * so every restored entry starts `verified: false`. Nothing ever verified
   * them, which meant the field was decorative: an entry stayed "unverified"
   * forever and blocked for the full ceiling.
   *
   * This is called once the host can answer. Only a session the host confirms
   * becomes verified; every other restored entry stays unverified and is then
   * released after the short grace window rather than the 120-minute ceiling.
   *
   * @param {Iterable<string>} liveSessionIds durable ids from `sessions.list()`
   * @returns {{verified: number, dropped: number}}
   */
  function verifyRestoredAgainst(liveSessionIds) {
    const known = new Set();
    for (const item of liveSessionIds || []) {
      // `sessions.list()` returns Session objects, not ids. Accepting both here
      // is what makes the call site hard to get wrong — the earlier defect was
      // comparing internal `root#1` keys with Session objects, which never match.
      if (typeof item === 'string') known.add(item);
      else if (item && typeof item.id === 'string') known.add(item.id);
    }
    let verified = 0;
    let dropped = 0;
    for (const [id, child] of [...children.children]) {
      const isRestored = child.verified === false;
      if (!isRestored) continue;
      if (child.sessionId && known.has(child.sessionId)) {
        child.verified = true;
        verified += 1;
      } else if (!child.sessionId) {
        // Nothing to match on: leave it unverified so the grace window applies.
        continue;
      } else if (!known.has(child.sessionId)) {
        // The host says this session is gone; the child cannot be running.
        children.children.delete(id);
        const root = id.split('#')[0];
        ownedRoots.add(root);
        if ((slots.activeCount(root) || 0) > liveChildCount(root)) slots.release(root);
        dropped += 1;
      }
    }
    if (verified || dropped) persist();
    return { verified, dropped };
  }

  let restoredOnStart = { restoredChildren: 0, restoredSlots: 0 };
  // Slots are reserved here but released by the caller, and a caller that
  // forgets (or a child that dies without a callback) would deadlock the
  // session after N dispatches — measured: 2 dispatches, then blocked forever.
  // A reservation therefore carries a deadline of its own and is reaped on the
  // next guard evaluation. The cap is a liveness guard, not an accounting one.
  const reservedAt = new Map(); // `${root}|${seq}` -> timestamp
  let reserveSeq = 0;
  const slotTtlMs = Number(process.env.ROUTING_SLOT_TTL_MS || CHILD_TIMEOUTS.wallClockMs);

  /**
   * How long a restored child that could not be verified keeps blocking.
   *
   * A restored entry with no `sessionId` cannot be matched against
   * `sessions.list()`, so there is no evidence either way. Blocking forever is
   * wrong (a restart at the wrong moment costs two hours of capacity);
   * allowing immediately is also wrong (a genuinely running child would lose
   * its slot). A short grace window is the middle: long enough for a real child
   * to finish or be re-bound, short enough that a crash does not strand the
   * session.
   */
  const restoredUnverifiedMs = Number(process.env.ROUTING_RESTORED_GRACE_MS || 90 * 1000);

  /**
   * How many children of this root are still genuinely running.
   *
   * This is the AUTHORITY for the cap, not `slots.owners`. The two used to be
   * tracked in parallel, and they could disagree: a slot was released only by
   * `reapStaleSlots`, which walks `reservedAt` — so once a reservation aged out
   * (or was pruned on restore) while its slot survived, `activeCount` stayed
   * high forever and the session locked itself after two dispatches.
   *
   * Measured on the live install: a 30-hour-old slot still blocked, far past the
   * 120-minute TTL. Deriving the count from the child registry removes the class
   * of bug: a child has a deadline, so its slot has one too.
   */
  function liveChildCount(root, now = Date.now()) {
    const prefix = `${root}#`;
    let live = 0;
    for (const [id, child] of children.children) {
      if (!id.startsWith(prefix)) continue;
      if (child.aborted) continue;
      if (now - child.startedAt > CHILD_TIMEOUTS.wallClockMs) continue;
      // A restored entry that could NOT be matched to a live session is not
      // evidence that the work is still running: the process that held it
      // died. Holding it for the full 120-minute ceiling is what made a restart
      // cost two hours of capacity. It keeps blocking for a short grace window
      // measured from when THIS process restored the file (not from when the
      // child started — a child that died long ago would otherwise be released
      // instantly, before the host could confirm anything).
      if (child.verified === false && !child.sessionId) {
        const grace = restoredUnverifiedMs;
        const sinceRestore = restoredAt ? now - restoredAt : 0;
        if (sinceRestore > grace) continue;
      }
      live += 1;
    }
    return live;
  }

  /** Drop children that can no longer be running, and their reservations. */
  function reapFinishedChildren(now = Date.now()) {
    let reaped = 0;
    for (const [id, child] of [...children.children]) {
      if (!child.aborted && now - child.startedAt <= CHILD_TIMEOUTS.wallClockMs) continue;
      children.children.delete(id);
      const root = id.split('#')[0];
      ownedRoots.add(root);
      // Release the matching slot so the two views converge again.
      if ((slots.activeCount(root) || 0) > (liveChildCount(root, now) || 0)) slots.release(root);
      reaped += 1;
    }
    for (const [key, at] of [...reservedAt]) {
      if (now - at <= slotTtlMs) continue;
      reservedAt.delete(key);
      reaped += 1;
    }
    // Reconcile any slot that outlived its children (e.g. restored from a file
    // written by an older version).
    for (const root of [...slots.owners.keys()]) {
      const live = liveChildCount(root, now);
      const held = slots.activeCount(root);
      for (let i = held; i > live; i -= 1) slots.release(root);
    }
    return reaped;
  }

  function reapStaleSlots(now = Date.now()) {
    return reapFinishedChildren(now);
  }
  // Writes the parent has performed since its last review dispatch. This is the
  // structural signal that makes review detection independent of vocabulary:
  // a parent that has already produced something and then asks for examination
  // is delegating a review, whatever words it chooses.
  const writesByRoot = new Map();
  const reviewsByRoot = new Map();

  /**
   * Session ids that reported `subagent/end` before their launch was bound.
   *
   * A fast child can finish before its `tools/result` is observed, so the end
   * arrives with no matching entry. Dropping it would hold the slot for the
   * full reaper TTL — the original bug in miniature. Release happens when the
   * binding is made instead.
   */
  const endedSessions = new Set();

  /**
   * Review dispatches launched but not yet finished, per root.
   *
   * The write counter used to be reset the moment a reviewer was DISPATCHED, so
   * a reviewer that crashed, timed out, or was interrupted left the parent
   * believing its output had been examined. Counting outstanding reviews here
   * lets `endSession` close the cycle only when one actually completes.
   */
  const pendingReviews = new Map();

  /**
   * When THIS process restored the state file.
   *
   * The grace window for an unverifiable restored child must be measured from
   * here, not from the child's original `startedAt`. A child that died three
   * hours ago would otherwise be released instantly at restart, with no window
   * at all — and a child that was genuinely still running would lose its slot
   * before the host could confirm it. The grace is "time since we started
   * looking", not "time since the child was launched".
   */
  let restoredAt = 0;

  // Everything restore() touches now exists, so the call is safe here.
  restoredAt = Date.now();
  restoredOnStart = restore();
  const enforcement = options.enforce || process.env.ROUTING_ENFORCE || 'block';
  /**
   * Where guard decisions go.
   *
   * Defaults to a no-op, but `apply()` installs a ledger sink so a `warn`-mode
   * rollout can actually be measured. Held in a mutable binding rather than
   * closed over directly so the sink can be attached after construction — the
   * controller is built before the ledger path is known.
   */
  let record = options.record || (() => {});
  // Attach the sink to the tracker eagerly too, so an explicitly injected
  // `record` option is honoured for repeat-guard ledger entries in the same
  // construction. `setRecordSink` covers the later `apply()` binding.
  if (repeatTracker.record === null || repeatTracker.record === undefined) {
    if (typeof options.record === 'function') repeatTracker.record = options.record;
  }
  function setRecordSink(sink) {
    if (typeof sink !== 'function') return;
    record = sink;
    // The tracker is built before the ledger path is known, so its report sink
    // is attached here too. Without this every repeat-guard block would be
    // invisible in the ledger — a guard that acts but cannot be audited.
    // An explicitly injected sink is never overwritten.
    if (!repeatTracker.record) repeatTracker.record = sink;
  }

  // ── child outcome instrumentation (Fase 1) ────────────────────────────────
  //
  // The 2026-11-12 orchestration audit could measure how OFTEN the parent
  // delegated (104 of 7,641 calls) but not whether any of it mattered: a child
  // that ran, produced a report, and was then ignored looked identical to one
  // that unblocked the parent. Every proposed delegation change was therefore
  // unfalsifiable.
  //
  // Two ledger events close that gap:
  //
  //   child-outcome  written when a child reaches a terminal state. Carries the
  //                  identity the audit had to reconstruct by hand: root, child,
  //                  callId (the join key), tool, model, family, and whether the
  //                  packet was classified a review.
  //   child-used     written once, CHILD_USE_WINDOW parent tool calls after the
  //                  outcome, saying whether the parent then touched a path the
  //                  child named in its final message.
  //
  // Bounded on purpose: the pending map is capped and a window is force-closed
  // by the next outcome for the same root, so a long-lived process cannot
  // accumulate watchers. Nothing here can block a tool call — instrumentation
  // that can refuse work is a guard, and this is not one.
  const CHILD_USE_WINDOW = Number(options.childUseWindow) > 0 ? Number(options.childUseWindow) : 10;
  const MAX_PENDING_USES = 64;
  /** callId -> { callId, rootId, childSessionId, paths:Set, seen:number, done:boolean } */
  const pendingUses = new Map();
  /** childSessionId -> final text, captured by the host on subagent/end. */
  const childFinalText = new Map();

  /** Extract file-ish paths a child claimed to have produced or read. */
  function pathsNamedIn(text) {
    const found = new Set();
    if (typeof text !== 'string' || text.length === 0) return found;
    // Bound the scan: this runs on every root tool result, and a 200k-char dump
    // would pay a full regex pass on the hot path for paths it will never need.
    if (text.length > 20000) text = text.slice(0, 20000);
    // Deliberately conservative: a path needs a slash and a plausible segment.
    // A looser rule would count prose ("and/or") as usage and invent signal.
    // Extension must be >=2 chars: without the bound, prose like "and/or"
    // matched as a two-segment "path", which is exactly the false positive the
    // conservative rule above claims to avoid (caught in cross-family review).
    const re = /(?:^|[\s`'"(\[])((?:[\w.@-]+\/)+[\w.@-]+\.[A-Za-z0-9]{2,})/g;
    let match = re.exec(text);
    while (match !== null) {
      found.add(match[1]);
      if (found.size >= 64) break;
      match = re.exec(text);
    }
    return found;
  }

  function normalisePath(value) {
    return String(value || '').replace(/\\/g, '/').replace(/^\.\//, '').trim();
  }

  /** Close one watcher and write its verdict exactly once. */
  function closeUse(watcher, why) {
    if (!watcher || watcher.done) return null;
    watcher.done = true;
    pendingUses.delete(watcher.callId);
    const entry = {
      ts: new Date().toISOString(),
      kind: 'child-used',
      rootId: watcher.rootId,
      childSessionId: watcher.childSessionId,
      callId: watcher.callId,
      parentUsedChildArtifact: watcher.matched === true,
      matchedPath: watcher.matchedPath || null,
      pathsNamedByChild: watcher.paths.size,
      parentCallsObserved: watcher.seen,
      window: CHILD_USE_WINDOW,
      closedBy: why
    };
    record(entry);
    return entry;
  }

  function addPendingUse(watcher) {
    // Bound the map. An overwrite is fine: the oldest watcher is already the
    // least informative and its window is nearly expired.
    if (pendingUses.size >= MAX_PENDING_USES) {
      const oldest = pendingUses.keys().next().value;
      const stale = pendingUses.get(oldest);
      if (stale) closeUse(stale, 'evicted');
    }
    pendingUses.set(watcher.callId, watcher);
  }

  /**
   * Write the `child-outcome` entry and open a use-window for it.
   *
   * Emitted for EVERY terminal state, including aborted and errored children:
   * a failed dispatch is the most expensive kind and dropping it would make the
   * failure tax invisible — the exact blind spot the audit paid for.
   *
   * `callId` is the join key. It is the only identity available at dispatch time
   * and the only one the ledger can correlate against the parent's tool traffic.
   *
   * @param {object} child the ChildRegistry entry
   * @param {{sessionId: string, stopReason: string}} terminal
   * @returns {object|null} the ledger entry, or null when the child is unusable
   */
  function emitChildOutcome(child, terminal) {
    if (!child || !child.id) return null;
    const callId = child.callId || null;
    const childSessionId = terminal.sessionId || child.sessionId || null;
    const rootId = String(child.id).split('#')[0];
    const model = child.model || null;

    const entry = {
      ts: new Date().toISOString(),
      kind: 'child-outcome',
      rootId,
      childSessionId,
      callId,
      tool: child.tool || null,
      model,
      family: model ? familyOf(model) : null,
      classifiedReview: child.isReview === true,
      isWorkflow: child.isWorkflow === true,
      stopReason: terminal.stopReason || 'unknown'
    };

    // Do NOT sweep sibling watchers here.
    //
    // An earlier version closed every open watcher for this root as
    // "superseded", to be sure a one-child session still got its verdict. That
    // was wrong once the cap allows TWO concurrent children: when child B
    // finished while child A was still being worked on, A's window was closed
    // early and A's `child-used` recorded `parentUsedChildArtifact: false` — a
    // false negative that would have made investigation offload look useless.
    //
    // Each watcher is bounded on its own instead: by its own 10-call window, by
    // the eviction cap, and by the process ending. A verdict is therefore always
    // written exactly once, and never at a sibling's expense.

    if (callId && childSessionId) {
      addPendingUse({
        callId,
        rootId,
        childSessionId,
        paths: childFinalText.get(childSessionId) || new Set(),
        seen: 0,
        matched: false,
        matchedPath: null,
        done: false
      });
      // The text may already have been captured before the child ended.
      childFinalText.delete(childSessionId);
    }

    record(entry);
    return entry;
  }

  function wantedFor(agent) {
    const override = overrides.get(agent);
    if (override !== undefined) return override;
    const mode = state?.delegation ?? 'auto';
    if (mode === 'on') return true;
    if (mode === 'off') return false;
    return state?.getProfile?.().id === 'critical';
  }

  function ownedChild(agent) {
    let session = agent?.session;
    const seen = new Set();
    while (session?.header?.origin === 'subagent') {
      const parent = session.header.parentSession;
      if (roots.has(parent)) return true;
      if (!parent || seen.has(parent)) break;
      seen.add(parent);
      session = sessions?.get(parent);
    }
    return false;
  }

  function sync(agent) {
    if (!agent?.session?.id || agent.session.header?.origin === 'subagent') return;
    if (wantedFor(agent)) {
      enabled.add(agent);
      roots.add(agent.session.id);
    } else if (!overrides.has(agent)) {
      enabled.delete(agent);
      roots.delete(agent.session.id);
    }
  }

  if (typeof tools?.guard !== 'function') {
    throw new Error('Native tools.guard is required for strict delegation');
  }

  function enforceOrRecord(verdict, context) {
    if (verdict.decision !== 'block') return undefined;
    if (enforcement === 'warn') {
      record({ ts: new Date().toISOString(), enforced: false, ...context, ...verdict });
      return undefined;
    }
    return verdict.reason;
  }

  const dispose = tools.guard((exec) => {
    sync(exec.agent);
    const sessionId = exec.agent?.session?.id;


    // 0a. Corrective hints (S4b). FIRST because they are the cheapest check —
    //     pure string work, no filesystem, no clock — and the most actionable
    //     refusal: the message names the exact repaired payload. A dispatch with
    //     a bare model id (`claude-sonnet-5-5`, measured four times in seven
    //     days) is refused here instead of at the API.
    const hint = evaluateToolContractHints(exec, {
      origin: exec.agent?.session?.header?.origin
    });
    if (hint) return hint;

    // 0. Path boundary. Runs first because it applies to ordinary tools, not
    //    only to dispatches, and a write outside the workspace is the one
    //    mistake a later check cannot undo.
    const pathVerdict = pathGuard(exec, workspaceRoot, {
      enforce: options.pathEnforce || process.env.ROUTING_PATH_ENFORCE || 'warn',
      record
    });
    if (pathVerdict) return pathVerdict;

    // 0b. Pre-write readiness gate (WP-3). Application code under `src/` or
    //     `app/` may not be written until Stage 0 happened: the agent asked the
    //     human ONE round of questions, or a spec already exists, or the human
    //     said to skip it.
    //
    //     Owned by `protocol-router`, not registered here: a second owner of
    //     `tools.guard` is how a guard goes live twice. It is called through an
    //     optional accessor so this module keeps working when the router is
    //     absent (older installation), and it ABSTAINS rather than throws —
    //     a readiness check that can take the edit tool down is worse than none.
    //
    //     The try/catch is here and not only inside the router because this is
    //     the boundary: `checkWrite` is an OPTIONAL collaborator that a future
    //     version, a test double, or a partially-initialised router may
    //     implement badly. Trusting it to be total would make every `write`
    //     failure look like a routing bug instead of a router bug.
    if (typeof readinessHolder.router?.checkWrite === 'function') {
      let readiness;
      try {
        readiness = readinessHolder.router.checkWrite({ agent: exec.agent, exec });
      } catch (error) {
        record({
          ts: new Date().toISOString(),
          kind: 'readiness-gate-threw',
          message: String(error && error.message ? error.message : error).slice(0, 200),
          note: 'the router abstained for this call; the write is allowed'
        });
        readiness = undefined;
      }
      if (readiness) return readiness;
    }

    // 1. Repeat guard. The same call failing with the same error four times is
    //    a loop, and it is refused BEFORE the review gate and the cap so it
    //    costs neither a classification nor a slot. The whitelist inside the
    //    tracker keeps `read`/`grep`/`bash` free, so a TDD red->green loop is
    //    never blocked by its own failing runs.
    const repeatVerdict = repeatTracker.check({
      sessionId,
      toolName: exec.name,
      mode: enforcement
    });
    if (repeatVerdict) return repeatVerdict;


    // 2. Delegation-only: work tools and launch tools are blocked at the root.
    if (enabled.has(exec.agent)) {
      if (isWorkTool(exec.name)) {
        return 'Delegation-only: parent work tools are blocked while this mode is on. '
          + 'Delegate the task to a worker instead — reading, searching and coordination still work.';
      }
      if (isLaunchTool(exec.name) && exec.name !== 'subagent' && exec.name !== 'subagent_fork') {
        return 'Delegation-only: launching bulk work (workflow/ralph) is blocked while this mode is on. '
          + 'Dispatch one bounded subagent instead.';
      }
    }

    // 3. Descendants cannot launch or resume agents.
    if (ownedChild(exec.agent) && isLaunchTool(exec.name)) {
      return 'Delegation-only ownership: descendants cannot launch or resume agents. '
        + 'Return evidence and let the parent coordinate the next packet.';
    }

    // 4. Cross-family review gate. Runs BEFORE the cap so a rejected review
    //    never consumes a slot; reserving first meant two rejected dispatches
    //    exhausted the cap permanently. Measured, not theorised.
    const args = exec.arguments || {};
    // 4. Cross-family review gate (shape is checked INSIDE it, first).
    //
    // `evaluateReviewDispatch` already runs `evaluateDispatchShape` before the
    // classification, so a malformed packet is refused for the cheaper reason
    // and the @workspace rule is not duplicated here.
    //
    // It runs BEFORE the cap so a rejected dispatch never consumes a slot
    // (reserving first meant two rejected dispatches exhausted the cap
    // permanently — measured, not theorised).
    const parentModel = exec.agent?.options?.model;
    const childModel = args.model || parentModel;
    const isDispatch = exec.name === 'subagent' || exec.name === 'subagent_fork';
    /**
     * `workflow` is a launcher too, but a structural one.
     *
     * ## Why it is counted but NOT gated
     *
     * `workflow` calls `subagents.start(...)` directly
     * (`dsh-workflow-ptc/lib/index.js:328`), so the agents it spawns never pass
     * through `tools.guard`. The host exposes `workflow/start`,
     * `workflow/agent-start`, `workflow/agent-end` and `workflow/end`, and ALL
     * FOUR are `@mode emit` — observers that cannot refuse
     * (`dsh-workflow/lib/types/index.d.ts:24,52,60,70`). `WorkflowAgentInfo`
     * also carries no model (`types.d.ts:87-96`).
     *
     * So a PRE-FLIGHT gate driven by the workflow EVENT DATA is not
     * implementable: the events cannot refuse, and neither `WorkflowAgentInfo`
     * nor `SubagentRunInfo` carries a model. Classifying the script text by
     * keyword is worse than nothing — ordinary workflows name a phase "review".
     *
     * What IS implementable, and what this branch does, is the concurrency cap:
     * `workflow` is a tool call, the guard sees it, and the slot is released on
     * `workflow/end`.
     *
     * ## What a future phase could still do (not claimed as done)
     *
     * A reviewer pointed out three other seams that exist in the host:
     *   - `SubagentRuntime.registerProvider` (`dsh-subagent/lib/types/index.d.ts:276`)
     *     allows WRAPPING the `spawn` provider, which would see each child's
     *     request before it starts — a real pre-flight gate for workflow children;
     *   - `subagent/start` fires for workflow children too, with `childId`;
     *   - `SubagentRuntime.interrupt(id, authority)` can stop one afterwards,
     *     which makes a POST-HOC gate possible (spawn, classify, interrupt).
     *
     * None of those are implemented. Saying "a workflow gate is impossible"
     * would be false; saying "it is not implemented, and the event-data path
     * cannot do it" is accurate.
     */
    const isWorkflow = exec.name === 'workflow';
    const isLaunch = isDispatch || isWorkflow;
    let reviewDispatch = false;
    if (isDispatch) {
      const root = sessionId || 'anonymous-root';
      const writesSince = writesByRoot.get(root) || 0;
      const verdict = evaluateReviewDispatch({
        parentModel, childModel, args, writesSince, tool: exec.name
      });
      if (verdict.decision === 'block') {
        const gateDecision = enforceOrRecord(verdict, { kind: 'review-gate', parentModel, childModel, writesSince });
        if (gateDecision) return gateDecision;
        // In `warn` mode this is undefined and evaluation CONTINUES. Returning
        // it unconditionally used to exit the whole guard: a warned-about review
        // skipped the contract guard, the cap, and the slot reservation, so the
        // dispatch ran with no slot accounting at all.
      }
      // A review dispatch is only CLASSIFIED here. Nothing is counted yet: a
      // reviewer refused by a later guard (contract, cap) never runs, so
      // counting it would leave `pendingReviews` permanently above zero and the
      // work cycle could never close again. The count is applied at the very
      // end of the chain, together with the slot reservation, and it is tied to
      // the CHILD so a worker finishing cannot close a reviewer's cycle.
      reviewDispatch = Boolean(verdict.reviewed);
    }

    // 4b. Dispatch contract. Restored after being dropped in the v3 migration:
    // both guards existed and were tested in isolation, but the chain never
    // called them, so 5 measured dispatch failures were paid for at the API
    // instead of being refused at preflight.
    //
    // Ordered AFTER the workspace/shape check so a packet that is malformed AND
    // carries a bad effort is refused for the cheapest, most actionable reason.
    if (isDispatch) {
      const contractBlock = bridgeWorkerGuard(exec)
        || effortContractGuard(exec, parentModel);
      if (contractBlock) return contractBlock;
    }

    // 5. A write that reached this point was allowed, so it counts. Recording
    //    before the delegation-only check counted BLOCKED writes, which made a
    //    parent that never wrote anything look like it had produced output.
    if (isWorkTool(exec.name) && sessionId && !ownedChild(exec.agent)) {
      ownedRoots.add(sessionId);
      writesByRoot.set(sessionId, (writesByRoot.get(sessionId) || 0) + 1);
      persist();
    }

    // 6. Concurrency cap, reserved LAST so nothing earlier can leak it.
    if (isLaunch) {
      const now = exec._slotNow ?? Date.now();
      reapStaleSlots(now);
      const max = state?.getProfile?.().maxActiveChildren ?? 2;
      const root = sessionId || 'anonymous-root';
      // Derived from live children, not from a parallel counter.
      const active = liveChildCount(root, now);
      slots.owners.set(root, active);
      if (active >= max) {
        // The wording matters, and it was measured: the old text said "Collect
        // or interrupt one before dispatching another", which reads as "go and
        // check on them". `list_agents` was then called 192 times across 25
        // sessions — a poll loop the refusal itself invited. The host already
        // notifies the parent when a child settles, so the honest instruction is
        // to do something else and wait.
        return `Concurrency cap: ${active} child(ren) already active on this session and the `
          + `profile allows ${max}. Do not poll for them — you are notified when a child settles. `
          + 'Start the next dispatch from that notification, or interrupt one if it is stuck.';
      }
      ownedRoots.add(root);
      slots.reserve(root);
      reserveSeq += 1;
      reservedAt.set(`${root}|${reserveSeq}`, now);
      // Track the child so the timeout rules have something to act on. The
      // callId is recorded because it is the ONLY identity the guard has right
      // now: a continuable `subagent` returns in <0.5 s and the child session
      // id arrives later, on `subagent/start`.
      const childId = `${root}#${reserveSeq}`;
      const launchCall = exec.callId || exec.callID || exec.id || null;
      children.start(childId, { model: childModel, now, callId: launchCall });
      // Remember which launcher owns the slot: their completion events differ.
      const started = children.children.get(childId);
      if (started) {
        started.tool = exec.name;
        // Only now, after every guard has passed, does this dispatch count as a
        // review. `isReview` marks the CHILD, so a worker completing later
        // cannot close the reviewer's cycle.
        started.isReview = reviewDispatch;
        started.isWorkflow = isWorkflow;
      }
      if (reviewDispatch) {
        reviewsByRoot.set(root, (reviewsByRoot.get(root) || 0) + 1);
        pendingReviews.set(root, (pendingReviews.get(root) || 0) + 1);
      }
      persist(now);
    }

    return undefined;
  });

  /**
   * Free the slot held by ONE specific child.
   *
   * ## Why this is a closure, not a method
   *
   * Host event listeners are registered as bare function references
   * (`ctx.on('subagent/end', controller.endSession)`), so `this` is undefined
   * inside them. An earlier version called `this.release(...)` and threw
   * `Cannot read properties of undefined (reading 'release')` exactly that way —
   * caught by probing the destructured call, not by the suite.
   *
   * ## Why it takes an id, not a root
   *
   * The previous version deleted the FIRST entry with this root's prefix, which
   * is the OLDEST child rather than the one that finished. When child #2
   * finished before child #1 it removed #1's live entry, losing its deadline,
   * and kept the finished #2 counted for the full TTL.
   *
   * @param {string} idOrRootId durable session id, tool call id, or `root#seq`
   * @returns {number} children still held by that root after the release
   */
  function releaseChild(idOrRootId) {
    if (!idOrRootId) return 0;
    const key = String(idOrRootId);

    let targetId = null;
    if (children.children.has(key)) {
      targetId = key;
    } else {
      const bySession = children.findBySessionId(key);
      if (bySession) targetId = bySession.id;
      else {
        const byCall = children.findByCallId(key);
        if (byCall) targetId = byCall.id;
      }
    }

    if (!targetId) {
      const prefix = `${key}#`;
      const candidates = [...children.children.keys()].filter((c) => c.startsWith(prefix));
      if (candidates.length === 0) return slots.activeCount(key);
      // Compatibility path only. Freeing an arbitrary entry may delete a child
      // that is still running, so it is recorded rather than done silently.
      targetId = candidates[0];
      record({
        ts: new Date().toISOString(),
        kind: 'release-imprecise',
        rootId: key,
        freed: targetId,
        liveAlternatives: candidates.length - 1,
        note: 'released by root id; the caller could name the child instead'
      });
    }

    const root = targetId.split('#')[0];
    ownedRoots.add(root);
    children.children.delete(targetId);
    for (const reservation of [...reservedAt.keys()]) {
      if (reservation.startsWith(`${root}|`)) {
        reservedAt.delete(reservation);
        break;
      }
    }
    const after = slots.release(root);
    persist();
    return after;
  }

  return {
    dispose,
    sync,
    slots,
    has(agent) {
      sync(agent);
      return enabled.has(agent);
    },
    reason(agent) {
      if (overrides.has(agent)) return 'override';
      const mode = state?.delegation ?? 'auto';
      if (mode === 'on') return 'mode:on';
      if (mode === 'off') return 'mode:off';
      return state?.getProfile?.().id === 'critical' ? 'profile:critical' : 'mode:auto';
    },
    set(agent, on) {
      if (!agent?.session || agent.session.header?.origin === 'subagent') {
        throw new Error('Delegation toggle requires a top-level agent');
      }
      if (!agent.session.id) throw new Error('Delegation ownership requires a native session id');
      overrides.set(agent, on);
      if (on) {
        enabled.add(agent);
        roots.add(agent.session.id);
      } else {
        enabled.delete(agent);
        roots.delete(agent.session.id);
      }
    },
    clear(agent) {
      overrides.delete(agent);
      sync(agent);
    },
    /**
     * Release the slot held by ONE specific child.
     *
     * Accepts a durable session id (what `subagent/end` reports), a tool call id
     * (all the guard has at dispatch time), or the internal `root#seq` key.
     * See `releaseChild` above for the matching rules.
     *
     * @returns {number} children still held by that root after the release
     */
    release(idOrRootId) {
      return releaseChild(idOrRootId);
    },

    /**
     * Capture the child's final message so `child-used` has something to look for.
     *
     * The host owns the transcript; this only stores the text the audit needs.
     * Bounded because a runaway loop of children would otherwise keep every
     * final message in memory for the life of the process.
     *
     * @param {{childSessionId?: string, text?: string}} info
     * @returns {number} how many paths were extracted (0 when nothing usable)
     */
    recordChildFinalText(info = {}) {
      const childSessionId = info.childSessionId || info.id || null;
      if (!childSessionId) return 0;
      const paths = pathsNamedIn(info.text);
      if (childFinalText.size >= 128 && !childFinalText.has(childSessionId)) {
        const oldest = childFinalText.keys().next().value;
        childFinalText.delete(oldest);
      }
      childFinalText.set(childSessionId, paths);
      // A watcher may already be waiting for this text.
      for (const watcher of pendingUses.values()) {
        if (watcher.childSessionId !== childSessionId || watcher.done) continue;
        if (watcher.paths.size === 0 && paths.size > 0) watcher.paths = paths;
      }
      return paths.size;
    },

    /**
     * Feed the parent's tool traffic so `child-used` can be decided.
     *
     * Called for every tool the ROOT session runs. Ignored for children: a
     * grandchild reading its sibling's output is not the parent using the work.
     *
     * @param {{sessionId?: string, toolName?: string, args?: object}} call
     * @returns {object|null} the entry written, when a window closed
     */
    observeParentToolCall(call = {}) {
      const sessionId = call.sessionId || null;
      if (!sessionId || pendingUses.size === 0) return null;
      const args = call.args || {};
      // Any path-ish argument counts; the child's claims are matched against it.
      const touched = normalisePath(args.path || args.file_path || args.filePath
        || args.target || args.pattern || args.glob || args.uri || '');
      let closed = null;
      for (const watcher of pendingUses.values()) {
        if (watcher.done || watcher.rootId !== sessionId) continue;
        watcher.seen += 1;
        if (watcher.matched !== true && touched) {
          for (const claimed of watcher.paths) {
            if (!claimed) continue;
            if (touched === claimed || touched.endsWith(`/${claimed}`) || claimed.endsWith(`/${touched}`)) {
              watcher.matched = true;
              watcher.matchedPath = claimed;
              break;
            }
          }
        }
        if (watcher.seen >= CHILD_USE_WINDOW) {
          closed = closeUse(watcher, 'window') || closed;
        }
      }
      return closed;
    },
    /** What was recovered from the previous process, if anything. */
    restored: restoredOnStart,
    /**
     * Reconcile restored entries with the sessions the host says are alive.
     *
     * Call once after construction, with `ctx.sessions.list()`. Until this runs
     * every restored child is unverified and will be released after the short
     * grace window, not the full 120-minute ceiling.
     */
    verifyRestored(liveSessionIds) {
      return verifyRestoredAgainst(liveSessionIds);
    },
    /**
     * Record a startup error without taking the plugin down.
     *
     * `verifyRestored` runs inside `apply()`, and a host that cannot enumerate
     * sessions yet must leave the grace window in charge rather than fail the
     * whole plugin. The failure is still visible in the ledger.
     */
    recordStartupError(error) {
      record({
        ts: new Date().toISOString(),
        kind: 'verify-restored-failed',
        message: String(error && error.message ? error.message : error).slice(0, 200),
        note: 'restored entries stay unverified; the grace window bounds them'
      });
    },
    /** Flush pending state; call from a shutdown hook. */
    flushState() { return stateStore ? stateStore.flush() : false; },
    /** Install the ledger sink (called by apply() once the path is known). */
    setRecordSink,
    /**
     * Install the readiness gate after construction (WP-3).
     *
     * See `readinessHolder` above: the router cannot be handed to
     * `delegationController` at call time because `apply()` creates the
     * controller first. Passing anything other than an object with `checkWrite`
     * is refused loudly rather than silently disabling the gate.
     */
    setProtocolRouter(router) {
      if (router !== null && router !== undefined && typeof router.checkWrite !== 'function') {
        throw new Error('setProtocolRouter requires an object exposing checkWrite()');
      }
      readinessHolder.router = router || null;
    },
    /** The store, so a caller can inspect the last error. */
    stateStore,
    /** The child registry, so a scheduler can advance its clock. */
    children,
    /**
     * The repeat tracker, so the host can FEED it.
     *
     * A guard that is consulted but never fed sees no failures and refuses
     * nothing — the same "exported but never called" defect this repo already
     * paid for with `bridgeWorkerGuard`. The controller exposes the instance and
     * `recordToolResult` below; `apply()` binds the host's `tools/result`.
     */
    repeatTracker,
    /**
     * Host `tools/result` -> the repeat tracker.
     *
     * Called for EVERY tool, and ignored for the unguarded ones inside the
     * tracker, because the whitelist is a property of the guard rather than of
     * the wiring: a listener that filtered first would silently diverge from
     * `REPEAT_GUARDED_TOOLS` the moment that set changes.
     *
     * The session id is read from the exec, falling back to an explicit field so
     * a workflow-spawned agent (whose exec may carry no session) can still be
     * attributed by its caller.
     *
     * @param {{sessionId?: string, toolName?: string, exec?: object, result?: unknown}} info
     * @returns {{tracked: boolean, count?: number, signature?: string}}
     */
    recordToolResult(info = {}) {
      const exec = info.exec || null;
      const toolName = info.toolName || exec?.name || '';
      const sessionId = info.sessionId || exec?.agent?.session?.id || 'anonymous';
      const { isError, text } = readToolResult(info.result);
      return repeatTracker.recordResult({ sessionId, toolName, isError, errorText: text });
    },
    /** Which children have exceeded a deadline. */
    expiredChildren(now = Date.now()) {
      return children.expired({ now });
    },
    /**
     * Host activity -> the child's stall clock.
     *
     * ## Why this method has to exist
     *
     * `ChildRegistry.touch()` documented itself as "record that the child
     * produced something, so stall detection resets" and had **zero production
     * callers** (measured: `grep -rn "\.touch("` matched only `g1b-timeouts`).
     * `lastPartAt` was therefore written once by `start()` and never again, so
     * the STALLED verdict silently degraded into "this child has been running
     * for `stallMs`" — the total-duration basis that produces false positives on
     * healthy long generations, which is the failure the caller reports.
     *
     * The child is resolved by durable SESSION id first (what
     * `agent/assistant-stream` reports) and by CALL id as a fallback (what the
     * guard itself knows before the session is bound). The registry refuses to
     * guess an identity, so an unknown id returns null instead of touching an
     * arbitrary child — over-refreshing a wedged child would hide a real stall,
     * which is worse than a slightly early one.
     *
     * @param {{sessionId?: string|null, callId?: string|null, now?: number}} info
     * @returns {object|null} the refreshed entry, or null when no child matches
     */
    touchChild({ sessionId = null, callId = null, now = Date.now() } = {}) {
      const child = (sessionId ? children.findBySessionId(sessionId) : null)
        || (callId ? children.findByCallId(callId) : null);
      if (!child) return null;
      return children.touch(child.id, { now });
    },
    /** Reap reservations whose caller never released them. */
    reapStale(now = Date.now()) {
      return reapStaleSlots(now);
    },
    /** Children currently counted against the cap for this root. */
    liveChildren(rootId, now = Date.now()) {
      return liveChildCount(rootId, now);
    },
    reserve(rootId) {
      return slots.reserve(rootId);
    },
    activeCount(rootId) {
      return slots.activeCount(rootId);
    },
    /** Writes the parent has made since the last review dispatch. */
    writesSince(rootId) {
      return writesByRoot.get(rootId) || 0;
    },
    /** Reviews dispatched in this session. */
    reviewsDispatched(rootId) {
      return reviewsByRoot.get(rootId) || 0;
    },

    /**
     * Host `subagent/start`: bind the durable session id to its registry slot.
     *
     * ## Why the session id must be captured here
     *
     * A continuable `subagent` returns in under half a second (measured
     * 0.38-0.74 s) while the child keeps working in the background. The guard
     * only ever sees the tool call, so without this binding the registry knows a
     * slot is held but cannot name the session holding it — and therefore
     * cannot release it when the child ends, nor interrupt it when it stalls.
     *
     * ## Why it refuses to guess
     *
     * `SubagentRunInfo` carries `{ runId, provider, id, local }` — and **no
     * callId**. `runId` names the RUN, not the tool call, so it can never match
     * `exec.callId`. An earlier version used `info.runId || info.callId` and,
     * when that failed, fell back to "the oldest unbound child". That fallback is
     * wrong under concurrency: two dispatches in one turn can bind out of order,
     * and a later `subagent/end` then frees the WRONG child — silently killing a
     * slot a live run still needs.
     *
     * So the binding is only made when it is unambiguous:
     *   1. this session is already bound (idempotent),
     *   2. an explicit callId matches a recorded launch call,
     *   3. exactly ONE unbound child exists (no ambiguity possible).
     * Anything else returns null and is recorded, so an unbound child shows up
     * in the ledger instead of stealing somebody's slot.
     *
     * @param {{id?: string, sessionId?: string, callId?: string, parentSessionId?: string}} info
     * @returns {object|null} the bound registry entry, or null
     */
    bindSessionStart(info = {}) {
      const sessionId = info.id || info.sessionId || null;
      if (!sessionId) return null;

      const existing = children.findBySessionId(sessionId);
      if (existing) return existing;

      // Only a real callId may match. `runId` is deliberately not consulted:
      // it is a different namespace and would silently never match.
      const callId = info.callId || null;
      if (callId) {
        const byCall = children.findByCallId(callId);
        if (byCall) {
          children.bindSession(byCall.id, sessionId);
          persist();
          // This path must honour a buffered end too. A reviewer found the gap:
          // release-on-bind existed only in `bindFromToolResult`, so an
          // `end` that arrived before a callId-matched `start` held the slot
          // until the reaper — the original bug, narrower.
          if (endedSessions.has(sessionId)) {
            endedSessions.delete(sessionId);
            releaseChild(byCall.id);
          }
          return byCall;
        }
      }

      // ## Why there is NO "single unbound child" fallback
      //
      // An earlier revision bound to the only unbound child when no callId
      // matched. That is unsafe: a child started outside this guard (a workflow
      // agent, a grandchild, a manual `/subagent`) can arrive while this root
      // has exactly one unbound slot, and the foreign session would be bound to
      // OUR child. A later `subagent/end` for that foreign session would then
      // free the slot of a run that is still working — the cap leaking downward,
      // which is worse than a late release.
      //
      // The deterministic pair is `bindFromToolResult` (callId + subagentId).
      // When that pair is unavailable the slot stays held and the reaper or an
      // explicit id release handles it. Under-releasing is recoverable;
      // over-releasing corrupts a live run.
      record({
        ts: new Date().toISOString(),
        kind: 'session-start-unmatched',
        sessionId,
        callId,
        unbound: [...children.children.values()].filter((child) => !child.sessionId).length,
        note: 'no callId matched and no deterministic pair available; refusing to bind a session to a slot it may not own'
      });
      return null;
    },

    /**
     * Map a launch's tool result back to its child session.
     *
     * ## Why this is the deterministic binding
     *
     * `subagent/start` reports `{ runId, provider, id }` and NO callId, so it
     * cannot be matched to the tool call that launched it. The tool RESULT can:
     * for a continuable run it carries `{ kind: 'continuable', subagentId }`,
     * and the result is delivered for a known `callId`. That pair is the one
     * reliable link between "the call I admitted" and "the session that will
     * eventually end".
     *
     * Verified in `dsh-tool-subagent/lib/index.js:526-527` (result shape) and
     * `:486` (the text form `started subagent <id>`).
     *
     * @param {{callId?: string, subagentId?: string}} info
     * @returns {object|null} the bound entry, or null when it cannot be linked
     */
    bindFromToolResult(info = {}) {
      const callId = info.callId || null;
      const sessionId = info.subagentId || info.sessionId || null;
      if (!callId || !sessionId) return null;
      const child = children.findByCallId(callId);
      if (!child) return null;
      if (child.sessionId && child.sessionId !== sessionId) {
        record({
          ts: new Date().toISOString(),
          kind: 'session-bind-conflict',
          callId,
          expected: child.sessionId,
          reported: sessionId,
          note: 'a launch call reported a different session id than the one already bound'
        });
        return null;
      }
      children.bindSession(child.id, sessionId);
      persist();

      // If this session already reported its end before we learned its id, the
      // slot is free now — release immediately instead of waiting for a TTL.
      if (endedSessions.has(sessionId)) {
        endedSessions.delete(sessionId);
        releaseChild(child.id);
      }
      return child;
    },

    /**
     * Extract a child session id from a raw tool result, when it is there.
     *
     * ## The real shape, verified rather than assumed
     *
     * A reviewer caught that the first version only understood a made-up
     * top-level `{ kind, subagentId }`. The host wraps the tool's return value:
     *
     *     { isError: false, value: { kind: 'continuable', subagentId }, content: [...] }
     *
     * (structure from `dsh-tools` ToolExecutionResult; the inner value from
     * `dsh-tool-subagent/lib/index.js:526-527`).
     *
     * So this walks `value` first, then falls back to the rendered text
     * (`started subagent <id>`, `:486`). Anything unrecognised returns null
     * rather than a guess.
     *
     * @param {unknown} result
     * @returns {string|null}
     */
    extractSubagentId(result) {
      if (!result) return null;
      if (typeof result === 'object') {
        // Unwrapped form (what a unit test naturally writes).
        if (typeof result.subagentId === 'string') return result.subagentId;
        if (result.kind === 'continuable' && typeof result.id === 'string') return result.id;
        // Wrapped form: the host nests the tool's return value under `value`.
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
    },

    /**
     * Settle one launch from its tool result: bind, or free the slot.
     *
     * ## Three outcomes, and why each matters
     *
     * 1. **A child id came back.** Bind it; the slot stays held until
     *    `subagent/end`. This is the normal continuable path.
     * 2. **An error result.** The launch never produced a child — a guard
     *    denial, a route preflight failure, a host cap. The slot was already
     *    reserved by this plugin BEFORE the tool body ran, so it must be freed
     *    here or it leaks until the 120-minute reaper. Freed by `callId`, which
     *    is exact.
     * 3. **No id and no error** (e.g. a foreground run, which returns a result
     *    but no `subagentId`). Nothing can be learned, so the entry is left
     *    alone: the run may still be alive and a guess would free a live slot.
     *
     * @param {{callId?: string, result?: unknown}} info
     * @returns {'bound'|'released'|'ignored'}
     */
    settleLaunch(info = {}) {
      const callId = info.callId || null;
      if (!callId) return 'ignored';
      const child = children.findByCallId(callId);
      if (!child) return 'ignored';

      const isError = info.result && typeof info.result === 'object'
        ? info.result.isError === true
        : false;

      if (isError) {
        // A failed launch owns no running child. Free the exact slot now.
        releaseChild(child.id);
        return 'released';
      }

      const subagentId = this.extractSubagentId(info.result);
      if (subagentId) {
        this.bindFromToolResult({ callId, subagentId });
        return 'bound';
      }
      if (info.result && typeof info.result === 'object' && info.result.kind === 'foreground') {
        if (child.isReview) {
          const root = child.id.split('#')[0];
          const pending = pendingReviews.get(root) || 0;
          if (pending > 0) pendingReviews.set(root, pending - 1);
          writesByRoot.set(root, 0);
        }
        emitChildOutcome(child, { sessionId: child.sessionId || null, stopReason: 'completed' });
        releaseChild(child.id);
        return 'released';
      }
      return 'ignored';
    },

    /**
     * Host `subagent/end`: free exactly that child's slot.
     *
     * This is the completion signal that turns the cap back into a liveness
     * guard. It fires for every terminal reason the host reports (completed,
     * aborted, error, max-tokens, refusal), so a crashed child frees its slot
     * the same way a successful one does — which is what the 120-minute reaper
     * could never do promptly.
     *
     * Calls the closure `releaseChild` directly rather than `this.release`:
     * a host event listener is typically passed as a bare function reference,
     * and `this` would then be undefined. An earlier version of this method used
     * `this.release(...)` and threw `Cannot read properties of undefined`
     * exactly that way.
     *
     * @param {{id?: string, sessionId?: string, stopReason?: string}} info
     * @returns {number} children still held by that root
     */
    endSession(info = {}) {
      const sessionId = info.id || info.sessionId || null;
      if (!sessionId) return 0;
      const child = children.findBySessionId(sessionId);
      if (!child) {
        // A run can end before its `tools/result` was observed, so the binding
        // may not exist yet. Buffer the end instead of dropping it: when the
        // launch settles and binds this session, the slot is released then.
        // Dropping it here would hold the slot for the full reaper TTL — the
        // original bug, just narrower.
        endedSessions.add(sessionId);
        if (endedSessions.size > 256) {
          // Bounded: an unbounded set is a slow leak in a long-lived process.
          const oldest = endedSessions.values().next().value;
          endedSessions.delete(oldest);
        }
        record({
          ts: new Date().toISOString(),
          kind: 'session-end-unbound',
          sessionId,
          stopReason: info.stopReason || null,
          note: 'buffered; the slot will be released when this session is bound'
        });
        return 0;
      }
      const stopped = String(info.stopReason || 'completed');
      child.aborted = stopped === 'completed' ? null : stopped;

      // A review that reached a terminal success closes the parent's work cycle.
      //
      // Two properties matter and both were wrong before:
      //   1. Only a CHILD CLASSIFIED AS A REVIEW may close it. Keyed by root
      //      alone, a finishing WORKER decremented the counter and reset the
      //      writes while the reviewer was still running.
      //   2. Only `completed` closes it. A reviewer that errored, was aborted,
      //      hit its token limit or refused must leave the evidence intact —
      //      otherwise the parent believes unreviewed work was examined.
      if (child.isReview) {
        const root = child.id.split('#')[0];
        const pending = pendingReviews.get(root) || 0;
        if (pending > 0) pendingReviews.set(root, pending - 1);
        if (stopped === 'completed') writesByRoot.set(root, 0);
      }

      emitChildOutcome(child, { sessionId, stopReason: stopped });
      return releaseChild(child.id);
    },

    /**
     * Host `workflow/end`: release the single slot the run held.
     *
     * A workflow holds ONE slot regardless of how many agents its script fans
     * out to, because the script decides that number at runtime and the guard
     * sees only the tool call. One slot is the honest unit: it prevents a
     * workflow running alongside two subagents (three live children against a
     * cap of two), which is the hazard that matters.
     *
     * @param {{id?: string}} info the `WorkflowRunInfo`
     * @returns {number} children still held by that root
     */
    endWorkflow(info = {}) {
      const runId = info && (info.id || info.runId) ? String(info.id || info.runId) : null;

      // Exact match first: a run id echoes back only if it happens to equal the
      // call id we recorded, which is rare — the engine mints its own UUID
      // (`dsh-workflow/lib/index.js:12-18`) while the guard records
      // `exec.callId`. Do not rely on this path.
      if (runId) {
        const exact = children.findByCallId(runId) || children.findBySessionId(runId);
        if (exact) return releaseChild(exact.id);
      }

      // Fallback: release a live workflow slot ONLY when exactly one exists.
      //
      // `WorkflowRunInfo` is `{id, meta}` and carries no root, so this handler
      // cannot tell which session owns the run. Releasing "the first workflow
      // entry" would then free another session's slot whenever two sessions run
      // workflows concurrently — a silent cap violation, i.e. two writers on one
      // workspace.
      //
      // With exactly one candidate the answer is unambiguous. With more than
      // one, refuse and let the reaper handle it: an over-held slot costs
      // capacity, while an over-released slot costs correctness.
      const workflowSlots = [...children.children.values()].filter((entry) => entry.isWorkflow);
      if (workflowSlots.length === 1) return releaseChild(workflowSlots[0].id);
      if (workflowSlots.length > 1) {
        record({
          ts: new Date().toISOString(),
          kind: 'workflow-end-ambiguous',
          runId,
          live: workflowSlots.length,
          note: 'several workflow slots are live and the event carries no root; '
            + 'refusing to release one that may belong to another session'
        });
      }
      return 0;
    },

    /**
     * Record one agent spawned inside a workflow, so the bypass is VISIBLE.
     *
     * A workflow's agents never pass this guard, so they cannot be gated. They
     * can still be counted and named, which turns "reviews may bypass the
     * cross-family gate" from an assumption into a ledger fact.
     *
     * @param {{seq?: number, label?: string, phase?: string, childId?: string}} agent
     */
    noteWorkflowAgent(agent = {}) {
      record({
        ts: new Date().toISOString(),
        kind: 'workflow-agent',
        seq: agent.seq ?? null,
        label: String(agent.label || '').slice(0, 120),
        phase: agent.phase ?? null,
        childId: agent.childId ?? null,
        note: 'spawned inside workflow; bypasses the cross-family review gate by design'
      });
    },

    /** The registry entry for an internal child key. */
    childById(childId) {
      return children.children.get(childId) || null;
    },
    /** The registry entry a durable session id belongs to. */
    childBySession(sessionId) {
      return children.findBySessionId(sessionId);
    },
    /** The registry entry a tool call id belongs to. */
    childByCall(callId) {
      return children.findByCallId(callId);
    }
  };
}

export { needsWorkspaceDirective, parseWorkspaceDirective };
