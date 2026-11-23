import { spawn } from 'node:child_process';
const settings = process.argv[2];
const args = ['acp', '--dangerously-skip-permissions'];
if (settings) args.push('--settings', settings);
const child = spawn('agy', args, { cwd: '/tmp', stdio: ['pipe','pipe','pipe'] });
let nextId = 1; const pending = new Map(); let buf = '';
const send = o => child.stdin.write(JSON.stringify(o)+'\n');
const request = (method, params) => new Promise((res, rej) => {
  const id = nextId++; pending.set(id, {res, rej});
  send({jsonrpc:'2.0', id, method, params});
  setTimeout(()=>{ if(pending.has(id)){pending.delete(id); rej(new Error('timeout '+method));} }, 120000);
});
child.stdout.on('data', c => { buf += c.toString(); let i;
  while((i = buf.indexOf('\n')) >= 0){ const line = buf.slice(0,i).trim(); buf = buf.slice(i+1);
    if(!line) continue; let m; try{m = JSON.parse(line);}catch{continue;}
    if(m.id !== undefined && (m.result !== undefined || m.error !== undefined)){ const p = pending.get(m.id); if(p){pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);} }
    else if(m.method === 'session/request_permission'){ send({jsonrpc:'2.0', id:m.id, result:{outcome:{outcome:'selected', optionId:'allow_once'}}}); }
  }
});
child.stderr.on('data', d => process.stderr.write('[agy] '+d.toString()));
try {
  await request('initialize', { protocolVersion: 1, clientCapabilities:{fs:{readTextFile:false,writeTextFile:false},terminal:false}, clientInfo:{name:'probe',version:'0'} });
  const s = await request('session/new', { cwd:'/tmp', mcpServers: [] });
  const m = s.configOptions?.find(o=>o.id==='model')?.currentValue;
  const t = s.configOptions?.find(o=>o.id==='thought_level')?.currentValue;
  const p = await request('session/prompt', { sessionId: s.sessionId, prompt:[{type:'text', text:'Reply with exactly: SETTINGS-OK'}] });
  console.log(JSON.stringify({settingsArg: settings ?? null, model: m, thought: t, stop: p.stopReason}));
} catch (e) { console.log(JSON.stringify({settingsArg: settings ?? null, error: String(e.message).slice(0,300)})); }
child.kill('SIGTERM');
