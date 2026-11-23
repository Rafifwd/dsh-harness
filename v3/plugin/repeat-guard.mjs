/**
 * P0 — the repeat guard.
 *
 * ## The defect this closes
 *
 * A session (`b8ab8a8e`) called `update_goal` four times in a row. Each payload
 * differed in `blocked_reason`, so from the model's side it looked like it was
 * making progress; each call returned the SAME error text. Nothing examined the
 * SEQUENCE, so four round trips were spent and the goal state never changed.
 *
 * `research/agentic-deepdive/DREAMING-LATEST.md` §1 measures the same shape at
 * scale. Every repeated signature there was paid for more than once:
 *
 *     | count | tool       | signature                                                    |
 *     | 7     | `bash`     | `bash::Error: reasons is not defined`                        |
 *     | 5     | `subagent` | `subagent::Error: Concurrency cap: <n> child(ren) ...`       |
 *     | 4     | `edit`     | `edit::Error: cannot edit "...": file changed since ...`     |
 *     | 4     | puppeteer  | `..._evaluate::Error: Script execution failed: ...`          |
 *
 * (`bash` and the puppeteer tools are deliberately NOT guarded — see
 * `REPEAT_GUARDED_TOOLS`.)
 *
 * ## Why the ERROR TEXT is the key, not the payload
 *
 * The payload is the thing the model varies when it retries: a different
 * `blocked_reason`, a different `file_path`, a reworded prompt. Keying on the
 * payload would never fire. The error text is the part the model CANNOT change
 * by rewording, so it is the honest signal that the same mistake is recurring.
 *
 * ## Why the whitelist is the default, not the exception
 *
 * TDD runs a suite that is red ON PURPOSE. A guard over `read`/`grep`/`bash`
 * would block the exact loop that is supposed to turn that red green: reading
 * the failing assertion three times is not a bug, it is the job. So the guarded
 * set is an explicit list of tools whose failure always means "the payload or
 * the route is wrong", and everything else is free.
 *
 * ## Why the signature normalisation is pinned to the audit script
 *
 * `research/agentic-deepdive/raw/measure/dream-audit.py` groups the same way, and
 * its own self-test cross-checks the two implementations. If they drift, the
 * measurement and the guard describe different worlds. `30s` keeps its digits
 * because `\b\d+\b` only matches a STANDALONE integer — that boundary case is
 * asserted on both sides.
 */

/**
 * Tools whose repeated failure means the CALL is wrong rather than the world.
 *
 * Deliberately excluded, and why:
 *   - `read`, `glob`, `grep`, `bash`, `web_fetch` — observation. TDD red->green
 *     needs to run and re-read a failing thing repeatedly.
 *   - `todo_write`, `skill`, `job_output`, `job_list` — cheap bookkeeping.
 *   - `workflow` — its failures are per-script; a rename is a different call.
 */
export const REPEAT_GUARDED_TOOLS = new Set([
  'update_goal',
  'create_goal',
  'subagent',
  'subagent_fork',
  'send_message',
  'edit',
  'write'
]);

/** How many identical failures are tolerated before the next one is blocked. */
export const DEFAULT_MAX_FREE_ATTEMPTS = 3;

/**
 * How many distinct signatures one session may occupy.
 *
 * Bounded on purpose. The state file this work is cleaning up reached 5.8 MB
 * because nothing capped it; an unbounded map in a long-lived plugin process is
 * the same leak one layer up. 200 distinct failing signatures in one session is
 * already pathological, and LRU eviction means the ACTIVE ones survive.
 */
export const DEFAULT_MAX_TRACKED = 200;

/** The longest signature body kept, matching the audit normaliser. */
export const SIGNATURE_MAX = 160;

const UUID_RE = /[0-9a-f]{8}-[0-9a-f-]{27}/gi;
const INT_RE = /\b\d+\b/g;

/**
 * Collapse an error text into a stable signature.
 *
 * Exactly three transformations, in this order, matching
 * `dream-audit.py:normalize_error_signature`:
 *
 *   1. UUID  -> `<uuid>`
 *   2. standalone integers -> `<n>`   (`30s` is NOT standalone, so it survives)
 *   3. trim, then slice to 160 characters
 *
 * The `tool::` prefix keeps two tools with identical wording apart.
 *
 * @param {string} toolName
 * @param {string} rawErrorText
 * @returns {string} e.g. `read::Error: cannot read "/tmp/<uuid>/out.txt": not found`
 */
export function normalizeErrorSignature(toolName, rawErrorText) {
  const tool = String(toolName ?? '?');
  const raw = rawErrorText === null || rawErrorText === undefined
    ? ''
    : String(rawErrorText);
  const clean = raw
    .replace(UUID_RE, '<uuid>')
    .replace(INT_RE, '<n>')
    .trim()
    .slice(0, SIGNATURE_MAX);
  return `${tool}::${clean}`;
}

/**
 * Extract the error text from whatever shape a tool result has.
 *
 * The host wraps results as `{ isError, value, content: [{ type, text }] }`, and
 * a unit test naturally writes `{ isError, text }`. Both are accepted; anything
 * unrecognised yields `''`, which still forms a signature (an error with no
 * text is still an error).
 *
 * @param {unknown} result
 * @returns {{isError: boolean, text: string}}
 */
export function readToolResult(result) {
  if (result === null || result === undefined) return { isError: false, text: '' };
  if (typeof result === 'string') return { isError: false, text: result };
  if (typeof result !== 'object') return { isError: false, text: String(result) };

  const isError = result.isError === true || result.ok === false;
  let text = '';
  if (typeof result.text === 'string') text = result.text;
  else if (typeof result.message === 'string') text = result.message;
  else if (typeof result.error === 'string') text = result.error;
  else if (result.error && typeof result.error.message === 'string') text = result.error.message;
  else if (typeof result.value === 'string') text = result.value;
  else if (Array.isArray(result.content)) {
    text = result.content
      .map((block) => (block && typeof block.text === 'string' ? block.text : ''))
      .filter(Boolean)
      .join(' ');
  }
  return { isError, text };
}

/**
 * Per-session counters over normalized error signatures.
 *
 * ## Semantics, in one place
 *
 *   - the 4th identical failure of `(sessionId, toolName, signature)` is
 *     refused; attempts 1-3 reach execution
 *   - ANY success for the same `(sessionId, toolName)` pair resets that tool's
 *     counters to 0, because a working call proves the surroundings changed
 *   - sessions are fully isolated
 *   - tools outside `REPEAT_GUARDED_TOOLS` are never stored at all
 *   - memory is bounded by `maxTracked` per session, LRU by last touch
 *
 * ## Why `check` and `recordResult` are separate
 *
 * The host reports a result AFTER the call ran, so the decision and the
 * observation arrive at different times and through different seams:
 * `check()` sits in the guard chain (pre-execution), `recordResult()` sits on
 * `tools/result` (post-execution). Merging them would make the guard act on a
 * result it has not seen yet.
 */
export class RepeatTracker {
  /**
   * @param {{maxTracked?: number, record?: Function}} [options]
   */
  constructor(options = {}) {
    this.maxTracked = Number(
      options.maxTracked ?? process.env.ROUTING_REPEAT_MAX_TRACKED ?? DEFAULT_MAX_TRACKED
    );
    this.record = typeof options.record === 'function' ? options.record : null;
    /** sessionId -> Map<signature, {count, toolName, lastAt}> */
    this.sessions = new Map();
  }

  /** The per-session signature map, created on demand. */
  bucket(sessionId) {
    const key = String(sessionId ?? 'anonymous');
    let bucket = this.sessions.get(key);
    if (!bucket) {
      bucket = new Map();
      this.sessions.set(key, bucket);
    }
    return bucket;
  }

  /** Emit one ledger entry, when a sink was supplied. */
  report(entry) {
    if (!this.record) return;
    try {
      this.record({ ts: new Date().toISOString(), ...entry });
    } catch {
      // A ledger that throws must never take a guard down.
    }
  }

  /**
   * Record the outcome of a call that already ran.
   *
   * @param {{sessionId?: string, toolName?: string, isError?: boolean, errorText?: string}} info
   * @returns {{tracked: boolean, count?: number, signature?: string, reset?: boolean}}
   */
  recordResult(info = {}) {
    const toolName = String(info.toolName ?? '');
    if (!REPEAT_GUARDED_TOOLS.has(toolName)) return { tracked: false };

    const sessionId = String(info.sessionId ?? 'anonymous');
    const bucket = this.bucket(sessionId);

    if (info.isError !== true) {
      // A success resets every counter for THIS tool in THIS session. Counting
      // per signature would let a loop survive by alternating two wordings of
      // the same underlying mistake.
      let reset = 0;
      for (const [signature, entry] of bucket) {
        if (entry.toolName !== toolName) continue;
        bucket.delete(signature);
        reset += 1;
      }
      return { tracked: true, reset, count: 0 };
    }

    const signature = normalizeErrorSignature(toolName, info.errorText);
    const previous = bucket.get(signature);
    const count = (previous?.count || 0) + 1;
    // Delete-then-set moves the entry to the end of the Map's insertion order,
    // which is what makes eviction LRU rather than FIFO.
    bucket.delete(signature);
    bucket.set(signature, { count, toolName, lastAt: Date.now() });
    this.evict(bucket);
    return { tracked: true, count, signature };
  }

  /** Drop the least-recently-touched signatures until the bucket fits. */
  evict(bucket) {
    while (bucket.size > this.maxTracked) {
      const oldest = bucket.keys().next();
      if (oldest.done) break;
      bucket.delete(oldest.value);
    }
  }

  /**
   * Decide whether this call MAY run.
   *
   * @param {{sessionId?: string, toolName?: string, mode?: 'block'|'warn',
   *          maxFreeAttempts?: number}} info
   * @returns {string|undefined} the refusal message, or undefined to allow
   */
  check(info = {}) {
    const toolName = String(info.toolName ?? '');
    if (!REPEAT_GUARDED_TOOLS.has(toolName)) return undefined;

    const sessionId = String(info.sessionId ?? 'anonymous');
    const bucket = this.sessions.get(sessionId);
    if (!bucket || !bucket.size) return undefined;

    const mode = info.mode === 'warn' ? 'warn' : 'block';
    const maxFree = Number(info.maxFreeAttempts ?? DEFAULT_MAX_FREE_ATTEMPTS);

    // Which signature for THIS tool is at the threshold? The error text is not
    // known at preflight, so the decision uses the most recent failing
    // signature for the tool. That is exactly the call the model is about to
    // repeat: the previous one.
    //
    // The counter is "failures already OBSERVED", so `count >= maxFree` means
    // the tolerated attempts are spent and THIS call is the one to refuse. With
    // the default of 3, attempts 1-3 run and the 4th is blocked.
    let worst = null;
    for (const [signature, entry] of bucket) {
      if (entry.toolName !== toolName) continue;
      if (entry.count < maxFree) continue;
      if (!worst || entry.lastAt >= worst.entry.lastAt) worst = { signature, entry };
    }
    if (!worst) return undefined;

    const { signature, entry } = worst;
    const message = `Repeat guard: "${toolName}" has failed ${entry.count} time(s) in this `
      + `session with the same error signature (${signature}). Retrying the same call will `
      + 'produce the same result. Change approach instead: re-read the error text, fix the '
      + `payload/argument it names, or report the blocker upward with what you observed.`;

    this.report({
      kind: 'repeat-guard',
      enforced: mode === 'block',
      toolName,
      sessionId,
      count: entry.count,
      signature,
      note: mode === 'block'
        ? 'blocked before execution; the identical failure already repeated'
        : 'warn only'
    });

    if (mode === 'warn') return undefined;
    return message;
  }

  /** Forget one session (e.g. when it ends). */
  reset(sessionId) {
    const key = String(sessionId ?? 'anonymous');
    const existed = this.sessions.delete(key);
    return existed;
  }

  /**
   * How much is tracked.
   *
   * With an argument: the number of distinct signatures for that session.
   * Without: the total across sessions, so a leak is visible.
   */
  size(sessionId) {
    if (sessionId === undefined) {
      let total = 0;
      for (const bucket of this.sessions.values()) total += bucket.size;
      return total;
    }
    return this.sessions.get(String(sessionId))?.size || 0;
  }

  /** The current failure count for one signature, for tests and diagnostics. */
  countFor(sessionId, toolName, errorText) {
    const bucket = this.sessions.get(String(sessionId));
    if (!bucket) return 0;
    return bucket.get(normalizeErrorSignature(toolName, errorText))?.count || 0;
  }
}

/**
 * The process-wide tracker.
 *
 * A module-level default is only acceptable because the tracker keys everything
 * by session id: two sessions in one process cannot see each other's counters.
 * It is reached through a function rather than exported as a `let`, so the
 * installed plugin and the controller cannot end up holding two different
 * instances of the same idea after a `setDefaultRepeatTracker` call.
 */
let sharedTracker = new RepeatTracker();

/** The process-wide tracker (created on first use). */
export function getDefaultRepeatTracker() {
  if (!sharedTracker) sharedTracker = new RepeatTracker();
  return sharedTracker;
}

/** Replace the shared tracker; returns the instance now in use. */
export function setDefaultRepeatTracker(tracker) {
  sharedTracker = tracker || new RepeatTracker();
  return sharedTracker;
}
