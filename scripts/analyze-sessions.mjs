#!/usr/bin/env node
/**
 * Read-only analyzer for DSH session transcripts.
 *
 * Answers four questions the audit needs measured rather than guessed:
 *   1. How many tokens of fixed overhead does every call carry (system prompt,
 *      tool schemas, skill catalog, routing injection)?
 *   2. Which skills are actually invoked, and how often?
 *   3. Which routes actually run, versus what the policy text claims?
 *   4. How much delegation happens, and with what model/effort shape?
 *
 * Sessions are zstd-compressed JSONL. Nothing is written back to ~/.dsh.
 */
import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';

const SESSIONS_ROOT = process.env.DSH_SESSIONS_ROOT || join(homedir(), '.dsh', 'sessions');

/** ~4 chars per token is the standard rough estimate; report chars too. */
const estTokens = (chars) => Math.round(chars / 4);

async function* walkTranscripts(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walkTranscripts(full);
    } else if (entry.isFile() && /^session\.v\d+\.jsonl\.zstd$/.test(entry.name)) {
      yield full;
    }
  }
}

/** Stream-decompress one transcript and hand parsed events to a callback. */
function readTranscript(file) {
  return new Promise((resolve) => {
    const child = spawn('zstdcat', [file], { stdio: ['ignore', 'pipe', 'ignore'] });
    const events = [];
    const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      if (!line.trim()) return;
      try {
        events.push(JSON.parse(line));
      } catch {
        // a torn final line is not worth failing the whole session over
      }
    });
    child.on('close', () => resolve(events));
    child.on('error', () => resolve(events));
  });
}

const textOf = (content) => {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === 'object' && typeof part.text === 'string' ? part.text : ''))
      .join('\n');
  }
  return '';
};

/** Split a system prompt into the sections that cost tokens on every call. */
function measureSections(text) {
  const sections = { skillCatalog: 0, globalPolicy: 0, statusLine: 0, basePrompt: 0 };
  // The skill catalog is rendered as a list of "- `name`: description" lines
  // inside the available-skills reminder block.
  const skillBlock = text.match(/<available_skills>[\s\S]*?<\/available_skills>/i)
    || text.match(/- `[a-z0-9-]+`: [\s\S]*?(?=\n\n|$)/i);
  if (skillBlock) sections.skillCatalog = skillBlock[0].length;
  const policyBlock = text.match(/# Global Agent Policy[\s\S]*?(?=\n#{1,2} |$)/i);
  if (policyBlock) sections.globalPolicy = policyBlock[0].length;
  const statusBlock = text.match(/\[Status line\][\s\S]*?(?=\n\n|$)/i);
  if (statusBlock) sections.statusLine = statusBlock[0].length;
  sections.basePrompt = text.length;
  return sections;
}

async function analyzeSession(file) {
  const events = await readTranscript(file);
  if (!events.length) return null;

  const record = {
    file,
    id: null,
    createdAt: null,
    cwd: null,
    origin: null,
    model: null,
    provider: null,
    contextWindow: null,
    systemPromptChars: 0,
    systemPromptHashFirst: null,
    systemPromptHashes: new Set(),
    toolsSchemaChars: 0,
    toolCount: 0,
    sections: null,
    skillInvocations: [],
    toolCalls: Object.create(null),
    subagentCalls: [],
    steps: 0,
    turns: 0,
    hadRoutingInjection: false,
    routingInjectionChars: 0,
    mcpToolCount: 0
  };

  for (const ev of events) {
    if (ev.type === 'session') {
      record.id = ev.data?.id ?? ev.id ?? null;
      record.createdAt = ev.data?.createdAt ?? ev.createdAt ?? null;
      record.cwd = ev.data?.cwd ?? null;
      record.origin = ev.data?.origin ?? null;
    }
    if (ev.type === 'request/context') {
      record.provider = ev.data?.provider ?? record.provider;
      record.model = ev.data?.model ?? record.model;
      record.contextWindow = ev.data?.contextWindow ?? record.contextWindow;
    }
    if (ev.type === 'step/start') record.steps += 1;
    if (ev.type === 'turn/start') record.turns += 1;

    if (ev.type === 'system/message') {
      const text = textOf(ev.data?.message?.content);
      if (!record.systemPromptChars) {
        record.systemPromptChars = text.length;
        record.sections = measureSections(text);
        if (/Adaptive Routing Policy/i.test(text)) {
          record.hadRoutingInjection = true;
          const m = text.match(/\[Adaptive Routing Policy[\s\S]*$/);
          record.routingInjectionChars = m ? m[0].length : 0;
        }
      }
      record.systemPromptHashes.add(simpleHash(text));
    }

    if (ev.type === 'request/header') {
      const tools = ev.data?.header?.tools;
      if (Array.isArray(tools)) {
        record.toolCount = Math.max(record.toolCount, tools.length);
        record.mcpToolCount = Math.max(
          record.mcpToolCount,
          tools.filter((t) => String(t.name || '').startsWith('mcp__')).length
        );
        record.toolsSchemaChars = Math.max(
          record.toolsSchemaChars,
          JSON.stringify(tools).length
        );
      }
      const cfg = ev.data?.header?.config;
      if (cfg?.model) record.model = cfg.model;
      if (cfg?.provider) record.provider = cfg.provider;
      const sys = ev.data?.header?.system;
      if (typeof sys === 'string' && !record.systemPromptChars) {
        record.systemPromptChars = sys.length;
      }
    }

    if (ev.type === 'tool/call') {
      const call = ev.data || {};
      const name = call.name;
      let callArgs = {};
      if (typeof call.arguments === 'string') {
        try { callArgs = JSON.parse(call.arguments); } catch { callArgs = {}; }
      } else if (call.arguments && typeof call.arguments === 'object') {
        callArgs = call.arguments;
      }
      if (name) {
        record.toolCalls[name] = (record.toolCalls[name] || 0) + 1;
        if (name === 'skill') {
          record.skillInvocations.push({ name: callArgs.name ?? 'unknown', ts: ev.time });
        }
        if (name === 'subagent' || name === 'subagent_fork') {
          const args = callArgs;
          record.subagentCalls.push({
            tool: name,
            provider: args.provider ?? null,
            model: args.model ?? null,
            effort: args.reasoning_effort ?? null,
            background: args.run_in_background ?? null,
            description: String(args.description ?? '').slice(0, 80)
          });
        }
      }
    }
  }

  record.systemPromptHashCount = record.systemPromptHashes.size;
  delete record.systemPromptHashes;
  return record;
}

function simpleHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

const pct = (arr, p) => {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
};

const main = async () => {
  const files = [];
  for await (const f of walkTranscripts(SESSIONS_ROOT)) files.push(f);

  const records = [];
  for (const f of files) {
    const r = await analyzeSession(f);
    if (r) records.push(r);
  }

  const overhead = records.map((r) => r.systemPromptChars + r.toolsSchemaChars).filter((n) => n > 0);
  const sysPrompt = records.map((r) => r.systemPromptChars).filter((n) => n > 0);
  const toolSchema = records.map((r) => r.toolsSchemaChars).filter((n) => n > 0);

  const skillCounts = Object.create(null);
  for (const r of records) {
    for (const inv of r.skillInvocations) skillCounts[inv.name] = (skillCounts[inv.name] || 0) + 1;
  }

  const routeCounts = Object.create(null);
  const effortCounts = Object.create(null);
  let subagentTotal = 0;
  let foregroundBridge = 0;
  let effortOnWrongRoute = 0;
  for (const r of records) {
    if (r.model) routeCounts[r.model] = (routeCounts[r.model] || 0) + 1;
    for (const sc of r.subagentCalls) {
      subagentTotal += 1;
      const route = sc.model || `(inherit) ${r.model}`;
      effortCounts[route] = (effortCounts[route] || 0) + 1;
      if (sc.tool === 'subagent' && sc.background === false &&
          String(sc.model || '').startsWith('ocp/')) foregroundBridge += 1;
      if (sc.effort !== null && sc.effort !== undefined &&
          !String(sc.model || '').includes('deepseek-v4.1-flash-1017')) {
        effortOnWrongRoute += 1;
      }
    }
  }

  const skillCat = records.map((r) => r.sections?.skillCatalog || 0).filter((n) => n > 0);
  const policySec = records.map((r) => r.sections?.globalPolicy || 0).filter((n) => n > 0);
  const withRouting = records.filter((r) => r.hadRoutingInjection);
  const report = {
    generatedAt: new Date().toISOString(),
    sessionsRoot: SESSIONS_ROOT,
    sessions: records.length,
    overhead: {
      note: 'chars/4 estimate; system prompt + tool JSON schema per call',
      systemPromptChars: { p50: pct(sysPrompt, 50), p90: pct(sysPrompt, 90), max: Math.max(0, ...sysPrompt) },
      systemPromptTokens: { p50: estTokens(pct(sysPrompt, 50)), p90: estTokens(pct(sysPrompt, 90)) },
      toolSchemaChars: { p50: pct(toolSchema, 50), p90: pct(toolSchema, 90), max: Math.max(0, ...toolSchema) },
      toolSchemaTokens: { p50: estTokens(pct(toolSchema, 50)), p90: estTokens(pct(toolSchema, 90)) },
      totalFixedTokens: { p50: estTokens(pct(overhead, 50)), p90: estTokens(pct(overhead, 90)) }
    },
    routingInjection: {
      sessionsWithInjection: withRouting.length,
      avgChars: withRouting.length
        ? Math.round(withRouting.reduce((s, r) => s + r.routingInjectionChars, 0) / withRouting.length)
        : 0,
      avgTokens: withRouting.length
        ? estTokens(Math.round(withRouting.reduce((s, r) => s + r.routingInjectionChars, 0) / withRouting.length))
        : 0
    },
    promptSections: {
      note: 'per-session system prompt sections, chars/4 tokens',
      skillCatalogChars: skillCat.length ? { p50: pct(skillCat, 50), max: Math.max(...skillCat) } : null,
      skillCatalogTokens: skillCat.length ? estTokens(pct(skillCat, 50)) : null,
      globalPolicyChars: policySec.length ? { p50: pct(policySec, 50), max: Math.max(...policySec) } : null,
      globalPolicyTokens: policySec.length ? estTokens(pct(policySec, 50)) : null,
      routingInjectionTokens: withRouting.length
        ? estTokens(Math.round(withRouting.reduce((s, r) => s + r.routingInjectionChars, 0) / withRouting.length))
        : 0
    },
    mcp: {
      sessionsWithMcpTools: records.filter((r) => r.mcpToolCount > 0).length,
      avgMcpToolCount: records.length
        ? Math.round(records.reduce((s, r) => s + r.mcpToolCount, 0) / records.length)
        : 0,
      avgToolCount: records.length
        ? Math.round(records.reduce((s, r) => s + r.toolCount, 0) / records.length)
        : 0
    },
    skills: {
      invokedTotal: Object.values(skillCounts).reduce((a, b) => a + b, 0),
      sessionsUsingAnySkill: records.filter((r) => r.skillInvocations.length > 0).length,
      bySkill: Object.fromEntries(Object.entries(skillCounts).sort((a, b) => b[1] - a[1]))
    },
    routes: {
      byModel: Object.fromEntries(Object.entries(routeCounts).sort((a, b) => b[1] - a[1])),
      subagentDispatches: subagentTotal,
      subagentByRoute: Object.fromEntries(Object.entries(effortCounts).sort((a, b) => b[1] - a[1])),
      foregroundBridgeViolations: foregroundBridge,
      effortOnIncapableRoute: effortOnWrongRoute
    },
    promptStability: {
      sessionsWithMultipleSystemPrompts: records.filter((r) => r.systemPromptHashCount > 1).length,
      maxDistinctSystemPrompts: Math.max(0, ...records.map((r) => r.systemPromptHashCount))
    }
  };

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
};

main().catch((err) => {
  process.stderr.write(`analyzer failed: ${err.message}\n`);
  process.exit(1);
});
