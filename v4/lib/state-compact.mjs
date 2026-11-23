/**
 * Compact the persisted guard state file.
 *
 * ## Why this is a separate module
 *
 * The dedup logic already lives in `v3/plugin/persistence.mjs` and is covered by
 * its own tests. This file exists for the ONE-OFF operator action of shrinking a
 * file that has been growing for weeks — so the installer never re-implements a
 * rule the plugin already implements correctly, it calls the tested one.
 *
 * ## Why it refuses to run on a moving file
 *
 * `~/.dsh/routing-guard-state.json` is written by every live DSH process. A
 * compaction that read the file, then wrote it back after a peer appended rows,
 * would delete that peer's rows — the exact lost-update class the plugin now
 * guards with a SHA-256 compare. So this reads the digest, waits, reads again,
 * and refuses when the file changed. A human can re-run it once the machine is
 * quiet; guessing is not an option for a file whose loss resets every write
 * counter and silently re-opens the self-review hole.
 */
import { readFileSync, writeFileSync, renameSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dedupeCounters } from '../../v3/plugin/persistence.mjs';

/** Digest of the file's exact bytes, or a sentinel when it is absent. */
function digestOf(path) {
  if (!existsSync(path)) return 'MISSING';
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/**
 * Collapse duplicate counter rows in a state file, in place and atomically.
 *
 * @param {string} path
 * @param {{backup?: (file: string) => string|null, settleMs?: number}} [options]
 * @returns {{ok: boolean, reason?: string, writesBefore: number, writesAfter: number, reviewsBefore: number, reviewsAfter: number, bytesBefore: number, bytesAfter: number}}
 */
export function dedupeStateFile(path, { backup = () => null, settleMs = 250 } = {}) {
  const result = {
    ok: false,
    writesBefore: 0, writesAfter: 0,
    reviewsBefore: 0, reviewsAfter: 0,
    bytesBefore: 0, bytesAfter: 0
  };

  if (!existsSync(path)) return { ...result, reason: `not found: ${path}` };

  const before = digestOf(path);
  result.bytesBefore = statSync(path).size;

  let data;
  try {
    data = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    return { ...result, reason: `unreadable JSON: ${error.message}` };
  }

  result.writesBefore = (data.writes || []).length;
  result.reviewsBefore = (data.reviews || []).length;

  // The settle window is the cheap version of the plugin's hash retry: if a peer
  // is mid-write, its new rows land in here and the digest check below catches it.
  const settleEnd = Date.now() + settleMs;
  while (Date.now() < settleEnd) { /* deliberate short spin, no timer dependency */ }

  if (digestOf(path) !== before) {
    return {
      ...result,
      reason: 'the file changed while it was being read (a live DSH session is writing). '
        + 'Re-run when no session is active.'
    };
  }

  const deduped = {
    ...data,
    writes: dedupeCounters(data.writes || []),
    reviews: dedupeCounters(data.reviews || [])
  };
  const text = JSON.stringify(deduped, null, 2);

  // Re-check immediately before the rename: the window between the first digest
  // and the write is where a peer's rows would be lost.
  if (digestOf(path) !== before) {
    return { ...result, reason: 'the file changed again before the write; nothing was written' };
  }

  backup(path);
  const tmp = `${path}.v4compact.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);

  result.ok = true;
  result.writesAfter = deduped.writes.length;
  result.reviewsAfter = deduped.reviews.length;
  result.bytesAfter = statSync(path).size;
  return result;
}
