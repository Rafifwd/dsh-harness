#!/usr/bin/env node
/**
 * How large is the routing injection, and does it stay byte-identical?
 *
 * Two numbers matter and they are different: the size (a per-call tax) and the
 * stability (a cache-prefix question). A policy that changes mid-session costs
 * far more than its token count suggests, because everything after the change
 * is re-read at full price.
 */
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';

const ROOT = join(homedir(), '.dsh', 'sessions');
const END_MARKERS = ['## MCP resource servers', '### MCP server:',
  'Available web search engines', 'Your working directory'];

async function* walk(dir) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory()) yield* walk(full);
    else if (/^session\.v\d+\.jsonl\.zstd$/.test(e.name)) yield full;
  }
}
function read(f) {
  return new Promise((resolve) => {
    const c = spawn('zstdcat', [f], { stdio: ['ignore', 'pipe', 'ignore'] });
    const rl = createInterface({ input: c.stdout, crlfDelay: Infinity });
    const out = [];
    rl.on('line', (l) => { if (!l.trim()) return; try { out.push(JSON.parse(l)); } catch {} });
    c.on('close', () => resolve(out));
    c.on('error', () => resolve(out));
  });
}
const textOf = (c) => (Array.isArray(c) ? c.map((p) => p?.text || '').join('\n') : (typeof c === 'string' ? c : ''));

/** Slice the routing section out of a system prompt, or null if absent. */
function routingSection(prompt) {
  const start = prompt.indexOf('[Adaptive Routing Policy');
  if (start < 0) return null;
  const tail = prompt.slice(start);
  let end = tail.length;
  for (const marker of END_MARKERS) {
    const at = tail.indexOf(marker);
    if (at > 0 && at < end) end = at;
  }
  return tail.slice(0, end);
}

const sizes = [];
let multiPrompt = 0;
let multiRouting = 0;
let stable = 0;
let drifted = 0;
const driftExamples = [];

for await (const f of walk(ROOT)) {
  const events = await read(f);
  if (!events.length) continue;
  const prompts = events.filter((e) => e.type === 'system/message')
    .map((e) => textOf(e.data?.message?.content));
  if (prompts.length > 1) multiPrompt += 1;

  const sections = prompts.map(routingSection).filter(Boolean);
  if (sections.length) sizes.push(sections[0].length);
  if (sections.length < 2) continue;
  multiRouting += 1;

  const hashes = new Set(sections.map((s) => createHash('sha256').update(s).digest('hex')));
  if (hashes.size === 1) { stable += 1; continue; }
  drifted += 1;
  if (driftExamples.length < 3) {
    const a = sections[0].split('\n');
    const b = sections[1].split('\n');
    for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
      if (a[i] !== b[i]) {
        driftExamples.push({
          session: f.split('/').slice(-2)[0].slice(0, 8),
          line: i,
          first: (a[i] || '').slice(0, 80),
          second: (b[i] || '').slice(0, 80)
        });
        break;
      }
    }
  }
}

const pct = (p) => {
  if (!sizes.length) return 0;
  const sorted = [...sizes].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};

console.log(JSON.stringify({
  sessionsWithRoutingInjection: sizes.length,
  routingChars: { p50: pct(50), p90: pct(90), max: Math.max(0, ...sizes) },
  routingTokens: { p50: Math.round(pct(50) / 4), p90: Math.round(pct(90) / 4), max: Math.round(Math.max(0, ...sizes) / 4) },
  sessionsWithRepeatedSystemPrompt: multiPrompt,
  withRoutingInBoth: multiRouting,
  byteStable: stable,
  drifted,
  driftShare: multiRouting ? `${Math.round((drifted / multiRouting) * 100)}%` : 'n/a',
  driftExamples
}, null, 1));
