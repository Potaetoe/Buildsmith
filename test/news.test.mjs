import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import fs from 'node:fs';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {exploreNews} from '../lib/news.mjs';
import {workspace} from '../lib/workspace.mjs';

const game='Path of Exile 2';
const fixture={
  game,name:'HIDDEN-BUILD',notes:'HIDDEN-NOTES',goal:'Transition to Eviscerate',patch:'0.2',
  skills:'HIDDEN-EDIT',messages:[{content:'HIDDEN-CHAT'}],news:{date:'prior report'},
  character:{
    game,realm:'poe2',key:'HIDDEN-ID',name:'HIDDEN-NAME',source:'HIDDEN-FILE',
    league:'HIDDEN-LEAGUE',account:'HIDDEN-ACCOUNT',fromGame:true,
    fields:{patch:'1.0',level:'35',className:'Master at Arms',skills:'Perforate',
      gear:'Two Hand Sword\nJewel at node 8312 - Ruby',passives:'Nodes 8312\n8312 - Bleeding | Damage'},
  },
  treePlan:{version:'1_0',ids:[8312,8313],base:[8312],notes:{8313:'HIDDEN-PLAN-NOTE'}}
};
const graph={
  version:'1.0',start:[1],allocated:[8312],edges:[[1,8312],[8312,8313]],
  nodes:[{id:1},{id:8312,name:'Bleeding',stats:['Damage']},{id:8313,name:'Attribute',stats:['+5 Dexterity'],eligible:true}]
};
const published=new Date().toISOString().slice(0,10);
const sample={
  game,patch:'1.0',answer:'Synthetic comparison.',checks:['Check the weapon set.'],
  ideas:[
    {kind:'upgrade',title:'Support swap',change:'Change one support.',test:'Compare two runs.',tradeoff:'Check mana.',sourceIds:[0,1]},
    {kind:'replay',title:'Try a second weapon',change:'Wait for the update.',test:'Repeat one boss.',tradeoff:'Needs Strength.',sourceIds:[2]}
  ],
  sources:[
    {game,patch:'1.0',title:'Synthetic PoE2 patch notes',author:'Grinding Gear Games',status:'live',
      link:'https://www.pathofexile.com/forum/view-thread/1234567',published},
    {game,patch:'1.0',title:'Synthetic player test',author:'Test player',status:'theory',
      link:'https://poe2db.tw/us/Perforate',published},
    {game,patch:'1.1',title:'Synthetic PoE2 expansion',author:'Grinding Gear Games',status:'upcoming',
      link:'https://pathofexile2.com/news/synthetic-announcement',published}
  ]
};

// Exercise the same runner and event reader as production without starting a process or accessing a network.
function fakeCLI(t){
  const stat=fs.statSync;
  const mock={result:structuredClone(sample),calls:[],search:true};
  t.mock.method(fs,'statSync',(file,opts)=>/codex(\.exe)?$/i.test(String(file))?{isFile:()=>true}:stat(file,opts));
  t.mock.method(childProcess,'spawn',(_exe,args,opts)=>{
    const cli=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough()});
    let input='';
    cli.stdin.setEncoding('utf8').on('data',chunk=>input+=chunk).on('end',()=>{
      const schema=JSON.parse(fs.readFileSync(join(opts.cwd,'reply.json'),'utf8'));
      mock.calls.push({args,input,schema});
      const results=(mock.links||mock.result.sources.map(s=>s.link)).map(url=>({url}));
      if(mock.search)cli.stdout.write(JSON.stringify({type:'item.completed',item:{id:'s1',type:'web_search',results}})+'\n');
      cli.stdout.write(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:JSON.stringify(mock.result)}})+'\n');
      cli.stdout.end(JSON.stringify({type:mock.failed?'turn.failed':'turn.completed'}));
      cli.emit('close',0);
    });
    return cli;
  });
  return mock;
}

test('news uses imported facts, mapped plan changes and dated evidence for separate upgrade and replay experiments',async t=>{
  const cli=fakeCLI(t),before=structuredClone(fixture);
  const report=await exploreNews(fixture,undefined,graph);
  assert.deepEqual(fixture,before);
  assert.equal(report.searches,1);
  assert.equal(report.date.slice(0,10),published);
  assert.deepEqual(report.ideas,sample.ideas);
  assert.deepEqual(report.sources.map(s=>s.status),['live','theory','upcoming']);
  assert.ok(report.sources.every(s=>s.evidence==='observed'&&s.published===published));
  const [{args,input,schema}]=cli.calls;
  assert.ok(args.includes('--search')&&args.includes('--json'));
  assert.ok(schema.required.includes('ideas')&&schema.required.includes('sources'));
  assert.doesNotMatch(input,/HIDDEN-|8312|8313/);
  const {build}=JSON.parse(input.split('\n\n').at(-1));
  assert.equal(build.level,'35');
  assert.equal(build.goal,fixture.goal);
  assert.equal(build.skills,'Perforate');
  assert.equal(build.passives,'Bleeding | Damage');
  assert.deepEqual(build.plannedChanges.additions,{count:1,names:['Attribute | +5 Dexterity']});
});

test('a supported no-change finding is valid, missing URL lists are disclosed and the local build is a fallback',async t=>{
  const cli=fakeCLI(t);
  cli.links=[];
  cli.result.ideas=[];
  cli.result.sources[0].published=cli.result.sources[2].published='2023-11-02';
  const report=await exploreNews({game,patch:'1.0',skills:'Parry',notes:'HIDDEN-NOTES',name:'HIDDEN-BUILD'});
  assert.deepEqual(report.ideas,[]);
  assert.ok(report.sources.every(s=>s.evidence==='cited'));
  assert.match(report.checks.join(' '),/without a URL list/);
  assert.match(report.checks.join(' '),/over 30 days/);
  assert.match(cli.calls[0].input,/Parry/);
  assert.doesNotMatch(cli.calls[0].input,/HIDDEN-/);
});

test('rejects unrelated games and cancellations before starting any CLI process',async t=>{
  const cli=fakeCLI(t);
  await assert.rejects(exploreNews({...fixture,game:'Path of Exile'}),/Path of Exile 2/);
  await assert.rejects(exploreNews({...fixture,character:{...fixture.character,realm:'pc'}}),/Path of Exile 2/);
  await assert.rejects(exploreNews(fixture,AbortSignal.abort()),{name:'AbortError'});
  assert.equal(cli.calls.length,0);
});

test('the workspace keeps news separate from player research and only saves an idea on request',async t=>{
  const dir=fs.mkdtempSync(join(tmpdir(),'buildsmith-news-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const cli=fakeCLI(t),db=workspace(dir);
  const original=structuredClone(db.read().builds[0]);
  const act=(op,extra={})=>db.act({op,id:original.id,version:db.read().version,...extra});
  await assert.rejects(act('news'),/Confirm/);
  assert.equal(cli.calls.length,0);
  await act('news',{confirmCloud:true});
  const saved=workspace(dir).read(),b=saved.builds[0];
  assert.deepEqual(b.news.ideas,sample.ideas);
  assert.deepEqual(b.research,original.research);
  assert.deepEqual(b.messages,original.messages);
  assert.equal(b.notes,original.notes);
  cli.failed=true;
  await assert.rejects(act('news',{confirmCloud:true}),/search failed/);
  await assert.rejects(act('saveIdea',{date:'older report',index:0}),/latest report/);
  assert.deepEqual(workspace(dir).read(),saved);
  const idea={date:b.news.date,index:0};
  await act('saveIdea',idea);
  const after=workspace(dir).read().builds[0];
  assert.ok(after.notes.includes(sample.ideas[0].test));
  assert.ok(after.notes.includes(sample.sources[0].link)&&after.notes.includes(sample.sources[0].published));
  assert.equal(after.history[0].snapshot.notes,original.notes);
  assert.equal(after.passives,original.passives);
  await assert.rejects(act('saveIdea',idea),/already/);
  assert.equal(cli.calls.length,2);
});

test('news fails closed on missing evidence, changed game, invalid dates, false attribution and broken references',async t=>{
  const cli=fakeCLI(t),before=structuredClone(fixture);
  for(const [change,expected] of [
    [m=>m.search=false,/web-search activity/],
    [m=>m.failed=true,/search failed/],
    [m=>m.result.patch='1.1',/different game or build patch/],
    [m=>m.result.sources[0].game='Path of Exile',/wrong game/],
    [m=>m.result.sources[0].published='2025-02-30',/publication date/],
    [m=>m.result.sources[0].published='2999-01-01',/publication date/],
    [m=>m.result.sources[0].link='https://pathofexile.com.evil.net/news/test',/Grinding Gear Games/],
    [m=>m.result.sources[0].author='Player',/Grinding Gear Games/],
    [m=>m.result.sources.forEach(s=>s.status='theory'),/Grinding Gear Games/],
    [m=>m.links=[sample.sources[0].link],/absent from the search record/],
    [m=>m.result.ideas[1].sourceIds=[0,3],/specific official source/],
    [m=>m.result.ideas[1].sourceIds=[1],/specific official source/],
    [m=>m.result.ideas[1].test='Open https://evil.net/news',/invalid text/]
  ]){
    Object.assign(cli,{result:structuredClone(sample),search:true,links:null,failed:false});
    change(cli);
    await assert.rejects(exploreNews(fixture),expected);
  }
  assert.deepEqual(fixture,before);
});
