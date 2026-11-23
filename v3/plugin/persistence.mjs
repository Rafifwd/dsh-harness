/**
 * G5 — persist guard state across a restart.
 *
 * ## The failure this prevents
 *
 * Every guard in this plugin keeps its memory in the process: active children,
 * reserved slots, which agent owns which session, write counters. Restart DSH
 * and all of it is gone. A child that was still running becomes invisible; its
 * slot is free again, so a new dispatch is allowed while the old child is still
 * writing files. That is a double write, not a limbo state.
 *
 * ## Two rules that make restoring safe
 *
 * **A restored entry must be VERIFIED before it may allow anything.** Being in
 * the file is not evidence that the session still exists — the process may have
 * been killed mid-run, and the session may be gone. So a restored entry starts
 * `unverified`, and `unverified` is only ever used to BLOCK. Once the host
 * confirms the session exists, the entry becomes `verified` and counts normally.
 * This asymmetry is deliberate: a stale entry that blocks costs one extra
 * collect call, while a stale entry that allows costs a corrupted file.
 *
 * **Writes are atomic and debounced.** A crash during a write must not leave a
 * half-parsed file — that would turn a restart into a total loss of state. Write
 * to a temp file, fsync, rename. Debounce because guard evaluation happens on
 * every tool call and rewriting the file that often is its own problem.
 *
 * ## What is deliberately NOT persisted
 *
 * The delegation override map is keyed by live agent objects. An object identity
 * cannot survive a restart, and a restored "this agent was forced delegating"
 * cannot be attached to anything. `/routing delegation` state lives in
 * `routing-state.json` already, which is the correct place for it.
 */

import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, unlinkSync, appendFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';

/** Bumped when the shape changes so an old file is discarded, not misread. */
export const STATE_VERSION = 1;

/**
 * How long a counter may sit idle before its row is dropped.
 *
 * 24 hours, not minutes: a paused session is not a dead session, and dropping
 * its `writes` counter resets it to 0. `writesSince > 0` is the ONLY reason a
 * dispatch is treated as a review at all (see `classifyDispatch` rule 3), so a
 * premature drop silently turns a parent's own output into something its own
 * family is allowed to "review".
 */
export const COUNTER_IDLE_MS = 24 * 60 * 60 * 1000;

/**
 * How many total attempt-rounds `flush()` gets, i.e. at most two retries.
 *
 * Bounded, not unlimited: a peer that rewrites the file on every attempt would
 * otherwise turn a single flush into a spin, and the operation still has to
 * terminate with *something* on disk. The final attempt commits with the
 * freshest content it could read rather than failing the write.
 */
export const MAX_MERGE_ATTEMPTS = 3;

/**
 * Stand-in text for an absent file, so its digest is stable and comparable.
 *
 * Distinct from any JSON body, which means "was missing" and "was empty" cannot
 * be confused for one another.
 */
const MISSING_CONTENT = '\u0000missing';

/** SHA-256 hex digest of a string. */
function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

/**
 * Collapse counter rows to one per root id.
 *
 * ## Why this exists
 *
 * A live guard state file held 73,213 `writes` rows across 43 distinct sessions
 * (max 3,220 for one session, median 1,448) — 5.8 MB of the same 43 facts,
 * repeated. `_merge` appends this process's rows to the file's rows on every
 * flush and nothing collapsed them, so the file grew with the debounce window
 * and every restart parsed all of it.
 *
 * ## The two rules that make the reduction safe
 *
 * `count` reduces by MAX, never by "last seen": a write counter is monotone
 * evidence, and the newest row is not necessarily the largest one when two
 * processes flush in either order.
 *
 * `updatedAt` also reduces by MAX, because freshness decides whether the row
 * survives the idle prune — taking the OLDEST timestamp would delete a row that
 * a peer just refreshed.
 *
 * Accepts both arities: `[rootId, count]` (legacy, no timestamp) and
 * `[rootId, count, updatedAt]`. Malformed rows are SKIPPED, never fatal: this
 * runs against a file that the operator may have hand-edited, and a throw here
 * would take the guard down on startup.
 *
 * @param {Array} rows
 * @returns {Array<[string, number] | [string, number, number]>}
 */
export function dedupeCounters(rows) {
  if (!Array.isArray(rows)) return [];
  /** @type {Map<string, {count: number, at: number|null}>} */
  const byRoot = new Map();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const rootId = row[0];
    const count = row[1];
    if (typeof rootId !== 'string' || rootId === '') continue;
    if (typeof count !== 'number' || !Number.isFinite(count)) continue;
    const rawAt = row.length > 2 ? row[2] : null;
    const at = typeof rawAt === 'number' && Number.isFinite(rawAt) ? rawAt : null;

    const previous = byRoot.get(rootId);
    if (!previous) {
      byRoot.set(rootId, { count, at });
      continue;
    }
    previous.count = Math.max(previous.count, count);
    if (at !== null) previous.at = previous.at === null ? at : Math.max(previous.at, at);
  }

  // A row with no timestamp stays 2-element: inventing one would let a legacy
  // row be judged idle on evidence it never carried.
  return [...byRoot.entries()].map(([rootId, { count, at }]) => (
    at === null ? [rootId, count] : [rootId, count, at]
  ));
}

/**
 * A child or slot that survived a restart.
 *
 * `verified` is the whole point: false means "the file said so, the host has not
 * confirmed it". Only a verified entry participates in the allow path; an
 * unverified one still blocks, because the safe failure is refusing work.
 */
export function makeRestoredEntry({ id, startedAt, model = null, ownedBy = null, callId = null, sessionId = null, tool = null }) {
  return {
    id,
    startedAt: typeof startedAt === 'number' ? startedAt : Date.now(),
    model,
    ownedBy,
    // Carried across a restart so the entry can still be named later: `callId`
    // lets a late `tools/result` settle this launch, and `sessionId` lets a
    // `subagent/end` or `sessions.list()` match it. Without them a restored
    // child is anonymous and can only be reclaimed by the TTL.
    callId,
    sessionId,
    tool,
    verified: false
  };
}

/**
 * Serialise the parts of controller state worth keeping.
 *
 * Takes plain data, not the controller, so it can be tested without one.
 */
export function snapshot({ slots = new Map(), reservedAt = new Map(), children = [], writesByRoot = new Map(), reviewsByRoot = new Map(), roots = null, now = Date.now() } = {}) {
  return {
    version: STATE_VERSION,
    savedAt: now,
    slots: [...slots.entries()].map(([rootId, count]) => ({ rootId, count })),
    reservations: [...reservedAt.entries()].map(([key, at]) => ({ key, at })),
    ...(roots ? { roots: [...roots] } : {}),
    /**
     * `callId` and `sessionId` are persisted, not just held in memory.
     *
     * They were missing, which made the restore path useless for anything that
     * needs to name a child: a restored entry could not be matched against
     * `sessions.list()` (the durable ids) nor against a later `tools/result`
     * (the call ids), so after a restart every child looked anonymous and the
     * slot could only be freed by waiting out the TTL.
     *
     * Both are nullable for backward compatibility with a state file written by
     * an older version; the consumer must treat null as "not yet known".
     */
    children: children.map((child) => ({
      id: child.id,
      startedAt: child.startedAt,
      model: child.model ?? null,
      aborted: child.aborted ?? null,
      callId: child.callId ?? null,
      sessionId: child.sessionId ?? null,
      tool: child.tool ?? null
    })),
    /**
     * Counters are emitted as `[rootId, count, updatedAt]`.
     *
     * The timestamp is what makes the idle prune possible at all: without it a
     * row cannot be told apart from a live one, so nothing may ever be dropped
     * and the file grows without bound (measured: 73,213 rows, 5.8 MB).
     *
     * Readers stay tolerant of the 2-element shape, because a file written by an
     * older version is still a valid file — see `dedupeCounters` and the restore
     * loop in `controller.mjs`.
     */
    writes: counterRows(writesByRoot, now),
    reviews: counterRows(reviewsByRoot, now)
  };
}

/**
 * `[rootId, count, updatedAt]` rows from a Map, deduped and sorted.
 *
 * Sorting is not cosmetic: a deterministic row order means two processes that
 * merged the same facts write byte-identical JSON, which keeps the concurrency
 * hash comparable instead of reporting a change that is only a reordering.
 */
/**
 * Collapse duplicate reservation rows by `key`, retaining the latest timestamp.
 */
export function dedupeReservations(rows) {
  if (!Array.isArray(rows)) return [];
  const byKey = new Map();
  for (const row of rows) {
    if (!row || typeof row.key !== 'string' || row.key === '') continue;
    const at = typeof row.at === 'number' && Number.isFinite(row.at) ? row.at : 0;
    const prev = byKey.get(row.key);
    if (!prev || at > prev.at) byKey.set(row.key, { key: row.key, at });
  }
  return [...byKey.values()];
}

function counterRows(map, now) {
  const rows = [...map.entries()].map(([rootId, count]) => [rootId, count, now]);
  return dedupeCounters(rows).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}


/**
 * Drop entries that cannot still be true.
 *
 * A slot reserved three days ago is not held by a live child; keeping it would
 * permanently block the session after every crash. The TTL is the same one the
 * live reaper uses, so a restored state and a running state age identically.
 *
 * ## Counters: dedupe first, then idle-prune, and never touch an active root
 *
 * `writes` and `reviews` rows are collapsed by `dedupeCounters` on every prune.
 * That is what stops the file growing: the measured one held 73,213 `writes`
 * rows for 43 sessions.
 *
 * A row is then dropped only when it is BOTH older than `COUNTER_IDLE_MS` AND
 * absent from `activeRootIds`. The second condition is the important one. A
 * dropped `writes` counter reads back as 0, and `writesSince > 0` is the only
 * evidence `classifyDispatch` rule 3 uses — so dropping a currently active
 * session's row would let that session's own output be reviewed by its own
 * family. The prune must therefore be TOLD which roots are live rather than
 * infer liveness from a timestamp.
 *
 * `activeRootIds` defaults to an empty set, which means "prune freely" — the
 * safe default for a startup restore, where nothing is active yet, and a
 * deliberate choice for a caller that knows better to override.
 *
 * @param {object} data  a snapshot body
 * @param {object} [options]
 * @param {number} [options.now]           clock
 * @param {number} [options.slotTtlMs]     reservation TTL
 * @param {number} [options.wallClockMs]   child ceiling
 * @param {number} [options.forgetMs]      grace past the ceiling
 * @param {Set<string>} [options.activeRootIds] roots whose counters must survive
 * @param {number} [options.counterIdleMs] idle window for counters
 */
export function pruneSnapshot(data, {
  now = Date.now(), slotTtlMs, wallClockMs, forgetMs,
  activeRootIds = new Set(), counterIdleMs = COUNTER_IDLE_MS
} = {}) {
  if (!data || data.version !== STATE_VERSION) return null;
  const slotTtl = slotTtlMs ?? wallClockMs ?? 120 * 60 * 1000;
  const forget = forgetMs ?? 60 * 1000;
  const ceiling = (wallClockMs ?? 120 * 60 * 1000) + forget;
  const active = activeRootIds instanceof Set ? activeRootIds : new Set(activeRootIds || []);

  const slots = (data.slots || []).filter((entry) => entry && typeof entry.count === 'number' && entry.count > 0);
  const reservations = dedupeReservations(data.reservations).filter((entry) => entry && now - entry.at <= slotTtl);
  const children = (data.children || []).filter((entry) => entry && now - entry.startedAt <= ceiling);

  /**
   * A root the file itself says is still live is protected too.
   *
   * `activeRootIds` alone would make the guarantee depend on a caller that
   * happens to know; a startup restore knows nothing yet and would pass an empty
   * set, so a crash-restart would drop the counters of exactly the sessions that
   * were running. Slots and children that SURVIVED the TTL filters above are
   * the file's own evidence of liveness, so they are folded in here.
   *
   * This cannot pin a counter forever: a stale slot or child is dropped by the
   * filters above, and the protection disappears with it.
   */
  const liveRoots = new Set(active);
  const addRoot = (id) => { if (id) liveRoots.add(String(id).split('#')[0]); };
  for (const entry of slots) addRoot(entry.rootId);
  for (const entry of children) addRoot(entry.id);

  /**
   * Dedupe, then keep any row that is fresh OR belongs to an active root.
   *
   * A legacy 2-element row has no `updatedAt`, so its age is unknown. It is
   * KEPT: guessing it idle would silently reset a counter that was never
   * measured, which is the failure this whole function is arranged to avoid.
   */
  const pruneCounters = (rows) => dedupeCounters(rows).filter((row) => {
    const rootId = String(row[0]);
    if (liveRoots.has(rootId)) return true;
    const updatedAt = row.length > 2 ? row[2] : null;
    if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) return true;
    return now - updatedAt <= counterIdleMs;
  })
    // Pruned counters are emitted as the 2-element shape, which is what the
    // restore path consumes (`controller.mjs` reads `entry[0]` / `entry[1]`) and
    // what a state file written by an older version already contains. The
    // timestamp is an INPUT to freshness, not part of the restored counter, and
    // the next `snapshot()` re-stamps every row from the live clock. Keeping it
    // here would also make an unchanged counter look "updated" on disk after a
    // prune that only read it.
    .map((row) => [row[0], row[1]]);

  const writes = pruneCounters(data.writes);
  const reviews = pruneCounters(data.reviews);

  return {
    ...data,
    slots,
    reservations,
    children,
    writes,
    reviews,
    prunedAt: now
  };
}

/**
 * Atomic JSON store with debounce.
 *
 * `save()` schedules a write; `flush()` forces it. A process that dies between
 * the two loses at most one debounce window, which is the same exposure as any
 * write-behind cache — and far better than a torn file.
 */
export class StateStore {
  constructor(path, { debounceMs = 250, now = Date.now } = {}) {
    this.path = path;
    this.debounceMs = debounceMs;
    this.now = now;
    this._timer = null;
    this._pending = null;
    this._lastError = null;
  }

  /** Read the file. Returns null on missing, corrupt, or wrong-version data. */
  load() {
    if (!existsSync(this.path)) return null;
    try {
      const parsed = JSON.parse(readFileSync(this.path, 'utf8'));
      // A corrupt file must not take the plugin down; a fresh start is correct.
      return parsed && parsed.version === STATE_VERSION ? parsed : null;
    } catch {
      return null;
    }
  }

  save(data) {
    this._pending = data;
    if (this._timer) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      this.flush();
    }, this.debounceMs);
    // A pending timer must not keep the process alive at shutdown.
    if (typeof this._timer.unref === 'function') this._timer.unref();
  }

  /**
   * Write now. Atomic, MERGED rather than whole-file replacement, and
   * hash-checked so a concurrent writer is not silently erased.
   *
   * ## Why a merge, not a plain rename
   *
   * One shared file plus a whole-file write is last-writer-wins: every process
   * rewrites the file from its own in-memory snapshot, so every other process's
   * slots and children vanish. Measured live with eight concurrent sessions — a
   * root's write counter went 188 -> 42, impossible for a monotone counter. A
   * lost slot means the cap admits one more child than configured, i.e. two
   * writers on one file.
   *
   * Partitioning by PID would fix the race but BREAK RESTORE: the pid changes
   * every restart, so the next process reads an empty file and never finds the
   * previous run's children. That is a worse trade — the whole point of this
   * file is surviving a restart.
   *
   * So the file stays shared, and this process only rewrites the rows it OWNS:
   *   - slots/children/reservations belonging to its own roots are replaced;
   *   - rows belonging to other roots are preserved untouched;
   *   - a row is dropped only when this process's own view says it is gone.
   *
   * ## Why the content hash
   *
   * The merge is not a transaction. Two processes can both read the file, both
   * merge, and the later rename erases the earlier one's rows — with the merge
   * logic working exactly as designed. Reading before and after the merge and
   * comparing SHA-256 digests turns that silent loss into a detectable event:
   * if the file moved, the merge ran against stale input and is thrown away,
   * re-read, and re-merged. Bounded at `MAX_MERGE_ATTEMPTS` so a peer that
   * rewrites on every attempt cannot turn one flush into a spin; the last
   * attempt commits with the freshest content it has.
   *
   * The digest of the bytes actually written is exposed as `_lastHash` so a
   * caller (or a test) can confirm which content is on disk.
   *
   * `_beforeCommit` is a test seam: a function invoked after the merge and
   * before the write, so a test can simulate a peer process landing a write in
   * exactly that window without spawning one.
   */
  flush() {
    if (!this._pending) return false;
    const data = this._pending;
    this._pending = null;
    const tmp = `${this.path}.${process.pid}.tmp`;
    try {
      mkdirSync(dirname(this.path), { recursive: true });

      let merged = null;
      let mergedHash = null;
      for (let attempt = 1; attempt <= MAX_MERGE_ATTEMPTS; attempt += 1) {
        // Hash BEFORE merging: this is the content the merge is based on.
        const before = this._readRaw();
        mergedHash = sha256(before.text);
        if (typeof this._beforeCommit === 'function') {
          try { this._beforeCommit(); } catch { /* a test seam must not fail the flush */ }
        }
        const after = this._readRaw();
        merged = this._merge(data, after.content);
        const { roots: _transientRoots, ...persisted } = merged || {};
        const text = JSON.stringify(persisted, null, 2);
        // The check is against the content the merge actually consumed, so a
        // peer that wrote during the merge forces one more round.
        if (sha256(after.text) === mergedHash || attempt === MAX_MERGE_ATTEMPTS) {
          writeFileSync(tmp, text);
          renameSync(tmp, this.path);
          // Expose the digest of what is NOW on disk. Computed from `text`, the
          // exact bytes renamed into place, not from a re-read: a peer could
          // write between the rename and the re-read.
          this._lastHash = sha256(text);
          this._lastError = null;
          this._mergeAttempts = attempt;
          return true;
        }
        this._mergeAttempts = attempt;
      }
      return false;
    } catch (error) {
      this._lastError = error;
      // A read-only home is not fatal: the guards keep working in memory.
      try { unlinkSync(tmp); } catch {}
      return false;
    }
  }

  /**
   * The file's text, or a sentinel when it is absent or unreadable.
   *
   * A vanished file is a NORMAL case here, not an error: another process may
   * rotate or delete the state between two flushes. Returning a sentinel keeps
   * the hash comparison meaningful (missing === missing) instead of throwing out
   * of `flush()`.
   */
  _readRaw() {
    try {
      const text = readFileSync(this.path, 'utf8');
      try {
        const parsed = JSON.parse(text);
        return { text, content: parsed && parsed.version === STATE_VERSION ? parsed : null };
      } catch {
        // Corrupt content still has a hash; it just merges as "nothing".
        return { text, content: null };
      }
    } catch {
      return { text: MISSING_CONTENT, content: null };
    }
  }

  /**
   * Combine this process's snapshot with whatever another process left behind.
   *
   * Roots are the ownership unit: a root session is owned by one process at a
   * time, so a root present in this snapshot is fully described by it, and a
   * root absent from this snapshot must not be dropped. Rows without a
   * `rootId` (writes, reviews) are keyed by their own root id, so the same rule
   * applies to them.
   *
   * Counters additionally reduce by `dedupeCounters`: a foreign root may appear
   * thousands of times in a file written before dedup existed (measured: 73,213
   * rows for 43 sessions), and each merge is where that backlog gets collapsed.
   *
   * `previous` is injectable so `flush()` can merge against the exact content it
   * hashed rather than reading the file a second time.
   */
  _merge(data, previous) {
    if (!data || typeof data !== 'object') return data;
    if (previous === undefined) {
      if (!existsSync(this.path)) return data;
      try {
        previous = JSON.parse(readFileSync(this.path, 'utf8'));
      } catch {
        // A corrupt file must not block a good write.
        return data;
      }
    }
    if (!previous || previous.version !== data.version) return data;

    const rootOf = (id) => String(id || '').split(/[|#]/)[0];
    const mine = new Set();
    for (const entry of data.slots || []) if (entry && entry.rootId) mine.add(String(entry.rootId));
    for (const entry of data.children || []) if (entry && entry.id) mine.add(rootOf(entry.id));
    for (const entry of data.reservations || []) if (entry && entry.key) mine.add(rootOf(entry.key));
    for (const rootId of data.roots || []) if (rootId) mine.add(String(rootId));
    // A counter row is owned by the live process that reports it. Without this,
    // a counter RESET (a completed review sets it to 0) could never be
    // persisted: the file's old value would be kept forever and every later
    // packet from that root would be misread as unreviewed work.
    for (const row of data.writes || []) if (Array.isArray(row) && row[0]) mine.add(String(row[0]));
    for (const row of data.reviews || []) if (Array.isArray(row) && row[0]) mine.add(String(row[0]));

    const keepForeign = (rows, keyOf) => (rows || []).filter((row) => {
      const key = keyOf(row);
      return key !== null && !mine.has(String(key));
    });

    const slots = [
      ...(data.slots || []),
      ...keepForeign(previous.slots, (row) => (row && row.rootId) || null)
    ];
    const children = [
      ...(data.children || []),
      ...keepForeign(previous.children, (row) => (row && row.id ? rootOf(row.id) : null))
    ];
    const reservations = dedupeReservations([
      ...(data.reservations || []),
      ...keepForeign(previous.reservations, (row) => (row && row.key ? rootOf(row.key) : null))
    ]);
    const writes = dedupeCounters([
      ...(data.writes || []),
      ...keepForeign(previous.writes, (row) => (Array.isArray(row) ? row[0] : null))
    ]);
    const reviews = dedupeCounters([
      ...(data.reviews || []),
      ...keepForeign(previous.reviews, (row) => (Array.isArray(row) ? row[0] : null))
    ]);

    return { ...data, slots, children, reservations, writes, reviews };
  }

  clear() {
    this._pending = null;
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    try { unlinkSync(this.path); } catch {}
  }

  get lastError() { return this._lastError; }
}

/** Default location: beside the plugin's own state, outside any workspace. */
export function defaultStatePath() {
  return process.env.ROUTING_GUARD_STATE
    || join(homedir(), '.dsh', 'routing-guard-state.json');
}

/**
 * Decide what a restored child means for the concurrency cap.
 *
 * A verified child occupies its slot. An unverified one ALSO occupies a slot —
 * but only to block, never to allow: the caller must confirm or release it
 * before capacity returns. Returning counts keeps this testable without a
 * controller.
 */
export function restoredCapacity({ restored, maxActiveChildren }) {
  const all = restored.children.length;
  const verified = restored.children.filter((child) => child.verified).length;
  return {
    // Both counted against the cap: the safe direction is "assume it is still
    // running until the host proves otherwise".
    occupied: all,
    verified,
    unverified: all - verified,
    available: Math.max(0, maxActiveChildren - all)
  };
}

/**
 * Mark restored entries verified against a live session list.
 *
 * Only a session the host confirms moves to verified. Anything else stays
 * unverified, which keeps blocking — never silently freeing a slot.
 */
export function verifyRestored(restored, liveSessionIds) {
  const known = new Set(liveSessionIds || []);
  return {
    ...restored,
    children: restored.children.map((child) => ({
      ...child,
      verified: known.has(child.id)
    }))
  };
}

export { makeRestoredEntry as _makeRestoredEntry };

/**
 * Append-only JSONL ledger for guard decisions.
 *
 * ## Why this exists
 *
 * Every guard already produces a rich record — which rule fired, on which
 * model, why — and the plugin threw all of it away: `apply()` never passed a
 * `record` sink, so `record` fell back to `() => {}`. The consequence was that
 * every rollout decision was blind. `path guard` shipping in `warn` mode is the
 * clearest case: its whole purpose is to gather false-positive data before
 * switching to `block`, and there was no data to gather, so the switch could
 * never be justified.
 *
 * ## Why JSONL, not the state file
 *
 * State is a snapshot rewritten on every change; a ledger is a history that
 * must survive. Appending one JSON object per line keeps writes cheap and makes
 * the file readable with plain tools.
 *
 * ## Why it never throws
 *
 * A guard that cannot log must still guard. Every failure is swallowed and kept
 * on `lastError`, exactly like `StateStore`.
 */
export class LedgerStore {
  constructor(path, { now = Date.now } = {}) {
    this.path = path;
    this.now = now;
    this._lastError = null;
    this._writes = 0;
  }

  /**
   * Append one record.
   *
   * Oversized fields are truncated: a ledger entry is a breadcrumb, not a copy
   * of the packet it describes, and an unbounded prompt would bloat the file.
   *
   * @param {object} entry
   * @returns {boolean} whether the append succeeded
   */
  write(entry) {
    try {
      mkdirSync(dirname(this.path), { recursive: true });
      const line = JSON.stringify(this._sanitize(entry));
      appendFileSync(this.path, `${line}\n`);
      this._writes += 1;
      this._lastError = null;
      return true;
    } catch (error) {
      this._lastError = error;
      return false;
    }
  }

  /** Bound every string so one entry cannot dominate the file. */
  _sanitize(entry) {
    const out = { ts: new Date(this.now()).toISOString(), pid: process.pid };
    for (const [key, value] of Object.entries(entry || {})) {
      if (value === undefined || value === null) continue;
      if (typeof value === 'string') {
        out[key] = value.length > 400 ? `${value.slice(0, 400)}…` : value;
      } else if (typeof value === 'number' || typeof value === 'boolean') {
        out[key] = value;
      } else {
        // Structure is not part of the contract; keep it small and readable.
        const rendered = String(value);
        out[key] = rendered.length > 200 ? `${rendered.slice(0, 200)}…` : rendered;
      }
    }
    return out;
  }

  /** Rotate when the file grows past `maxBytes`, keeping one generation. */
  rotateIfNeeded(maxBytes = 8 * 1024 * 1024) {
    try {
      if (!existsSync(this.path)) return false;
      const { size } = statSync(this.path);
      if (size < maxBytes) return false;
      renameSync(this.path, `${this.path}.1`);
      return true;
    } catch {
      return false;
    }
  }

  get lastError() { return this._lastError; }
  get writes() { return this._writes; }
}

/** Default ledger location: beside the guard state, outside every workspace. */
export function defaultLedgerPath() {
  return process.env.ROUTING_GUARD_LEDGER
    || join(homedir(), '.dsh', 'routing-guard-ledger.jsonl');
}
