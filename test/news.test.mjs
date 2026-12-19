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
const details={
  relevance:'Compare with Perforate.',mechanism:'Swap a support.',gain:'Potential damage.',
  requirements:'One socket.',timing:'Now.',measure:'Time each run.',
  origin:'experiment',confidence:'low',passiveIds:[]
};
const sample={
  league:'Synthetic league',leagueStart:'2023-11-01',currentPatch:'1.0',coverage:'Page two missing.',
  game,patch:'1.0',answer:'Synthetic comparison.',checks:['Check the weapon set.'],
  ideas:[
    {...details,kind:'upgrade',title:'Support swap',change:'Change one support.',test:'Compare two runs.',tradeoff:'Check mana.',sourceIds:[0,1]},
    {...details,kind:'replay',title:'Try a second weapon',change:'Wait for the update.',test:'Repeat one boss.',tradeoff:'Needs Strength.',sourceIds:[2]}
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
  const updates=[];
  const report=await exploreNews(fixture,undefined,graph,value=>updates.push(value));
  assert.deepEqual(updates,[{count:1,channels:['GGG and patches','PoE2DB']}]);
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
  assert.equal(report.coverage,sample.coverage);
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

test('rejects missing evidence, changed game or patch and failed searches',async t=>{
  const cli=fakeCLI(t),before=structuredClone(fixture);
  for(const [change,expected] of [
    [m=>m.search=false,/web-search activity/],
    [m=>m.failed=true,/search failed/],
    [m=>m.result.patch='1.1',/different game or build patch/],
    [m=>m.result.game='Path of Exile',/different game or build patch/],
    [m=>m.links=['https://www.reddit.com/r/pathofexile2'],/No usable/],
    [m=>m.result.sources=[],/No usable/]
  ]){
    Object.assign(cli,{result:structuredClone(sample),search:true,links:null,failed:false});
    change(cli);
    await assert.rejects(exploreNews(fixture),expected);
  }
  assert.deepEqual(fixture,before);
});

test('full release community posts still require GGG attribution',async t=>{
  const cli=fakeCLI(t);
  cli.result.sources[0].link='https://pathofexile2.com/community/post/123';
  cli.result.sources[2].link='https://pathofexile2.com/community/post/456';
  cli.result.sources[2].author='Player';
  assert.deepEqual((await exploreNews(fixture)).sources.map(s=>s.status),['live','theory','theory']);
});

test('misclassified player pages become theory without losing independent discoveries',async t=>{
  const cli=fakeCLI(t);
  cli.result.sources[0].link='https://pathofexile.com.evil.net/news/test';
  cli.result.sources[2].author='Player';
  cli.result.sources[1].status='demonstration';
  Object.assign(cli.result.ideas[0],{origin:'player',confidence:'high',sourceIds:[1]});
  const report=await exploreNews(fixture);
  assert.deepEqual(report.sources.map(s=>s.status),['theory','demonstration','theory']);
  assert.equal(report.ideas[0].origin,'player');
  assert.equal(report.ideas[0].confidence,'high');
  assert.equal(report.currentPatch,'unknown');
  assert.match(report.checks.join(' '),/unconfirmed.*incomplete/);
});

test('bad metadata, missing URL matches and duplicates preserve original citation indexes',async t=>{
  const cli=fakeCLI(t);
  for(const change of [
    s=>s.game='Path of Exile',s=>s.published='2025-02-30',s=>s.published='2999-01-01',
    s=>s.link='https://localhost/news',()=>cli.links=sample.sources.slice(1).map(s=>s.link)
  ]){
    cli.result=structuredClone(sample);
    change(cli.result.sources[0]);
    cli.result.sources.push({...sample.sources[1]});
    cli.result.ideas[0].sourceIds.push(3);
    const report=await exploreNews(fixture);
    assert.deepEqual(report.ideas.map(i=>i.sourceIds),[[0],[1]]);
    assert.equal(report.sources.length,2);
    assert.equal(report.sources[0].title,sample.sources[1].title);
    assert.match(report.checks.join(' '),/incomplete/);
  }
});

test('invalid ideas are isolated and league research has no small source limit',async t=>{
  const cli=fakeCLI(t);
  for(let i=0;i<50;i++)cli.result.sources.push({...sample.sources[0],link:sample.sources[0].link+i});
  cli.result.ideas[0].test='Open https://evil.net/news';
  cli.result.ideas.push({...sample.ideas[0],sourceIds:[-1]});
  const report=await exploreNews(fixture);
  assert.equal(report.sources.length,53);
  assert.deepEqual(report.ideas,[sample.ideas[1]]);
  assert.match(report.checks.join(' '),/omitted/);
});

test('incremental refresh keeps prior official pages separate from new citations and resets by league',async t=>{
  const cli=fakeCLI(t);
  const news=await exploreNews(fixture);
  news.profile='HIDDEN-PROFILE';
  cli.result.sources=[{...sample.sources[1],status:'discovery'}];
  cli.result.ideas[0].sourceIds=[0];
  const report=await exploreNews({...fixture,news});
  assert.doesNotMatch(cli.calls[1].input,/HIDDEN-/);
  const {previous}=JSON.parse(cli.calls[1].input.split('\n\n').at(-1));
  assert.equal(previous.pages.length,2);
  assert.equal(report.sources.filter(s=>s.cached).length,2);
  assert.equal(report.ideas.length,1);
  assert.deepEqual(report.ideas[0].sourceIds,[0]);
  cli.result.league='Other';
  assert.equal((await exploreNews({...fixture,news})).sources.length,1);
});

test('optional passive indexes resolve locally and invalid selections leave the idea usable',async t=>{
  const cli=fakeCLI(t);
  cli.result.ideas[0].passiveIds=[0];
  cli.result.ideas[1].passiveIds=[8313];
  const report=await exploreNews({...fixture,treePlan:null},undefined,graph);
  assert.doesNotMatch(cli.calls[0].input,/8312|8313/);
  assert.deepEqual(report.ideas[0].passiveIds,[8313]);
  assert.deepEqual(report.ideas[0].treePicks,[{id:8313,name:'Attribute'}]);
  assert.deepEqual(report.ideas[1].passiveIds,[]);
  assert.match(report.checks.join(' '),/passives/);
});

test('the forum audit reconciles language variants without upgrading mirrors, cached pages or comments',async t=>{
  const cli=fakeCLI(t);
  const {snapshot}=await import('../lib/patch-index.mjs');
  cli.result.league=snapshot.league;
  cli.result.sources=snapshot.posts.map(({link,label})=>({...sample.sources[0],link,title:label,summary:'Synthetic.'}));
  cli.links=cli.result.sources.map(s=>s.link.replace('/community','/en/community'));
  const report=await exploreNews(fixture);
  assert.equal(report.audit.observed,20);
  assert.match(report.audit.notice,/may be missing/);
  assert.equal(report.audit.posts.at(-1).label,'1.0.0c Hotfix 5');
  assert.match(report.audit.corrections[0].topic,/Igniferis/);
  cli.result.sources[0].link+='/comment/1';
  cli.result.sources[1].author='Player';
  cli.result.sources[2].status='upcoming';
  cli.result.sources[3].summary='';
  cli.links=null;
  const next=await exploreNews({...fixture,news:report});
  assert.equal(next.audit.observed,16);
  assert.deepEqual(next.audit.posts.slice(0,4).map(x=>x.state),['Cached','Unconfirmed','Unconfirmed','Unconfirmed']);
  cli.links=[];
  assert.equal((await exploreNews(fixture)).audit.observed,0);
  cli.result.league='Another league';
  assert.deepEqual((await exploreNews(fixture)).audit.posts,[]);
});

test('corrections require two distinct dated live sources in order after source filtering',async t=>{
  const cli=fakeCLI(t);
  const {snapshot}=await import('../lib/patch-index.mjs');
  cli.result.league=snapshot.league;
  cli.result.sources=[null,...snapshot.posts.slice(1,4).map(({link})=>({...sample.sources[0],link,summary:'Synthetic.'}))];
  cli.links=cli.result.sources.slice(1).map(s=>s.link);
  cli.result.sources[3].author='Player';
  cli.result.corrections=[[1,2],[2,1],[1,1],[1,0],[1,3],[1,77],[1,2]].map(([earlier,later])=>({earlier,later,topic:'Revised'}));
  const r=await exploreNews(fixture);
  assert.deepEqual(r.audit.corrections.filter(x=>!x.checked),[{from:snapshot.posts[1].link,to:snapshot.posts[2].link,topic:'Revised'}]);
});
