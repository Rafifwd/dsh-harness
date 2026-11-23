#!/usr/bin/env node
/**
 * Compare the routes DSH declares in cordis.patch.yml against what the gateway
 * actually serves. Reads config only; never writes it.
 *
 * Drift here is not cosmetic: contextWindow/maxTokens feed the harness's
 * compaction and truncation decisions, so a stale number causes either a
 * rejected request (too high) or an avoidable overflow (too low).
 */
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const CORDIS = process.env.DSH_CORDIS
  || join(homedir(), '.dsh', 'profiles', 'dsh-tui', 'cordis.patch.yml');
const GATEWAY = process.env.NINE_ROUTER_URL || 'http://127.0.0.1:20128/v1/models';

const raw = readFileSync(CORDIS, 'utf8');

/** Minimal YAML read of the nine-router model block: id/contextWindow/maxTokens. */
function parseDeclared(text) {
  const declared = new Map();
  const lines = text.split('\n');
  let inModels = false;
  let current = null;
  for (const line of lines) {
    if (/^\s*models:\s*$/.test(line)) { inModels = true; continue; }
    if (inModels && /^\s{0,8}[a-zA-Z].*:\s*$/.test(line) && !/^\s*-\s/.test(line)) {
      const indent = line.match(/^\s*/)[0].length;
      if (indent <= 8) { inModels = false; current = null; continue; }
    }
    if (!inModels) continue;
    const idMatch = line.match(/^\s*-\s*id:\s*(\S+)\s*$/);
    if (idMatch) {
      current = { id: idMatch[1], contextWindow: null, maxTokens: null, efforts: null };
      declared.set(current.id, current);
      continue;
    }
    if (!current) continue;
    const ctx = line.match(/^\s*contextWindow:\s*(\d+)/);
    if (ctx) current.contextWindow = Number(ctx[1]);
    const mx = line.match(/^\s*maxTokens:\s*(\d+)/);
    if (mx) current.maxTokens = Number(mx[1]);
    if (/^\s*reasoningEfforts:\s*$/.test(line)) current.efforts = {};
    else if (current.efforts) {
      const e = line.match(/^\s+(off|low|medium|high|xhigh|max):\s*(\S*)\s*$/);
      if (e) current.efforts[e[1]] = e[2];
    }
  }
  return declared;
}

const declared = parseDeclared(raw);
const resp = await fetch(GATEWAY);
const catalog = await resp.json();
const served = new Map(catalog.data.map((m) => [m.id, m]));

const rows = [];
for (const [id, d] of declared) {
  const s = served.get(id);
  rows.push({
    id,
    exists: Boolean(s),
    declaredCtx: d.contextWindow,
    servedCtx: s?.context_length ?? null,
    declaredOut: d.maxTokens,
    servedOut: s?.max_completion_tokens ?? null,
    declaredEffort: d.efforts ? Object.keys(d.efforts).join('|') : null,
    servedEffortSupported: s?.capabilities?.thinkingEffortSupported ?? null,
    servedVision: s?.capabilities?.vision ?? null
  });
}

const missing = rows.filter((r) => !r.exists);
const ctxMismatch = rows.filter((r) => r.exists && r.declaredCtx !== null && r.servedCtx !== null && r.declaredCtx !== r.servedCtx);
const outMismatch = rows.filter((r) => r.exists && r.declaredOut !== null && r.servedOut !== null && r.declaredOut !== r.servedOut);
const effortLie = rows.filter((r) => r.exists
  && /high|xhigh|max/.test(r.declaredEffort || '')
  && r.servedEffortSupported === false);

const servedIds = [...served.keys()];
const byProvider = {};
for (const id of servedIds) {
  const p = id.split('/')[0];
  byProvider[p] = (byProvider[p] || 0) + 1;
}

console.log(JSON.stringify({
  cordisPath: CORDIS,
  gateway: GATEWAY,
  declaredCount: declared.size,
  servedCount: served.size,
  smallDrift: {
    missingFromGateway: missing.map((r) => r.id),
    contextWindowMismatch: ctxMismatch.map((r) => ({ id: r.id, declared: r.declaredCtx, served: r.servedCtx })),
    maxTokensMismatch: outMismatch.map((r) => ({ id: r.id, declared: r.declaredOut, served: r.servedOut })),
    declaredEffortButGatewaySaysUnsupported: effortLie.map((r) => r.id)
  },
  providersServed: byProvider,
  providersDeclared: [...new Set([...declared.keys()].map((k) => k.split('/')[0]))],
  unDeclaredFreeRoutes: servedIds.filter((id) => /^(oc|mmf)\//.test(id))
}, null, 2));
