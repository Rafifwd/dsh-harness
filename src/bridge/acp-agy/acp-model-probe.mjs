import { spawn } from 'node:child_process';
const child = spawn('agy', ['acp', '--dangerously-skip-permissions'], { cwd: '/tmp', stdio: ['pipe','pipe','pipe'] });
let nextId = 1; const pending = new Map(); let buf = '';
const send = o => child.stdin.write(JSON.stringify(o)+'\n');
const request = (method, params) => new Promise((res, rej) => {
  const id = nextId++; pending.set(id, {res, rej});
  send({jsonrpc:'2.0', id, method, params});
  setTimeout(()=>{ if(pending.has(id)){pending.delete(id); rej(new Error('timeout '+method));} }, 180000);
});
child.stdout.on('data', c => { buf += c.toString(); let i;
  while((i = buf.indexOf('\n')) >= 0){ const line = buf.slice(0,i).trim(); buf = buf.slice(i+1);
    if(!line) continue; let m; try{m = JSON.parse(line);}catch{continue;}
    if(m.id !== undefined && (m.result !== undefined || m.error !== undefined)){ const p = pending.get(m.id); if(p){pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);} }
    else if(m.method === 'session/request_permission'){ send({jsonrpc:'2.0', id:m.id, result:{outcome:{outcome:'selected', optionId:'allow_once'}}}); }
  }
});
child.stderr.on('data', d => { const s = d.toString(); if(!/^\s*$/.test(s)) process.stderr.write('[agy] '+s); });
const out = {};
try {
  await request('initialize', { protocolVersion: 1, clientCapabilities: { fs:{readTextFile:false,writeTextFile:false}, terminal:false }, clientInfo:{name:'probe',version:'0'} });
  const s = await request('session/new', { cwd:'/tmp', mcpServers: [] });
  out.before = s.configOptions?.find(o=>o.id==='model')?.currentValue;
  try {
    const r = await request('session/set_config_option', { sessionId: s.sessionId, configId: 'model', value: 'gemini-4-argon' });
    out.setResult = r;
  } catch(e) { out.setError = String(e.message).slice(0,300); }
  try {
    const r2 = await request('session/set_config_option', { sessionId: s.sessionId, configId: 'thought_level', value: 'medium' });
    out.setThought = r2;
  } catch(e) { out.setThoughtError = String(e.message).slice(0,300); }
  out.after = 'unknown';
  const p = await request('session/prompt', { sessionId: s.sessionId, prompt:[{type:'text', text:'Reply with exactly: MODEL-SET-OK'}] });
  out.prompt = p;
} catch (e) { out.fatal = String(e.message).slice(0,400); }
child.kill('SIGTERM');
await new Promise(r=>setTimeout(r,300));
console.log(JSON.stringify(out, null, 1));
