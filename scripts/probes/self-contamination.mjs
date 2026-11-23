#!/usr/bin/env node
/**
 * How much of the "recent" review traffic is the audit session itself?
 *
 * An audit that dispatches reviewers while measuring review compliance will
 * count its own work. This probe separates the audited traffic from the
 * auditor's, so the compliance figure is not flattered by the act of measuring.
 */
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';

const ROOT = join(homedir(), '.dsh', 'sessions');
const SELF = process.env.DSH_SESSION_ID || 'bcaf3eed-d857-4fea-8ec8-5076c417cf42';
const REVIEW_WORDS = ['review', 'audit', 'verif', 'validat', 'critic', 'gate', 'second opinion', 'sign-off'];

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

let selfCount = 0;
let otherCount = 0;
const selfSessions = new Set();

for await (const f of walk(ROOT)) {
  const isSelf = f.includes(SELF);
  const events = await read(f);
  if (!events.length) continue;
  for (const ev of events) {
    if (ev.type !== 'tool/call') continue;
    const name = ev.data?.name;
    if (name !== 'subagent' && name !== 'subagent_fork') continue;
    let args = {};
    try { args = JSON.parse(ev.data.arguments || '{}'); } catch {}
    const desc = String(args.description || '').toLowerCase();
    if (!REVIEW_WORDS.some((k) => desc.includes(k))) continue;
    if (isSelf) { selfCount += 1; selfSessions.add(SELF.slice(0, 8)); }
    else otherCount += 1;
  }
}

console.log(JSON.stringify({
  auditSession: SELF.slice(0, 8),
  reviewDispatchesFromAuditSession: selfCount,
  reviewDispatchesFromOtherSessions: otherCount,
  selfSharePercent: selfCount + otherCount
    ? Math.round((selfCount / (selfCount + otherCount)) * 100)
    : 0,
  note: 'The audit session dispatches reviewers to do its own work; those count as review traffic.'
}, null, 1));
