/**
 * G4 — a path guard for read/write/edit/bash arguments.
 *
 * ## The hole
 *
 * The plugin returns early for every tool except task/write/bash, so `read`
 * never reaches a decision at all, and `write`/`edit` are not checked. A
 * relative `../../etc/hosts` is the cheapest way out of the session workspace,
 * and a symlink inside the workspace defeats string comparison entirely.
 *
 * ## The two rules that make this correct
 *
 * **Resolve, do not compare strings.** `realpath` collapses `..`, follows
 * symlinks, and normalises case on case-insensitive filesystems. Comparing
 * prefixes of unresolved paths is how path guards get bypassed.
 *
 * **Read and write are different questions.** Reading a config file outside the
 * workspace is how an orchestrator understands its own setup; writing one is an
 * escape. A single allowlist for both either blocks legitimate reads (a real
 * regression this project already hit once) or permits writes it should not.
 *
 * ## Modes
 *
 * `warn` records and allows; `block` refuses. Both are needed: a write guard
 * cannot ship in block mode before its false-positive rate is known, and a read
 * guard would be useless if it could never be tightened.
 */

import { realpathSync, existsSync } from 'node:fs';
import { shellWriteTargets, tokenizeShell } from './shell-parse.mjs';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { homedir, tmpdir } from 'node:os';

/** Tools whose path arguments are checked. */
export const PATH_TOOLS = new Set([
  'read', 'write', 'edit', 'glob', 'grep', 'read_image', 'present'
]);

/**
 * Tools whose arguments are checked.
 *
 * `present` is included because it publishes a file to the user: a path outside
 * the workspace there is a disclosure, not just a read.
 */
export const PATH_TOOL_NAMES = [...PATH_TOOLS];

/** Argument names that carry a path, in priority order. */
export const PATH_ARGS = ['file_path', 'filePath', 'path', 'notebook_path', 'pattern', 'dir', 'cwd'];

/**
 * Paths that are always readable, even outside the workspace.
 *
 * These are the places a harness legitimately reads to understand itself and
 * the machine it runs on. Writes to any of them are still refused.
 */
export function defaultReadAllowlist({ home = homedir(), tmp = tmpdir() } = {}) {
  return [
    join(home, '.dsh'),
    join(home, '.dsh-tui'),
    join(home, '.config'),
    join(home, '.local', 'share', 'opencode'),
    join(home, '.agents', 'skills'),
    join(home, '.opencode'),
    join(home, '.local', 'bin'),
    join(home, '.cache'),
    '/usr',
    '/etc',
    '/opt',
    '/var/tmp',
    tmp
  ];
}

/**
 * Resolve a path as far as the filesystem allows.
 *
 * A non-existent target cannot be realpath'd, so the deepest existing ancestor
 * is resolved and the remaining segments are appended. This matters for `write`:
 * the file usually does not exist yet, and falling back to the unresolved string
 * would let `newdir/../../escape` through.
 */
export function safeResolve(target, { cwd = process.cwd() } = {}) {
  if (typeof target !== 'string' || !target.trim()) return null;
  const absolute = isAbsolute(target) ? target : resolve(cwd, target);

  let probe = absolute;
  const tail = [];
  // Walk up until an existing directory is found, remembering what was skipped.
  for (let depth = 0; depth < 64; depth += 1) {
    try {
      const real = realpathSync(probe);
      return tail.length ? join(real, ...tail.reverse()) : real;
    } catch {
      const parent = dirname(probe);
      if (parent === probe) break;
      tail.push(probe.slice(parent.length).replace(/^[/\\]/, ''));
      probe = parent;
    }
  }
  // The loop only ends without resolving if the chain has no existing ancestor,
  // which means the target cannot be validated at all. Returning a lexical
  // resolve there would silently disable the guard, so say so instead.
  return { unresolved: resolve(absolute) };
}

/**
 * Resolve literal `..` segments that appear before or around wildcards.
 *
 * A pattern like `src` + wildcard + three `..` segments resolves to
 * `../etc/x` relative to `src`, i.e. clearly outside. The wildcard itself
 * cannot be resolved, so it contributes nothing — but the `..` after it must
 * still be counted, because a wildcard matching one directory does not change
 * how many levels are walked up.
 */
export function collapseTraversalBeforeGlob(pattern) {
  if (typeof pattern !== 'string') return pattern;
  const segments = pattern.split('/');
  const out = [];
  for (const segment of segments) {
    if (segment === '.') continue;
    if (segment === '..') {
      // A wildcard above cannot be popped, so keep the `..` to preserve depth.
      if (out.length && out[out.length - 1] !== '..' && !/[*?[\]{}]/.test(out[out.length - 1])) {
        out.pop();
      } else {
        out.push('..');
      }
      continue;
    }
    out.push(segment);
  }
  // Now drop the wildcards themselves: their literal prefix is what we check.
  const withoutGlobs = out.filter((segment) => !/[*?[\]{}]/.test(segment));
  return withoutGlobs.join('/') || '.';
}

/** True when `child` is `parent` or inside it. */
export function isInside(child, parent) {
  if (!child || !parent) return false;
  if (child === parent) return true;
  const withSep = parent.endsWith(sep) ? parent : parent + sep;
  return child.startsWith(withSep);
}

/**
 * Decide whether a tool call may touch a path.
 *
 * @param {object} params
 * @param {string} params.tool
 * @param {object} params.args
 * @param {string} params.root        the session workspace
 * @param {'warn'|'block'} [params.enforce]
 * @param {string[]} [params.readAllowlist]
 * @param {Function} [params.record]
 * @returns {{decision:'allow'|'block', code?:string, reason?:string, path?:string}}
 */
export function evaluatePath({
  tool,
  args = {},
  root,
  enforce = 'block',
  readAllowlist = defaultReadAllowlist(),
  record
}) {
  if (!PATH_TOOLS.has(String(tool))) return { decision: 'allow' };
  if (!root) {
    return { decision: 'allow', note: 'no workspace root known; path guard inactive' };
  }

  // A tool may carry several paths, sometimes nested in objects
  // (`present({files:[{path:...}]})`). Checking only top-level strings let an
  // array of paths through unexamined.
  const collected = collectPaths(args);
  if (!collected.length) return { decision: 'allow' };

  for (const raw of collected) {
    const verdict = evaluateOnePath({ raw, tool, root, enforce, readAllowlist, record });
    if (verdict.decision === 'block') return verdict;
  }
  return { decision: 'allow' };
}

/** Every string that looks like a path argument, at any depth. */
export function collectPaths(node, depth = 0) {
  if (depth > 6 || node === null || node === undefined) return [];
  if (typeof node !== 'object') return [];
  const out = [];
  for (const [key, value] of Object.entries(node)) {
    if (typeof value === 'string') {
      // A bare string only counts when its KEY names a path. Returning every
      // string made the guard inspect command text and import lists as paths.
      if (PATH_ARGS.includes(key) && value.trim()) out.push(value);
      continue;
    }
    if (Array.isArray(value) || typeof value === 'object') {
      out.push(...collectPaths(value, depth + 1));
    }
  }
  return out;
}

function evaluateOnePath({ raw, tool, root, enforce, readAllowlist, record }) {
  // A glob pattern is not one path, but truncating at the first wildcard is a
  // bypass: `src/*/../../../etc/cron.d/x` reduces to `src/`, which is inside the
  // workspace, while the pattern as a whole escapes it. Resolve every literal
  // `..` segment BEFORE dropping the wildcards, so a traversal cannot hide
  // behind an unresolvable segment.
  const candidate = collapseTraversalBeforeGlob(raw);

  const resolvedRootRaw = safeResolve(root);
  const resolvedRoot = typeof resolvedRootRaw === 'string' ? resolvedRootRaw : resolve(root);
  const resolvedRaw = safeResolve(candidate, { cwd: resolvedRoot });
  if (resolvedRaw && typeof resolvedRaw === 'object') {
    // Cannot be resolved: refusing is the only safe answer.
    return {
      decision: enforce === 'warn' ? 'allow' : 'block',
      code: 'UNRESOLVABLE_PATH',
      reason: `"${candidate}" could not be resolved against the filesystem, so it cannot be `
        + 'shown to be inside the workspace.'
    };
  }
  const resolved = resolvedRaw;
  if (!resolved) return { decision: 'allow' };

  const inside = isInside(resolved, resolvedRoot);
  if (inside) return { decision: 'allow', path: resolved };

  // `present` publishes a file to the user, so a path outside the workspace is a
  // disclosure even though it is only "read". Treat it with the write rules.
  const mutating = tool === 'write' || tool === 'edit' || tool === 'present';
  if (!mutating) {
    // Reads outside the workspace are allowed from known-safe locations and
    // reported otherwise. Blocking every external read was a regression once:
    // the orchestrator could not inspect its own configuration.
    const allowed = readAllowlist.some((base) => isInside(resolved, base));
    if (allowed) return { decision: 'allow', path: resolved };
    const verdict = {
      decision: enforce === 'warn' ? 'allow' : 'block',
      code: 'READ_OUTSIDE_WORKSPACE',
      path: resolved,
      reason: `read of "${resolved}" is outside the workspace (${resolvedRoot}) and not in the `
        + 'read allowlist. Pass a workspace-relative path, or add the location to the allowlist.'
    };
    if (enforce === 'warn') record?.({ ts: new Date().toISOString(), enforced: false, tool, ...verdict });
    return verdict;
  }

  const verdict = {
    decision: enforce === 'warn' ? 'allow' : 'block',
    code: 'WRITE_OUTSIDE_WORKSPACE',
    path: resolved,
    reason: `write to "${resolved}" would leave the workspace (${resolvedRoot}). `
      + 'The workspace is what the user consented to; resolve the path inside it.'
  };
  if (enforce === 'warn') record?.({ ts: new Date().toISOString(), enforced: false, tool, ...verdict });
  return verdict;
}

/**
 * Adapter for the plugin's guard signature.
 *
 * Returns the block reason string, or undefined to allow. `bash` is checked
 * separately by the delegation allowlist, because a shell command carries paths
 * in ways static analysis cannot settle — this guard only refuses the obvious
 * redirect form.
 */
export function pathGuard(exec, root, options = {}) {
  if (!exec) return undefined;
  const name = exec.name;
  if (!PATH_TOOLS.has(name) && name !== 'bash') return undefined;

  if (name === 'bash') {
    const command = String(exec.arguments?.command || '');
    const { targets, unknown } = shellWriteTargets(command, { home: process.env.HOME || '' });

    // A command whose effect cannot be determined statically is REFUSED, not
    // allowed. Guessing "probably fine" is how a path guard gets walked past.
    if (unknown.length) {
      const enforce = options.enforce || 'block';
      if (enforce === 'warn') {
        options.record?.({ ts: new Date().toISOString(), enforced: false, tool: 'bash', code: 'UNANALYSABLE_SHELL', command: command.slice(0, 200), unknown });
        return undefined;
      }
      return `Path guard (UNANALYSABLE_SHELL): this command uses ${unknown[0]}, so its write `
        + 'targets cannot be determined statically. Rewrite it without substitution, or run '
        + 'the steps as separate tool calls.';
    }

    for (const target of targets) {
      if (!target || target.startsWith('/dev/')) continue;
      const verdict = evaluatePath({
        tool: 'write',
        args: { file_path: target },
        root,
        enforce: options.enforce || 'block',
        record: options.record
      });
      if (verdict.decision === 'block') {
        return `Path guard (${verdict.code}): shell would write to "${target}", outside the `
          + `workspace (${verdict.path || target}). ${verdict.reason || ''}`.trim();
      }
    }
    return undefined;
  }

  const verdict = evaluatePath({
    tool: name,
    args: exec.arguments || {},
    root,
    enforce: options.enforce || 'block',
    readAllowlist: options.readAllowlist || defaultReadAllowlist(),
    record: options.record
  });
  if (verdict.decision === 'block') {
    return `Path guard (${verdict.code}): ${verdict.reason}`;
  }
  return undefined;
}

// Re-exported so callers reach the shell analysis through the guard module.
export { tokenizeShell, shellWriteTargets };
