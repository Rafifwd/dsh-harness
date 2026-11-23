#!/usr/bin/env node
/**
 * Does pooling across policy regimes distort the compliance figure?
 *
 * The session data spans several roster policies. If same-family reviews were
 * concentrated in one regime and cross-family in another, then "70% compliant"
 * is an average of two different systems, and quoting it as the current state
 * is misleading. This probe splits the dispatch data by month so the report can
 * show the shape instead of one blended number.
 */
import { readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.DSH_SESSIONS_ROOT || join(homedir(), '.dsh', 'sessions');
const PLUGIN = process.env.ROUTING_PLUGIN
  || join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'v3', 'plugin', 'index.js');
const REVIEW_WORDS = ['review', 'audit', 'verif', 'validat', 'critic', 'gate', 'second opinion', 'sign-off'];

let family;
try {
  ({ family } = await import(PLUGIN));
} catch {
  family = (m) => String(m || '').split('/')[0] || 'unknown';
}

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

const byMonth = {};
for await (const f of walk(ROOT)) {
  const events = await read(f);
  if (!events.length) continue;
  const parentModel = events.find((e) => e.type === 'request/context')?.data?.model || null;
  for (const ev of events) {
    if (ev.type !== 'tool/call') continue;
    const name = ev.data?.name;
    if (name !== 'subagent' && name !== 'subagent_fork') continue;
    let args = {};
    try { args = JSON.parse(ev.data.arguments || '{}'); } catch {}
    const desc = String(args.description || '').toLowerCase();
    if (!REVIEW_WORDS.some((k) => desc.includes(k))) continue;
    const reviewer = args.model || parentModel;
    if (!reviewer || !parentModel) continue;
    const month = new Date(ev.time || 0).toISOString().slice(0, 7);
    byMonth[month] ||= { same: 0, diff: 0 };
    byMonth[month][family(reviewer) === family(parentModel) ? 'same' : 'diff'] += 1;
  }
}

console.log('month     same  cross   total  cross%');
let ts = 0, td = 0;
for (const [month, b] of Object.entries(byMonth).sort()) {
  const total = b.same + b.diff;
  ts += b.same; td += b.diff;
  const pct = total ? Math.round((b.diff / total) * 100) : 0;
  console.log(`${month}  ${String(b.same).padStart(4)}  ${String(b.diff).padStart(5)}  ${String(total).padStart(6)}  ${String(pct).padStart(5)}%`);
}
console.log(`\npooled    ${String(ts).padStart(4)}  ${String(td).padStart(5)}  ${String(ts + td).padStart(6)}  ${String(Math.round((td / (ts + td)) * 100)).padStart(5)}%`);
console.log('\nIf one regime dominates the pooled figure, quoting the pooled % as "current" is misleading.');
