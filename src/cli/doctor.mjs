#!/usr/bin/env node
/**
 * Read-only health check for DSH routing, bridges, config drift, and guard state.
 * Never mutates host files or fails solely because optional services are stopped.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ROSTER, BRIDGE_PORTS, probeBridge } from '../../v3/plugin/index.js';

const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh');
const STATE_PATH = process.env.ROUTING_GUARD_STATE || join(DSH_HOME, 'routing-guard-state.json');
const LEDGER_PATH = process.env.ROUTING_GUARD_LEDGER || join(DSH_HOME, 'routing-guard-ledger.jsonl');
const CORDIS_PATH = process.env.DSH_CORDIS || join(DSH_HOME, 'profiles', 'dsh-tui', 'cordis.patch.yml');
const GATEWAY_URL = process.env.NINE_ROUTER_URL || 'http://127.0.0.1:20128/v1/models';
const jsonOut = process.argv.includes('--json');

async function fetchJson(url, timeoutMs = 2000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ac.signal });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, data: await res.json() };
  } catch (err) {
    return { ok: false, error: err?.name === 'AbortError' ? 'timeout' : (err?.message || 'unreachable') };
  } finally {
    clearTimeout(timer);
  }
}

function inspectState() {
  const result = { statePath: STATE_PATH, stateExists: existsSync(STATE_PATH), ledgerPath: LEDGER_PATH, ledgerExists: existsSync(LEDGER_PATH) };
  if (result.stateExists) {
    try {
      const raw = readFileSync(STATE_PATH, 'utf8');
      const data = JSON.parse(raw);
      result.stateBytes = statSync(STATE_PATH).size;
      result.slots = (data.slots || []).length;
      result.children = (data.children || []).length;
      result.reservations = (data.reservations || []).length;
      result.writes = (data.writes || []).length;
      result.reviews = (data.reviews || []).length;
    } catch (err) {
      result.stateError = err.message;
    }
  }
  if (result.ledgerExists) {
    try {
      result.ledgerBytes = statSync(LEDGER_PATH).size;
    } catch {}
  }
  return result;
}

const gateway = await fetchJson(GATEWAY_URL, 2500);
const bridge = await probeBridge(1500);
const stateInfo = inspectState();

const served = gateway.ok && Array.isArray(gateway.data?.data)
  ? new Set(gateway.data.data.map((m) => m.id))
  : null;

const rosterDrift = [];
if (served) {
  for (const [role, target] of Object.entries(ROSTER)) {
    if (!served.has(target.model)) rosterDrift.push({ role, model: target.model });
  }
}

const report = {
  gateway: gateway.ok
    ? { ok: true, url: GATEWAY_URL, models: gateway.data?.data?.length || 0 }
    : { ok: false, url: GATEWAY_URL, detail: gateway.error || `HTTP ${gateway.status}` },
  bridge: { ok: bridge.ok, ports: BRIDGE_PORTS, summary: bridge.text },
  cordisExists: existsSync(CORDIS_PATH),
  rosterCount: Object.keys(ROSTER).length,
  rosterMissingFromGateway: rosterDrift,
  state: stateInfo
};

if (jsonOut) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log('dsh-harness doctor');
  console.log(`  gateway : ${report.gateway.ok ? `OK (${report.gateway.models} models at ${GATEWAY_URL})` : `unreachable (${report.gateway.detail})`}`);
  console.log(`  bridges : ${report.bridge.ok ? 'at least one live' : 'none live'} (agent:${BRIDGE_PORTS.agent}, text:${BRIDGE_PORTS.textOnly})`);
  console.log(`  profile : ${report.cordisExists ? CORDIS_PATH : `not present (${CORDIS_PATH})`}`);
  if (served) {
    console.log(`  roster  : ${report.rosterMissingFromGateway.length === 0 ? `all ${report.rosterCount} roles present in /v1/models` : `${report.rosterMissingFromGateway.length} missing: ${report.rosterMissingFromGateway.map((r) => `${r.role}=${r.model}`).join(', ')}`}`);
  } else {
    console.log('  roster  : unchecked (gateway unreachable)');
  }
  if (stateInfo.stateExists) {
    console.log(`  state   : ${stateInfo.stateBytes} bytes (slots=${stateInfo.slots ?? '?'}, resv=${stateInfo.reservations ?? '?'}, writes=${stateInfo.writes ?? '?'}, reviews=${stateInfo.reviews ?? '?'})`);
  } else {
    console.log('  state   : not created yet');
  }
}
