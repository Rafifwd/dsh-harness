#!/usr/bin/env node
/**
 * Guard-effectiveness probes.
 *
 * Each probe answers one question with a number, so a claim about a guard can
 * be checked instead of believed. All probes read transcripts and call exported
 * pure functions only; nothing here mutates state or touches a live agent.
 *
 * Sections are printed one after another, separated by a rule, so a single run
 * reproduces every guard figure quoted in the audit report.
 *
 * Usage: node scripts/probes/guard-facts.mjs [--section=family|compliance|blocks|errors|delegation]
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
const sectionArg = process.argv.find((a) => a.startsWith('--section='));
const SECTION = sectionArg ? sectionArg.split('=')[1] : null;

async function* walk(dir) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory()) yield* walk(full);
    else if (/^session\.v\d+\.jsonl\.zstd$/.test(e.name)) yield full;
  }
}

function readTranscript(file) {
  return new Promise((resolve) => {
    const child = spawn('zstdcat', [file], { stdio: ['ignore', 'pipe', 'ignore'] });
    const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
    const events = [];
    rl.on('line', (line) => {
      if (!line.trim()) return;
      try { events.push(JSON.parse(line)); } catch {}
    });
    child.on('close', () => resolve(events));
    child.on('error', () => resolve(events));
  });
}

const textOf = (content) => Array.isArray(content)
  ? content.map((part) => part?.text || '').join('\n')
  : (typeof content === 'string' ? content : '');

const REVIEW_WORDS = ['review', 'audit', 'verif', 'validat', 'critic', 'gate',
  'second opinion', 'sign-off', 'signoff'];

async function* transcripts() {
  for await (const f of walk(ROOT)) {
    const events = await readTranscript(f);
    if (events.length) yield { file: f, events };
  }
}

// ── Section: family classification ────────────────────────────────────────────
async function sectionFamily() {
  let plugin;
  try {
    plugin = await import(PLUGIN);
  } catch (error) {
    console.log(`family: cannot load plugin at ${PLUGIN} (${error.code || error.message})`);
    return;
  }
  // Pairs that exist in the current gateway catalog. cx/* and cbai/* dominated
  // the historical data but are no longer served, so they are not used here:
  // an example that cannot be run today proves nothing about today.
  const pairs = [
    ['zd/gpt-6.1-sol', 'ag/gpt-oss-120b-medium', 'sama-sama GPT'],
    ['ag/gemini-3.8-flash', 'zd/gemini-4-argon', 'sama-sama Gemini'],
    ['ag/claude-sonnet-5-5', 'zd/claude-sonnet-5-5', 'sama-sama Claude'],
    ['ocp/glm-5.3-flash', 'hive/zai-org/glm-5.3-flash', 'model identik, jalur berbeda'],
    ['ocp/mimo-v2.6-flash', 'oc/muse-spark-1.3-contributor-free', 'dua free-tier berbeda']
  ];
  console.log('=== family() classification ===');
  for (const [a, b, note] of pairs) {
    const fa = plugin.family(a);
    const fb = plugin.family(b);
    const verdict = fa === fb ? 'SAME' : 'DIFF';
    const suspicion = /identik/.test(note) && verdict === 'DIFF'
      ? '  <-- self-review would PASS the gate'
      : '';
    console.log(`  ${verdict}  ${fa.padEnd(16)} vs ${fb.padEnd(16)} ${a} | ${b}  (${note})${suspicion}`);
  }
}

// ── Section: cross-family compliance of real dispatches ──────────────────────
async function sectionCompliance() {
  let plugin;
  try { plugin = await import(PLUGIN); } catch { plugin = null; }
  const family = plugin?.family || ((m) => String(m || '').split('/')[0] || 'unknown');
  const CUT = Date.parse(process.env.RECENT_CUT || '2026-10-27T00:00:00Z');
  const buckets = { all: { same: 0, diff: 0 }, recent: { same: 0, diff: 0 } };
  const pairs = {};
  let reviewDispatch = 0;

  for await (const { events } of transcripts()) {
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
      reviewDispatch += 1;
      const same = family(reviewer) === family(parentModel);
      const key = `${family(parentModel)} -> ${family(reviewer)}`;
      pairs[key] = (pairs[key] || 0) + 1;
      buckets.all[same ? 'same' : 'diff'] += 1;
      if ((ev.time || 0) >= CUT) buckets.recent[same ? 'same' : 'diff'] += 1;
    }
  }
  const pct = (b) => (b.same + b.diff ? Math.round((b.diff / (b.same + b.diff)) * 100) : 0);
  console.log('=== cross-family compliance of review dispatches ===');
  console.log(`  review-shaped dispatches: ${reviewDispatch}`);
  console.log(`  all data      : ${buckets.all.same} same-family, ${buckets.all.diff} cross-family -> ${pct(buckets.all)}% cross-family`);
  console.log(`  since cutoff  : ${buckets.recent.same} same-family, ${buckets.recent.diff} cross-family -> ${pct(buckets.recent)}% cross-family`);
  console.log('  top pairs:');
  for (const [k, v] of Object.entries(pairs).sort((a, b) => b[1] - a[1]).slice(0, 8)) {
    console.log(`    ${String(v).padStart(4)}  ${k}`);
  }
}

// ── Section: guard blocks that actually fired ────────────────────────────────
async function sectionBlocks() {
  const PATTERNS = {
    crossFamily: /^Error: Cross-family review gate/,
    effort: /^Error: Effort contract/,
    bridge: /^Error: Bridge route/,
    delegation: /^Error: Delegation-only/
  };
  const stats = {};
  for (const key of Object.keys(PATTERNS)) stats[key] = { count: 0, byTool: {}, days: {} };

  for await (const { events } of transcripts()) {
    const names = new Map();
    for (const ev of events) {
      if (ev.type === 'tool/call') names.set(ev.data?.callId, ev.data?.name);
      if (ev.type !== 'tool/result') continue;
      const message = ev.data?.message || {};
      const text = textOf(message.content).trim();
      if (message.isError !== true && !text.startsWith('Error:')) continue;
      for (const [key, pattern] of Object.entries(PATTERNS)) {
        if (!pattern.test(text)) continue;
        const tool = names.get(message.toolCallId) || '?';
        stats[key].count += 1;
        stats[key].byTool[tool] = (stats[key].byTool[tool] || 0) + 1;
        const day = new Date(ev.time || 0).toISOString().slice(0, 10);
        stats[key].days[day] = (stats[key].days[day] || 0) + 1;
      }
    }
  }
  console.log('=== guard blocks (strict Error: prefix) ===');
  for (const [key, s] of Object.entries(stats)) {
    const days = Object.entries(s.days).sort();
    console.log(`  ${key}: ${s.count}`);
    console.log(`    byTool: ${JSON.stringify(s.byTool)}`);
    console.log(`    days:   ${days.map(([d, c]) => `${d}:${c}`).join(' ')}`);
  }
}

// ── Section: error rate from the official isError flag ──────────────────────
async function sectionErrors() {
  const CUT = Date.parse(process.env.RECENT_CUT || '2026-10-20T00:00:00Z');
  const all = { results: 0, errors: 0 };
  const recent = { results: 0, errors: 0 };
  const byTool = {};

  for await (const { events } of transcripts()) {
    const names = new Map();
    for (const ev of events) {
      if (ev.type === 'tool/call') names.set(ev.data?.callId, ev.data?.name);
      if (ev.type !== 'tool/result') continue;
      const message = ev.data?.message || {};
      const isError = message.isError === true;
      all.results += 1;
      if (isError) all.errors += 1;
      if ((ev.time || 0) >= CUT) {
        recent.results += 1;
        if (isError) recent.errors += 1;
      }
      if (isError) {
        const tool = names.get(message.toolCallId) || '?';
        byTool[tool] = (byTool[tool] || 0) + 1;
      }
    }
  }
  const pct = (b) => (b.results ? Math.round((b.errors / b.results) * 1000) / 10 : 0);
  console.log('=== tool error rate (isError flag, not text matching) ===');
  console.log(`  all data    : ${all.errors}/${all.results} = ${pct(all)}%`);
  console.log(`  since cutoff: ${recent.errors}/${recent.results} = ${pct(recent)}%`);
  console.log(`  top tools   : ${JSON.stringify(Object.entries(byTool).sort((a, b) => b[1] - a[1]).slice(0, 8))}`);
}

// ── Section: what delegation-only can still let through ─────────────────────
async function sectionDelegation() {
  let plugin;
  try { plugin = await import(PLUGIN); } catch (error) {
    console.log(`delegation: cannot load plugin (${error.code || error.message})`);
    return;
  }
  const probes = ['bash', 'edit', 'write', 'read', 'glob', 'grep', 'web_search',
    'web_fetch', 'skill', 'send_message', 'present', 'todo_write', 'subagent',
    'subagent_fork', 'workflow', 'ralph', 'ask_user_question', 'list_agents',
    'job_output', 'read_image', 'find_dsh_plugin',
    'mcp__puppeteer__puppeteer_navigate', 'mcp__context7__query-docs'];
  const blocked = probes.filter((p) => plugin.isWorkTool(p));
  const allowed = probes.filter((p) => !plugin.isWorkTool(p));
  console.log('=== delegation-only coverage (isWorkTool) ===');
  console.log(`  BLOCKED (${blocked.length}): ${blocked.join(', ')}`);
  console.log(`  ALLOWED (${allowed.length}): ${allowed.join(', ')}`);
  const suspicious = allowed.filter((n) => n === 'workflow' || n === 'ralph');
  if (suspicious.length) {
    console.log(`  WARNING: ${suspicious.join(', ')} still allowed at root — delegation-only does not mean "no orchestration"`);
  }
}

const sections = {
  family: sectionFamily,
  compliance: sectionCompliance,
  blocks: sectionBlocks,
  errors: sectionErrors,
  delegation: sectionDelegation
};

for (const [name, fn] of Object.entries(sections)) {
  if (SECTION && SECTION !== name) continue;
  await fn();
  console.log();
}
