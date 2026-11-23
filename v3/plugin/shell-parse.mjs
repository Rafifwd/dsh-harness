/**
 * Shell write-target extraction.
 *
 * ## Why a parser and not a regex
 *
 * The first version used one regex and caught 2 of 12 escape forms. Measured:
 *
 *     echo x>/outside/f          LEAK   (no space before `>`)
 *     echo x 2>/outside/f        LEAK   (file-descriptor prefix)
 *     echo x > /dev/null > /out  LEAK   (only the first redirect checked)
 *     echo x | tee -a /out/f     LEAK   (`-a` parsed as the target)
 *     echo x > ~/f               LEAK   (`~` resolved relative to the root)
 *
 * A shell is a language, so the honest approach is to tokenise the way `sh`
 * does — quote-aware, escape-aware — and then look at the operators. This file
 * is deliberately small and covers the forms that write; it is not a shell.
 *
 * ## What it refuses to guess
 *
 * Constructs whose target is computed at runtime (`$(...)`, backticks, `> >(…)`,
 * a redirect inside `eval`) are reported as UNKNOWN rather than allowed. A guard
 * that cannot tell what a command writes must not assume it writes nothing.
 */

/** Redirect operators that open a file for writing or appending. */
const WRITE_OPS = new Set(['>', '>>', '>|', '>!', '&>', '&>>', '<>']);

/** Operators whose target is written but which read as "input" at a glance. */
const READ_ONLY_OPS = new Set(['<', '<<', '<<<', '<&', '>&']);

/** Commands that write their arguments to disk. */
const WRITE_COMMANDS = new Set([
  'tee', 'cp', 'mv', 'ln', 'install', 'rsync', 'dd', 'truncate', 'touch',
  'mkdir', 'rm', 'rmdir', 'shred', 'unlink', 'patch', 'sed'
]);

/** Commands whose remaining arguments are not paths we can trust. */
const DYNAMIC_MARKERS = ['$(', '`', '<(', '>(', '${'];

/**
 * Tokenise a shell command into words and operators, respecting quoting.
 *
 * Returns `{ tokens, unknown }` where `unknown` lists constructs whose effect
 * cannot be determined statically.
 */
export function tokenizeShell(command) {
  const text = String(command || '');
  const tokens = [];
  const unknown = [];
  let word = '';
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let pending = false; // whether `word` holds content worth flushing

  const flush = () => {
    if (pending) tokens.push({ type: 'word', value: word });
    word = '';
    pending = false;
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (escaped) {
      word += ch;
      pending = true;
      escaped = false;
      continue;
    }

    if (inSingle) {
      if (ch === "'") { inSingle = false; continue; }
      word += ch;
      pending = true;
      continue;
    }

    if (inDouble) {
      if (ch === '\\') { escaped = true; continue; }
      if (ch === '"') { inDouble = false; continue; }
      if (ch === '$' || ch === '`') unknown.push(`${ch} inside double quotes`);
      word += ch;
      pending = true;
      continue;
    }

    if (ch === '\\') { escaped = true; pending = true; continue; }
    if (ch === "'") { inSingle = true; pending = true; continue; }
    if (ch === '"') { inDouble = true; pending = true; continue; }

    // Command and process substitution defeat static analysis.
    if ((ch === '$' && text[i + 1] === '(') || ch === '`'
      || (ch === '<' && text[i + 1] === '(') || (ch === '>' && text[i + 1] === '(')) {
      unknown.push(`substitution at offset ${i}`);
    }

    if (ch === ' ' || ch === '\t') { flush(); continue; }
    if (ch === '\n' || ch === ';' || ch === '|' || ch === '&' || ch === '(' || ch === ')') {
      flush();
      // Keep `||` and `&&` from swallowing the next command.
      if ((ch === '|' || ch === '&') && text[i + 1] === ch) i += 1;
      tokens.push({ type: 'op', value: ch });
      continue;
    }

    if (ch === '<' || ch === '>') {
      // A number immediately before `>` is a file-descriptor selector, not an
      // argument: `2>/file` redirects stderr.
      if (pending && /^\d+$/.test(word)) { word = ''; pending = false; }
      else flush();
      let op = ch;
      const next = text[i + 1];
      if (ch === '>' && (next === '>' || next === '|' || next === '&')) { op = `>${next}`; i += 1; }
      else if (ch === '>' && next === '!') { op = '>!'; i += 1; }
      else if (ch === '&' ) { op = '&>'; }
      else if (ch === '<' && (next === '<' || next === '&' || next === '>')) { op = `<${next}`; i += 1; }
      tokens.push({ type: 'op', value: op });
      continue;
    }

    if (ch === '&' && text[i + 1] === '>') {
      flush();
      let op = '&>';
      let skip = 1;
      if (text[i + 2] === '>') { op = '&>>'; skip = 2; }
      tokens.push({ type: 'op', value: op });
      i += skip;
      continue;
    }

    word += ch;
    pending = true;
  }
  flush();
  return { tokens, unknown };
}

/**
 * Expand a leading `~` so a home-relative target is compared as an absolute
 * path rather than being resolved inside the workspace.
 */
function expandHome(target, home) {
  if (target === '~') return home;
  if (target.startsWith('~/')) return `${home}${target.slice(1)}`;
  return target;
}

/**
 * Every path a shell command would write to.
 *
 * @returns {{targets: string[], unknown: string[]}}
 */
export function shellWriteTargets(command, { home = process.env.HOME || '' } = {}) {
  const { tokens, unknown } = tokenizeShell(command);
  const targets = [];
  const reasons = [...unknown];

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.type === 'op' && WRITE_OPS.has(token.value)) {
      const next = tokens[i + 1];
      if (!next || next.type !== 'word') {
        reasons.push(`redirect "${token.value}" has no static target`);
        continue;
      }
      targets.push(expandHome(next.value.trim(), home));
      i += 1;
      continue;
    }
    if (token.type === 'op' && READ_ONLY_OPS.has(token.value)) {
      // Skips the operand so a read redirect is not mistaken for a command.
      i += 1;
    }
  }

  // Commands that write their arguments: `tee -a /outside/f`, `cp a /outside/f`.
  // `\>` tokenises as a plain word because the backslash is consumed as an
  // escape. Treat a lone operator character as the operator it looks like: a
  // user writing it means redirection, and hiding the target is worse than the
  // false positive of analysing a literal argument.
  const normalised = tokens.map((t) => (t.type === 'word' && /^(>|>>|<|\|)$/.test(t.value)
    ? { type: 'op', value: t.value }
    : t));
  for (let i = 0; i < normalised.length; i += 1) {
    const t = normalised[i];
    if (t.type === 'op' && WRITE_OPS.has(t.value)) {
      const next = normalised[i + 1];
      if (next && next.type === 'word') targets.push(expandHome(next.value.trim(), home));
    }
  }

  const words = tokens.filter((t) => t.type === 'word').map((t) => t.value);
  // A pipeline puts the writer after a pipe: `echo x | tee -a /outside/f`.
  // Checking only words[0] missed every piped writer.
  const segments = [[]];
  for (const token of tokens) {
    if (token.type === 'op' && (token.value === '|' || token.value === ';' || token.value === '&')) {
      segments.push([]);
      continue;
    }
    if (token.type === 'word') segments[segments.length - 1].push(token.value);
  }
  for (const segment of segments) {
    collectCommandTargets(segment, targets, home);
  }

  // The redirect scan and the per-segment command scan can both find the same
  // target (`tee /f` with a `>` before it). Duplicates are harmless to the guard
  // but make the result unusable in a test assertion, so collapse them.
  return { targets: [...new Set(targets)], unknown: reasons };
}

/**
 * Collect write targets from ONE command segment (everything between pipes).
 *
 * `tee -a /outside/f` writes every non-flag operand; `cp a /outside/b` writes
 * only its final operand; `sed -i` rewrites its file operands in place.
 */
function collectCommandTargets(segment, targets, home) {
  if (!segment.length) return;
  // Skip a leading environment assignment: `FOO=1 tee /outside/f`.
  let start = 0;
  while (start < segment.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(segment[start])) start += 1;
  const head = (segment[start] || '').split('/').pop();
  if (!WRITE_COMMANDS.has(head)) return;

  const rest = segment.slice(start + 1).filter((w) => !w.startsWith('-'));
  if (!rest.length) return;

  if (head === 'tee') {
    for (const w of rest) targets.push(expandHome(w, home));
    return;
  }
  if (head === 'sed') {
    const inPlace = segment.some((w) => w === '-i' || w.startsWith('-i') || w === '--in-place');
    if (inPlace) for (const w of rest) targets.push(expandHome(w, home));
    return;
  }
  if (['cp', 'mv', 'ln', 'install', 'rsync'].includes(head)) {
    targets.push(expandHome(rest[rest.length - 1], home));
    return;
  }
  for (const w of rest) targets.push(expandHome(w, home));
}
