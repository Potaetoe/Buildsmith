import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import childProcess from 'node:child_process';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {workspace} from '../lib/workspace.mjs';
import {readEvents,publicLink,validateResearch,researchJob,linkKey} from '../lib/research.mjs';
import {start} from '../server.mjs';

const captured=JSON.parse(fs.readFileSync(new URL('../lib/starter.json',import.meta.url),'utf8'));
const sample=captured.result;
const events=(r=sample)=>[
  {type:'item.completed',item:{type:'web_search',id:'q',action:{type:'search',query:'player builds'},results:captured.urls.map(url=>({url}))}},
  {type:'item.completed',item:{type:'agent_message',text:JSON.stringify(r)}},
  {type:'turn.completed'}
].map(item=>JSON.stringify(item)).join('\n');
function temp(t){
  const dir=fs.mkdtempSync(join(tmpdir(),'buildsmith-web-'));
  t.after(()=>fs.rmSync(dir,{force:true,recursive:true}));
  return dir;
}
function cli(t,output=events(),code=0){
  const calls=[];
  const stat=fs.statSync;
  t.mock.method(fs,'statSync',(path,opt)=>/codex(\.exe)?$/i.test(String(path))?{isFile:()=>true}:stat(path,opt));
  t.mock.method(childProcess,'spawn',(exe,args,opts)=>{
    const c=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough()});
    let data='';
    c.stdin.setEncoding('utf8').on('data',part=>data+=part).on('end',()=>{
      calls.push({args,opts,data,format:JSON.parse(fs.readFileSync(join(opts.cwd,'reply.json')))});
      c.stdout.end(output);
      if(code)c.stderr.end('Access is denied secret-error-log');
      c.emit('close',code);
    });
    return c;
  });
  return calls;
}
test('the captured research fits this specific Duelist and leaves all player fields intact',async t=>{
  const dir=temp(t),db=workspace(dir);
  const b=db.read().builds[0],report=b.research;
  assert.equal(report.origin,'starter');
  assert.equal(b.messages.length,0);
  assert.equal(b.sources.length,7);
  assert.equal(b.skills.includes('Skewer'),false);
  assert.equal(new Set(b.sources.filter(s=>s.research.stage!=='reference').map(s=>s.research.author)).size,3);
  assert.deepEqual(report.profile,captured.build);
  await db.act({op:'proposeStarter',id:b.id,version:1});
  const reply=db.read().builds[0].messages.at(-1);
  assert.match(reply.changes.rotation,/Skewer/);
  assert.equal(reply.status,'pending');
  await db.act({op:'apply',id:b.id,version:2,fields:['skills'],messageId:reply.id});
  assert.equal(workspace(dir).read().builds[0].rotation,b.rotation);
  await assert.rejects(db.act({op:'proposeStarter',id:b.id,version:3}),/changed/);
  assert.equal(db.read().version,3);
});
test('search starts with no pasted URLs, uses live web, deduplicates, and offers a review',async t=>{
  const dir=temp(t),db=workspace(dir,{seed:false});
  const b=db.read().builds[0],calls=cli(t);
  const request={op:'research',id:b.id,confirmCloud:true};
  await db.act({...request,version:1});
  const a=db.read().builds[0];
  assert.equal(a.research.origin,'live');
  assert.equal(a.research.searches,1);assert.equal(a.sources.length,7);
  assert.equal(a.messages.at(-1).status,'pending');
  assert.equal(a.skills,b.skills);
  assert.equal(calls.length,1);
  const call=calls[0];
  assert.equal(call.opts.shell,false);
  assert.ok(call.args.includes('--search')&&call.args.includes('--json')&&call.args.includes('read-only'));
  assert.ok(!call.args.some(s=>s.includes('web_search="disabled"')));
  assert.ok(call.format.required.includes('sources'));
  assert.ok(call.data.includes('Master at Arms'));
  assert.equal(call.data.includes('https://'),false);
  assert.equal(fs.existsSync(call.opts.cwd),false);
  const request2={...request,version:2,request:'Check my plan.'};
  await db.act(request2);
  const updated=workspace(dir).read().builds[0];
  assert.deepEqual(updated.research.sourceIds,a.research.sourceIds);
  assert.equal(updated.messages[1].status,'outdated');
  assert.equal(updated.sources.length,7);
});
test('interrupted, blocked and ungrounded responses cannot overwrite an existing report',async t=>{
  const db=workspace(temp(t)),before=db.read(),b=before.builds[0];
  const request={op:'research',id:b.id,confirmCloud:true,version:before.version};
  await assert.rejects(db.act({...request,confirmCloud:false}),/Confirm/);
  await assert.rejects(db.act({...request,op:'sessionResearch',sessionCapture:captured}),/workspace result/);
  await assert.rejects(db.act({...request},AbortSignal.abort()),{name:'AbortError'});
  const calls=cli(t,'',1);
  await assert.rejects(db.act(request),e=>/Windows denied/.test(e.message)&&!e.message.includes('secret-error-log'));
  assert.equal(calls.length,1);
  assert.deepEqual(db.read(),before);
  assert.throws(()=>readEvents(events().split('\n').slice(1).join('\n')),/web-search/);
  assert.throws(()=>readEvents(events().split('\n').slice(0,-1).join('\n')),/finish/);
  assert.throws(()=>readEvents('{"type":"turn.failed"}'),/failed/);
});
test('unobserved URLs, unsafe links, unexpected fields and wrong-game results are handled',()=>{
  for(const bad of ['javascript:alert(1)','file:///notes','https://127.0.0.1/a','https://[::1]/a','https://local/test',
    'https://x:pass@poe2db.tw/us/Parry','https://poe2db.tw/us/Parry?token=opaque','https://poe2db.tw/']){
    assert.throws(()=>publicLink(bad));
  }
  const data=readEvents(events());
  const validate=r=>validateResearch(captured.build,r,data);
  assert.throws(()=>validate({...sample,game:'Path of Exile'}),/different/);
  assert.throws(()=>validate({...sample,patch:'other'}),/different/);
  assert.throws(()=>validate({...sample,changes:{level:'99'}}),/protected/);
  assert.throws(()=>validate({...sample,sources:[]}),/usable/);
  const s=sample.sources[0];
  const accepted=validate({...sample,sources:[s,s,{...s,link:'https://poe2db.tw/us/Other'}]});
  assert.equal(accepted.sources.length,1);
  assert.ok(accepted.checks.some(check=>check.includes('Omitted')));
  assert.equal(linkKey(s.link),linkKey(s.link+'&utm_source=tag'));
  const minimal=readEvents(events().replace(JSON.stringify(captured.urls.map(url=>({url}))),'[]'));
  const cited=validateResearch(captured.build,sample,minimal);
  assert.equal(cited.sources[0].evidence,'cited');
  assert.ok(cited.checks.some(c=>c.includes('URL list')));
});
test('research payload leaves unrelated data and raw PoB or talent codes out of the model request',()=>{
  const {prompt}=researchJob({build:{...captured.build,private:'not-shared'},sources:[{kind:'pob',fields:{skills:'Parry'},text:'not-shared'}]});
  assert.equal(prompt.includes('not-shared'),false);
  assert.equal(JSON.parse(prompt).build.level,'22');
});
test('filter HTTP routes use the stored build, ignore posted content, never overwrite, and reject stale versions',async t=>{
  const dir=temp(t),folder=join(dir,'fixture-game');
  fs.mkdirSync(folder);
  const {server,origin}=await start({directory:dir,gameFolder:folder,port:0});
  try{
    const token=(await (await fetch(origin)).text()).match(/name="buildsmith" content="([^"]+)"/)[1];
    const headers={'x-buildsmith':token,origin,'content-type':'application/json'};
    const state=await (await fetch(origin+'/api/state',{headers})).json();
    const input={id:state.builds[0].id,version:state.version,filename:'unexpected',content:'Hide',path:'elsewhere'};
    const post=async(which,more={})=>fetch(origin+'/api/'+which,{method:'POST',headers,body:JSON.stringify({...input,...more})});
    const preview=await (await post('filter')).json();
    assert.equal(preview.stage,'campaign');assert.equal(preview.focus,'swords');
    assert.match(preview.content,/Sanctuary Sword/);
    assert.deepEqual(fs.readdirSync(folder),[]);
    assert.equal((await post('filter',{version:999})).status,409);
    assert.equal((await post('install-filter',{focus:'../other'})).status,400);
    assert.equal((await (await post('install-filter')).json()).saved,true);
    const saved=join(folder,preview.filename);
    assert.equal(fs.readFileSync(saved,'utf8'),preview.content);
    assert.equal((await (await post('install-filter')).json()).saved,false);
    fs.writeFileSync(saved,'custom user changes');
    assert.equal((await post('install-filter')).status,400);
    assert.equal(fs.readFileSync(saved,'utf8'),'custom user changes');
    assert.deepEqual(fs.readdirSync(folder),[preview.filename]);
  }finally{await new Promise(done=>server.close(done))}
});

