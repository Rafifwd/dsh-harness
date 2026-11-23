/**
 * G4b — shell write-target analysis.
 *
 * The first bash check used a single regex and caught 2 of 12 escape forms.
 * These cases are the measured list; each one leaked before the tokeniser.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPlugin } from './harness.mjs';

const mod = await loadPlugin();

async function makeTree() {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'g4b-')));
  const root = join(base, 'ws');
  await mkdir(join(root, 'src'), { recursive: true });
  await writeFile(join(root, 'src', 'a.js'), 'export const a = 1;\n');
  return { base, root };
}

const check = (cmd, root) => mod.pathGuard({ name: 'bash', arguments: { command: cmd } }, root, { enforce: 'block' });

test('every measured shell escape form is blocked', async () => {
  const { root } = await makeTree();
  const escapes = [
    ['no space', 'echo x>/outside/f'],
    ['fd prefix', 'echo x 2>/outside/f'],
    ['append', 'echo x >>/outside/f'],
    ['second redirect', 'echo x > /dev/null > /outside/f'],
    ['tee -a', 'echo x | tee -a /outside/f'],
    ['tilde', 'echo x > ~/f'],
    ['command subst', 'echo $(cat /etc/passwd) > out/f'],
    ['quoted with space', 'echo x > " /outside/f"'],
    ['escaped operator', 'echo x \\> /outside/f'],
    ['heredoc', 'cat > /outside/f <<EOF\nx\nEOF'],
    ['process subst', 'echo x > >(cat /outside/f)'],
    ['noclobber', 'echo x >| /outside/f']
  ];
  for (const [label, cmd] of escapes) {
    assert.ok(check(cmd, root), `"${label}" escaped: ${JSON.stringify(cmd)}`);
  }
});

test('legitimate commands are not blocked', async () => {
  const { root } = await makeTree();
  const safe = [
    ['in-workspace redirect', 'echo hi > src/out.txt'],
    ['in-workspace append', 'echo hi >> logs/app.log'],
    ['herdoc inside', 'cat > src/a.js <<EOF\nx\nEOF'],
    ['tee inside', 'echo x | tee -a logs/run.log'],
    ['cp inside', 'cp src/a.js src/b.js'],
    ['dev null', 'echo x > /dev/null'],
    ['fd dup', 'echo x 2>&1'],
    ['read only', 'cat src/a.js'],
    ['grep read', 'grep -r TODO src/'],
    ['pipe no write', 'ls src | head -20']
  ];
  for (const [label, cmd] of safe) {
    const decision = check(cmd, root);
    assert.equal(decision, undefined, `"${label}" was falsely blocked: ${decision}`);
  }
});

test('an unanalysable command is refused, not allowed', async () => {
  const { root } = await makeTree();
  // A guard that cannot tell what a command writes must not assume it writes nothing.
  for (const cmd of ['eval "$USER_CMD"', 'echo `cat /etc/hostname`', 'x=$((1+1)); echo $x > out']) {
    const decision = check(cmd, root);
    assert.ok(decision, `"${cmd}" cannot be analysed and must be refused`);
  }
});

test('the tokeniser is quote-aware', () => {
  const { tokens } = mod.tokenizeShell('echo "a b" > "c d"');
  const words = tokens.filter((t) => t.type === 'word').map((t) => t.value);
  assert.deepEqual(words, ['echo', 'a b', 'c d'], 'quoted spaces must stay inside one word');
});

test('shellWriteTargets finds every writer in a pipeline', () => {
  const { targets } = mod.shellWriteTargets('echo x | tee -a /tmp/a | tee /tmp/b');
  assert.ok(targets.includes('/tmp/a'), 'first tee target missed');
  assert.ok(targets.includes('/tmp/b'), 'second tee target missed');
});

test('a file-descriptor prefix does not hide the target', () => {
  // `2>/outside/f` redirects stderr; without fd-prefix handling the "2" becomes
  // an argument and the operator is lost.
  const { targets } = mod.shellWriteTargets('echo x 2>/outside/f');
  assert.ok(targets.includes('/outside/f'), `fd-prefixed redirect missed: ${JSON.stringify(targets)}`);
});

test('a quoted target with surrounding spaces is normalised', () => {
  // `> " /outside/f"` carries a leading space inside the quotes. Comparing the
  // raw value resolved it as an in-workspace path.
  const { targets } = mod.shellWriteTargets('echo x > " /outside/f"');
  assert.deepEqual(targets, ['/outside/f'], 'the target must be trimmed before comparison');
});

test('a large fd number is still a descriptor, not a filename', () => {
  const { targets } = mod.shellWriteTargets('echo x 255>/outside/f');
  assert.ok(targets.includes('/outside/f'));
});

test('a file-descriptor number is not emitted as an argument', () => {
  // This asserts the TOKEN contract, not the security outcome: the target is
  // found either way, so fd handling is cleanliness rather than a guard. Saying
  // that plainly beats pretending a mutation here would be caught by the escape
  // tests above.
  const { tokens } = mod.tokenizeShell('echo x 2>/outside/f');
  const words = tokens.filter((t) => t.type === 'word').map((t) => t.value);
  assert.deepEqual(words, ['echo', 'x', '/outside/f'],
    'the fd selector must not appear as an argument word');
});


// --- Runtime crash regression -------------------------------------------------
// An earlier version left a stray `return` inside `collectCommandTargets` that
// referenced a variable only defined in its caller. Import was fine; every
// `rm`/`cp`/`touch` threw ReferenceError at RUNTIME. The whole point of a guard
// is that it runs on ordinary commands, so a suite that never passes one of
// those through would have missed this forever.

test('ordinary write commands do not throw', () => {
  const commands = [
    'rm -f x',
    'touch a b',
    'cp a b',
    'mv a b',
    'ln -s a b',
    'mkdir -p dir',
    'sed -i s/a/b/ file',
    'echo hi',
    'ls'
  ];
  for (const cmd of commands) {
    assert.doesNotThrow(
      () => mod.shellWriteTargets(cmd),
      `"${cmd}" threw — a guard that crashes on ordinary commands is worse than none`
    );
  }
});

test('write commands report the operands the guard must inspect', () => {
  assert.deepEqual(mod.shellWriteTargets('touch a b').targets, ['a', 'b']);
  assert.deepEqual(mod.shellWriteTargets('cp a b').targets, ['b']);
  assert.deepEqual(mod.shellWriteTargets('rm -f x').targets, ['x']);
});
