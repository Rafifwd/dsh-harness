#!/usr/bin/env node
/**
 * Token-cost ROI per tool.
 *
 * Every tool schema is re-sent on every call, so a tool that is never invoked is
 * a permanent tax on all traffic. This joins schema size (from a live session's
 * request/header) with call counts (from every transcript) to show which tools
 * earn their place.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';

import { homedir } from 'node:os';
const ROOT = process.env.DSH_SESSIONS_ROOT || join(homedir(), '.dsh', 'sessions');
const USAGE = process.env.USAGE_JSON || './out/tool-usage.json';
const HEADER_SESSION = process.env.HEADER_SESSION;

async function* walk(d) {
  let e;
  try { e = await readdir(d, { withFileTypes: true }); } catch { return; }
  for (const x of e) {
    const f = join(d, x.name);
    if (x.isDirectory()) yield* walk(f);
    else if (/^session\.v\d+\.jsonl\.zstd$/.test(x.name)) yield f;
  }
}
function read(f) {
  return new Promise((res) => {
    const c = spawn('zstdcat', [f], { stdio: ['ignore', 'pipe', 'ignore'] });
    const rl = createInterface({ input: c.stdout, crlfDelay: Infinity });
    const out = [];
    rl.on('line', (l) => { if (!l.trim()) return; try { out.push(JSON.parse(l)); } catch {} });
    c.on('close', () => res(out));
    c.on('error', () => res(out));
  });
}

// newest header wins: tool surface changes over time, latest is what ships now
let headerFile = HEADER_SESSION;
if (!headerFile) {
  const { stat } = await import('node:fs/promises');
  const files = [];
  for await (const f of walk(ROOT)) {
    try { files.push({ f, m: (await stat(f)).mtimeMs }); } catch {}
  }
  files.sort((a, b) => b.m - a.m);
  for (const { f } of files) {
    const evs = await read(f);
    const h = evs.find((e) => e.type === 'request/header');
    if (h?.data?.header?.tools?.length) { headerFile = f; break; }
  }
}

const evs = await read(headerFile);
const tools = evs.find((e) => e.type === 'request/header').data.header.tools;
const usage = JSON.parse(await readFile(USAGE, 'utf8'));
const calls = usage.counts || {};

const rows = tools.map((t) => {
  const chars = JSON.stringify(t).length;
  const tokens = Math.round(chars / 4);
  const n = calls[t.name] || 0;
  return { name: t.name, tokens, calls: n, tokensPerCall: n ? +(tokens / n).toFixed(2) : null };
}).sort((a, b) => b.tokens - a.tokens);

const totalTokens = rows.reduce((s, r) => s + r.tokens, 0);
const neverUsed = rows.filter((r) => r.calls === 0);
const neverUsedTokens = neverUsed.reduce((s, r) => s + r.tokens, 0);
const rare = rows.filter((r) => r.calls > 0 && r.calls <= 10);
const rareTokens = rare.reduce((s, r) => s + r.tokens, 0);

const byGroup = {};
for (const r of rows) {
  const g = r.name.startsWith('mcp__google_workspace__') ? 'mcp:google_workspace'
    : r.name.startsWith('mcp__context7__') ? 'mcp:context7'
    : r.name.startsWith('mcp__puppeteer__') ? 'mcp:puppeteer'
    : 'core';
  byGroup[g] ||= { tools: 0, tokens: 0, calls: 0 };
  byGroup[g].tools += 1;
  byGroup[g].tokens += r.tokens;
  byGroup[g].calls += r.calls;
}

console.log(JSON.stringify({
  headerSession: headerFile.split('/').slice(-2)[0],
  totalTools: tools.length,
  totalSchemaTokens: totalTokens,
  sessionsMeasured: usage.sessions,
  totalToolCalls: usage.totalToolCalls,
  waste: {
    neverUsed: { count: neverUsed.length, tokens: neverUsedTokens, share: `${Math.round(neverUsedTokens / totalTokens * 100)}%` },
    usedAtMost10: { count: rare.length, tokens: rareTokens, share: `${Math.round(rareTokens / totalTokens * 100)}%` }
  },
  byGroup,
  neverUsedTools: neverUsed.map((r) => `${r.name} (${r.tokens}t)`),
  topCostLowUse: rows.filter((r) => r.calls <= 5).slice(0, 25).map((r) => ({ name: r.name, tokens: r.tokens, calls: r.calls }))
}, null, 2));
