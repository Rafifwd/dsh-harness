// Minimal ACP client probe against `agy acp` (stdio JSON-RPC, NDJSON framing).
// Goal: prove an external harness can drive Antigravity's Gemini models through
// Google's own supported ACP surface, without reusing OAuth tokens.
import { spawn } from 'node:child_process';

const AGY = process.env.AGY_BIN || 'agy';
const child = spawn(AGY, ['acp', '--dangerously-skip-permissions'], {
  cwd: process.env.PROBE_CWD || '/tmp',
  stdio: ['pipe', 'pipe', 'pipe'],
});

let nextId = 1;
const pending = new Map();
const events = [];

function send(obj) {
  child.stdin.write(JSON.stringify(obj) + '\n');
}
function request(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    send({ jsonrpc: '2.0', id, method, params });
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error(`timeout: ${method}`));
      }
    }, 180000);
  });
}

let buf = '';
child.stdout.on('data', (chunk) => {
  buf += chunk.toString('utf8');
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    if (msg.id !== undefined && (msg.result !== undefined || msg.error !== undefined)) {
      const p = pending.get(msg.id);
      if (p) {
        pending.delete(msg.id);
        msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
      }
    } else if (msg.method === 'session/update') {
      events.push(msg.params);
      const u = msg.params?.update;
      if (u?.sessionUpdate === 'agent_message_chunk') {
        process.stdout.write(u.content?.text ?? '');
      }
    } else if (msg.method === 'session/request_permission') {
      // Auto-allow: this probe only reads.
      send({ jsonrpc: '2.0', id: msg.id, result: { outcome: { outcome: 'selected', optionId: 'allow_once' } } });
    } else if (msg.id !== undefined && msg.method) {
      send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'not supported' } });
    }
  }
});
child.stderr.on('data', (d) => process.stderr.write('[agy] ' + d.toString()));

const result = { steps: [] };
try {
  const init = await request('initialize', {
    protocolVersion: 1,
    clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    clientInfo: { name: 'dsh-acp-probe', version: '0.0.1' },
  });
  result.steps.push({ step: 'initialize', ok: true, agentInfo: init.agentInfo, capabilities: init.agentCapabilities, authMethods: (init.authMethods || []).map(m => m.id) });

  const session = await request('session/new', { cwd: process.env.PROBE_CWD || '/tmp', mcpServers: [] });
  result.steps.push({ step: 'session/new', ok: true, sessionId: session.sessionId, models: session.models ?? null, configOptions: session.configOptions ?? null });

  const prompt = await request('session/prompt', {
    sessionId: session.sessionId,
    prompt: [{ type: 'text', text: 'Reply with exactly: ACP-BRIDGE-OK' }],
  });
  result.steps.push({ step: 'session/prompt', ok: true, stopReason: prompt.stopReason });
  result.events = events.length;
} catch (e) {
  result.error = String(e && e.message ? e.message : e);
}
child.kill('SIGTERM');
await new Promise(r => setTimeout(r, 300));
console.log('\n\n=== PROBE RESULT ===');
console.log(JSON.stringify(result, null, 2));
