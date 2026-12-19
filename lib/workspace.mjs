import {randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, copyFileSync} from 'node:fs';
import {join} from 'node:path';
import {characterTree} from './pobtree.mjs';
import {parseReference} from './importer.mjs';
import {runCommand} from './commands.mjs';
import {askAgent} from './agent.mjs';
import {discover, defaultRequest, linkKey, validateResearch} from './research.mjs';
import {exploreNews} from './news.mjs';
import {candidateNodes,mergeTreePicks,planData,planReview,validateIds} from './upgrades.mjs';

const editable = ['className','level','goal','skills','rotation','gear','passives','notes'];
const keys = ['name','game','patch', ...editable];
const now = () => new Date().toISOString();
const pick = (o,ks) => Object.fromEntries(ks.map(k=>[k, o[k]]));
function check(cond,message) { if (!cond) throw new Error(message); }
function str(v='',len=12000,required=false) {
  check(typeof v==='string' && v.length<=len, 'Use text up to '+len.toLocaleString('en-US')+' characters.');
  const val=v.trim();
  check(!required || val.length,'Enter a value for each required field.');
  return val;
}
function field(k,v) {
  const value = str(v,({name:100,game:100,patch:80,level:4})[k] || 12000,['name','game'].includes(k));
  if(k==='level') check(!value || (/^[1-9]\d{0,3}$/.test(value)), 'Use a positive whole number for level, or leave it empty.');
  return value;
}
export function profile(data) {
  return Object.fromEntries(keys.map(k=>[k, field(k,data[k])]));
}
function fresh(data) {
  return {...profile(data), id:randomUUID(), created:now(),updated:now(), sources:[], history:[], messages:[], archived:false};
}
function initial(seed) {
  const build=fresh({
    name:'Bleed Duelist',game:'Path of Exile 2',patch:'1.0',level:'22',className:'Man at Arms',
    goal:'Finish the campaign and transition to Eviscerate with Giant’s Blood, dual wielding two-handed weapons.',
    skills:'Parry\nBloodied Blade\nPerforate',rotation:'Parry → Bloodied Blade → Perforate',
    gear:'Weapon set 1 — Two-handed weapon\nWeapon set 2 — Dual wield',
    notes:'Act 2 · Leveling with bleed.'
  });
  if(seed) {
    const capture=JSON.parse(readFileSync(new URL('./starter.json',import.meta.url),'utf8'));
    loadCapture(build,capture,'starter');
  }
  return {version:1,builds:[build]};
}
export function preview(game,data) {
  const text=str(data.text,600000,true);
  const parsed=parseReference({game,text});
  const fields={};
  for(const k of editable) if(parsed.fields?.[k]) fields[k]=field(k,parsed.fields[k]);
  return {...parsed, fields};
}
function addSource(b,d) {
  check(b.sources.length<80,'This build already has 80 sources. Remove an unused source first.');
  const p=preview(b.game,d);
  const link=str(d.link || (p.kind==='link'?d.text:''),2048);
  if(link) {
    let u; try {u = new URL(link)} catch {}
    check(u && ['https:','http:'].includes(u.protocol) && !u.username && !u.password,'Use an http or https source link without credentials.');
  }
  const s={...p,id:randomUUID(),created:now(),title:str(d.title,120,true),link,text:str(d.text,600000,true)};
  b.sources.unshift(s);
  return s;
}
function revise(b,changes,reason,sourceNames=[]) {
  const snap=profile(b), next=profile({...snap,...changes});
  check(snap.game===next.game,'Create a separate build for a different game.');
  const changed=keys.filter(k=>next[k]!==snap[k]);
  check(changed.length,'There are no changes to save.');
  b.history.unshift({id:randomUUID(),date:now(),reason,sourceNames,changed,snapshot:snap});
  b.history.length=Math.min(b.history.length,60);
  Object.assign(b,next);
  for(const m of b.messages) if(m.status==='pending') m.status='outdated';
}
function selectSources(b,ids=[]) {
  check(Array.isArray(ids) && ids.length<=5,'Select up to five sources.');
  return [...new Set(ids)].map(id=>{
    const s=b.sources.find(i=>i.id===id);
    check(s,'That source is no longer available.');
    return s;
  });
}
function propose(b,request,starter=false){
  const r=b.research;
  check(r && keys.every(k=>b[k]===r.profile[k]),'Your build has changed. Run a new search first.');
  const refs=selectReportSources(b,r.sourceIds);
  const sourceNames=refs.map(s=>s.title);
  const meta={provider:'codex',sourceNames,date:now(),starter};
  b.messages.push({...meta,id:randomUUID(),role:'user',content:request},
    {...meta,id:randomUUID(),role:'assistant',content:r.answer,changes:r.changes,checks:r.checks,
      status:Object.keys(r.changes).length?'pending':'answer',research:true});
  b.messages=b.messages.slice(-60);
}
function selectReportSources(b,ids){
  const refs=ids.map(id=>b.sources.find(s=>s.id===id));
  check(refs.every(Boolean),'A source has been removed. Run a new search first.');
  return refs;
}
function storeReport(b,result,origin,date){
  const sourceIds=[];
  for(const hit of [...result.sources].reverse()){
    const key=linkKey(hit.link);
    const old=b.sources.find(s=>s.research && linkKey(s.link)===key);
    const source={
      id:old?.id||randomUUID(),created:old?.created||date,
      title:(hit.author+' · '+hit.title).slice(0,120),kind:'note',link:hit.link,
      summary:hit.tip,text:hit.tip+'\n'+hit.tradeoff,fields:{},
      warnings:hit.evidence==='cited'?['Codex supplied this link. Verify it before relying on the advice.']:[],
      research:{...pick(hit,['author','stage','patch','tip','tradeoff','evidence']),date}
    };
    if(old)b.sources.splice(b.sources.indexOf(old),1);
    b.sources.unshift(source);
    sourceIds.unshift(source.id);
  }
  check(b.sources.length<=80,'There are too many saved sources. Remove old references and try again.');
  for(const m of b.messages)if(m.research&&m.status==='pending')m.status='outdated';
  // Regular web chat can replace the displayed report without retiring the
  // most recent passive update or its undo. Avoid duplicating profile text.
  if(b.research?.snapshot){
    b.lastPlanReview={...pick(b.research,['origin','date','snapshot','searches','treePicks','invalidPicks','planUpdate']),
      profile:{goal:b.research.profile?.goal??b.goal}};
  }
  b.research={origin,date,profile:profile(b),sourceIds,...pick(result,['answer','checks','changes','searches'])};
}
export function loadCapture(b,capture,origin='session'){
  check(keys.every(k=>b[k]===capture.build[k]),'This research belongs to a different build revision.');
  const urls=new Set(capture.urls.map(linkKey));
  check(urls.size && Number.isInteger(capture.searches) && capture.searches>0,'No recorded search activity.');
  const report=validateResearch(b,capture.result,{urls,searches:capture.searches});
  storeReport(b,report,origin,new Date(capture.date).toISOString());
}
function recordTree(b,saved,label){
  const list=b.treeHistory??=[];
  list.unshift({version:saved.version,ids:[...saved.ids],label,date:now()});
  list.length=Math.min(list.length,25);
  return list[0];
}
function retireUndo(b){
  if(b.ideaReview){
    delete b.ideaReview;
    if(b.news?.planUpdate?.canUndo)b.news.planUpdate={...b.news.planUpdate,canUndo:false,superseded:true};
  }
  const review=planReview(b);
  if(review?.planUpdate?.canUndo)review.planUpdate.canUndo=false;
  if(b.treeHistory?.[0])delete b.treeHistory[0].previous;
}
function updateTree(b,{graph,keepDraft},previousUndo=false,report=planReview(b)){
  check(b.character&&report?.origin==='live'&&report.searches>0&&Array.isArray(report.treePicks),
    'Choose a live character review with passive suggestions.');
  check(!report.planUpdate?.canUndo,'These passive suggestions are already saved.');
  const {plan,...update}=mergeTreePicks({...b,research:report},graph);
  // Resolve display names locally, including for reports saved before this
  // feature. Only the numeric ID and the reason come from the CLI.
  if(graph&&report.snapshot===b.character.date){
    for(const pick of report.treePicks){
      const name=graph.nodes.find(n=>n.id===pick?.id)?.name;
      if(name)pick.name=name;
    }
  }
  if(previousUndo&&update.status==='unchanged'){
    update.canUndo=true;
    update.message+=' You can still undo the previous Codex update.';
  }
  if(plan){
    if(keepDraft)return report.planUpdate={status:'blocked',added:[],skipped:[],canUndo:false,
      message:'Your unsaved tree edits are safe. Save or discard them before applying the Codex suggestions.'};
    retireUndo(b);
    const before={version:plan.version,ids:plan.ids.filter(id=>!update.added.includes(id))};
    const entry=recordTree(b,before,'Before Codex review');
    // Keep the exact old basis, notes and timestamp for one-step undo, even
    // when the saved plan had been rebased onto a newer character import.
    entry.previous=b.treePlan??null;
    b.treePlan={...plan,date:now()};
  }
  return report.planUpdate=update;
}
function undoTree(b,{graph,keepDraft}){
  const r=b.ideaReview??planReview(b),entry=b.treeHistory?.[0];
  check(!keepDraft,'Save or discard your pending tree edits before undoing a review.');
  check(graph&&b.character&&r?.snapshot===b.character.date&&r?.planUpdate?.canUndo&&entry&&Object.hasOwn(entry,'previous'),
    'This plan has changed. Compare earlier allocations in the passive tree.');
  const previous=entry.previous;
  if(previous){
    const target=planData({...b,treePlan:previous},graph);
    check(!target.warning,target.warning);
    validateIds(graph,target.plannedIds);
  }
  retireUndo(b);
  recordTree(b,b.treePlan,'Codex review');
  if(previous)b.treePlan=previous;
  else delete b.treePlan;
  r.planUpdate={status:'undone',message:'Restored the passive plan from before the Codex review.',
    added:[],skipped:[],canUndo:false};
  if(r.ideaDate&&b.news)b.news.planUpdate=r.planUpdate;
  return r.planUpdate;
}
const tracked=['className','level','gear','skills','passives'];
export const isCharacterReview=data=>data.characterReview===true;
export const hasPlanEdits=b=>Boolean(b.character&&tracked.some(k=>b[k]!== (b.character.fields[k]||'')));

function importCharacter(snapshot,b,data){
  check(snapshot && snapshot.game==='Path of Exile 2' && snapshot.realm==='poe2','Preview your PoE2 character first.');
  const incoming=Object.fromEntries(tracked.map(k=>[k,field(k,snapshot.fields[k]||'')]));
  if(snapshot.fields.patch)incoming.patch=field('patch',snapshot.fields.patch);
  if(data.mode==='new'){
    const goal=data.keepGoal===true && b?.game===snapshot.game?b.goal:'';
    b=fresh({name:snapshot.name.slice(0,100).toWellFormed(),game:snapshot.game,goal,...incoming});
  }else{
    check(data.mode==='refresh' && b && !b.archived && b.game===snapshot.game &&
      b.character?.key===snapshot.key && b.character.source===snapshot.source && snapshot.source==='pob',
      'Choose this character’s original save to refresh it.');
    if(Object.keys(incoming).some(k=>b[k]!==incoming[k]))revise(b,incoming,'Refreshed from Path of Building 2');
  }
  if(b.character){
    retireUndo(b);
    const previous=b.character.tree||characterTree(b.character);
    const current=snapshot.tree||characterTree(snapshot);
    if(previous.ids?.length&&(current.version!==previous.version||previous.ids.length!==current.ids.length||previous.ids.some(id=>!current.ids.includes(id)))){
      recordTree(b,previous,'Imported level '+b.character.fields.level);
    }
  }
  b.character=snapshot;
  return b;
}

// Dated player research is available even before the first live CLI request.
// Only match a compatible campaign setup. Never replace an existing report.
function campaignResearch(b){
  const level=Number(b.level);
  if(b.research||!b.character?.fromGame||!/^1\.0(?:\.|$)/.test(b.patch)||level<30||level>=41||
      !/master at arms|duelist1/i.test(b.className)||!/\bPerforate\b/i.test(b.skills)||!/Eviscerate/i.test(b.goal))return;
  const weapon=b.gear.split('\n').find(line=>/^Weapon - /.test(line)&&/Two Hand Sword/i.test(line));
  if(!weapon)return;
  const dmg=weapon.match(/Physical Damage (\d+)-(\d+)/), speed=weapon.match(/Attacks per Second ([\d.]+)/);
  const attr=weapon.match(/Requires Level \d+, (\d+) Str, (\d+) Dex/);
  const score=dmg&&speed&&Number(speed[1])>0?((Number(dmg[1])+Number(dmg[2]))*Number(speed[1])/2).toFixed(1):'';
  const hasPin=/\bPin(?:ning)?\b/i.test(b.skills)&&/Combat Frenzy/i.test(b.skills);
  const totals=b.character.pobTotals||'';
  const dex=Number(totals.match(/\bDex (\d+)/)?.[1]), str=Number(totals.match(/\bStr (\d+)/)?.[1]);
  const relevant=level===35&&dex===36&&str===62&&/Perforate \(Level 8\)/i.test(b.skills);
  const findings=[
    ...(relevant?['Raise Perforate from gem level 8 to 9 now. Your saved 62 Strength and 36 Dexterity clear the 32/32 requirement. Level 10 needs 37/37 at character level 36. Take +5 Dexterity next to reach 41 and prepare for Eviscerate.',
      'Open Passive tree to compare the two-point suggestion. Take Dexterity at 58109, then 12% increased physical damage at 23993. Both touch your current path. No refunds are needed.',
      ...(b.character.jewelCount===0&&b.character.tree?.ids.includes(11753)?['Check the empty jewel socket at 11753. Look for a Ruby jewel with a bleed or physical damage modifier. Check your two unused charm slots as well.']:[]),
      'Test Parry then Engage on one enemy. Watch for a Frenzy charge before spending it. Combat Frenzy needs at least 48 Dexterity, so postpone the Pin setup. The saved configuration shows negative unreserved Spirit and may include an endgame resistance penalty. Verify Spirit and lightning resistance in game.']:[]),
    'Keep Perforate for the next '+(41-level)+' level'+(level===40?'':'s')+'. Eviscerate needs level 41 and a Frenzy charge to start. The first thing to test is charge generation on a boss without extra enemies.',
    relevant?'Lowepe keeps Perforate through the campaign. Treat P4wnyhof’s Pin setup as a later option.':hasPin?'Your skills already list Pin and Combat Frenzy. Time how often you gain a charge on a single target.':'Lowepe keeps the bleed setup through the campaign. P4wnyhof uses Pin on Rending Dash with Combat Frenzy. If you can reserve the Spirit and meet the gem requirements, test this in a duplicate before replacing a support. Check that you actually gain charges.',
    score?'Your main sword shows '+dmg[1]+'–'+dmg[2]+' physical damage at '+speed[1]+' attacks per second. That works out to '+score+' physical weapon DPS before skill modifiers. Compare both hit damage and speed when trying a new sword. A faster weapon alone may give you a weaker bleed.':'Compare the physical hit range and attack speed of new two-handed swords against your current weapon.',
    'Definitiv uses off-hand Greentusk with Engage to prepare charges for Eviscerate. This is one option. A swap makes sense when charges are repeatable and you can sustain the cost.',
    'Treat Giant’s Blood as a separate decision. It triples weapon attribute requirements and halves the inherent life gained from Strength.'+(attr?' With the listed requirements of your main sword, the simple triple is '+(Number(attr[1])*3)+' Strength and '+(Number(attr[2])*3)+' Dexterity before other adjustments.':'')+' Check both weapons and your life total in PoB2.'
  ];
  const seed=JSON.parse(readFileSync(new URL('./starter.json',import.meta.url),'utf8'));
  const sources=seed.result.sources.filter(s=>['Definitiv','Lowepe','P4wnyhof'].includes(s.author)||/\/(Eviscerate|Greentusk|Giants_Blood)$/.test(s.link)).map(s=>({...s,evidence:'observed'}));
  Object.assign(sources.find(s=>s.author==='Lowepe'),{title:'Keep Perforate through the campaign',stage:'now',tip:'The Act 3 onward variant uses Pin to help generate Frenzy charges. Keep upgrading the physical weapon.',tradeoff:'Switching to Eviscerate during the campaign is optional.'});
  Object.assign(sources.find(s=>s.author==='P4wnyhof'),{title:'Try a charge engine on Rending Dash',stage:'now',tip:'Pair Pin on Rending Dash with Combat Frenzy and test single-target charge generation.',tradeoff:'You need a compatible support socket, sufficient Spirit and enough Pin buildup.'});
  sources.push({author:'PoE2DB',patch:'1.0',stage:'reference',title:'Check charge generation',link:'https://poe2db.tw/us/Combat_Frenzy',tip:'Combat Frenzy can grant a charge when you Pin an enemy.',tradeoff:'The skill limits how frequently you can gain a charge this way.',evidence:'observed'});
  if(relevant){
    for(const item of sources) if(item.author==='P4wnyhof')item.stage='later';
    for(const [slug,tip] of [['Perforate','Gem level 9 needs 32 Strength and Dexterity. Level 10 requires 37 of each.'],['Engage','Use Engage on a Parried enemy to gain a Frenzy charge.']])
      sources.push({author:'PoE2DB',patch:'1.0',stage:'reference',title:slug,link:'https://poe2db.tw/us/'+slug,tip,tradeoff:'Verify the skill requirements in game.',evidence:'observed'});
  }
  storeReport(b,{sources,answer:findings.join('\n\n'),changes:{},checks:[...b.character.warnings,'Verify your current life, resistances, Spirit and active weapon set in PoB2.']},'campaign','2026-12-19T15:54:00.000Z');
  b.research.reviewVersion=4;
}

// A character review always starts with the last imported loadout. A normal
// chat instead uses the editable plan. Never include file, account or character IDs.
export function reviewInput(b,data){
  if(!isCharacterReview(data)){
    const build=profile(b);
    if(b.character)build.name='PoE2 build';
    return {build,request:str(data.request,4000),history:b.messages,sources:selectSources(b,data.sourceIds)};
  }
  const c=b.character;
  check(c && b.game===c.game,'Import a PoE2 character before reviewing it.');
  const build=profile({name:'PoE2 character',game:b.game,patch:c.fields.patch||b.patch,goal:b.goal,...pick(c.fields,tracked)});
  const evidence=[];
  if(c.pobTotals)evidence.push(c.pobTotals+'. Configured totals can reflect missing campaign bonuses or endgame penalties. Verify in game.');
  if(c.jewelCount===0)evidence.push('GGG returned zero equipped passive tree jewels. Check allocated sockets.');
  if(evidence.length)build.gear=(evidence.join('\n')+'\n'+build.gear).slice(0,12000);
  const request=[
    'Review the imported Path of Exile 2 character. Use only this snapshot as evidence of the current setup.',
    c.fromGame?'This is GGG character data imported by Path of Building 2.':'This is a saved Path of Building 2 configuration. Planned items and assumptions may differ from the live character.',
    'Start with the largest bottleneck and name the affected equipment slot, modifier or skill link. Give three ranked, level-appropriate upgrades and one test for the next zone or boss. Separate the longer-term goal and its prerequisites.',
    'Check defenses, resistances, skill compatibility, weapon sets and resource sustain. Do not sum conditional bonded modifiers or count granted duplicates as extra active gems. A missing field is unknown. Do not invent tree names, totals, damage, unlocks or patch.',
    data.op==='research'?'Search for matching current player builds and tricks using only generic class, skill, league patch and item base terms. If patch is blank verify current release and label the assumption.':'Work only from the saved evidence.',
    'Use checks for uncertain information. Leave all text fields in changes blank. Keep the original loadout intact.',
    ...(data.op==='research'?['If nearbyPassives are supplied, put recommended additions in treePicks. Buildsmith will validate and add them to the separate saved plan.']:[]),
    ...c.warnings
  ].join(' ').slice(0,4000);
  return {build,request,history:[],sources:[]};
}
async function research(b,data,signal,context){
  check(data.confirmCloud===true,'Confirm research with Codex first.');
  const request=str(data.request,4000)||defaultRequest;
  const neighbors=isCharacterReview(data)&&context.graph?candidateNodes(context.graph):[];
  const result=await discover({...reviewInput(b,data),signal,neighbors});
  if(isCharacterReview(data)){
    result.changes={};
    await context.checkSave?.();
  }
  check(!signal?.aborted,'Research stopped.');
  storeReport(b,result,'live',now());
  propose(b,request);
  if(isCharacterReview(data)){
    const priorUndo=b.lastPlanReview?.planUpdate?.canUndo;
    delete b.lastPlanReview;
    b.research.treePicks=result.treePicks??[];
    b.research.snapshot=b.character.date;
    if(result.invalidPicks)b.research.invalidPicks=result.invalidPicks;
    return updateTree(b,context,priorUndo);
  }
}
function selectedIdea(b,data){
  const news=b.news;
  check(news&&news.date&&news.date===data.date&&Number.isInteger(data.index)&&data.index>=0&&data.index<news.ideas.length,
    'Choose an idea from the latest report.');
  return news.ideas[data.index];
}
function applyIdea(b,data,context){
  const idea=selectedIdea(b,data),news=b.news;
  check(b.character&&news.snapshot===b.character.date&&news.planDate===b.treePlan?.date&&
    news.treeVersion===context.graph?.version&&news.profile&&keys.every(k=>['notes','name'].includes(k)||news.profile[k]===b[k]),
    'Your setup or plan changed. Refresh Game news first.');
  check(idea.passiveIds?.length&&idea.sourceIds?.length,'Choose a supported idea with passive suggestions.');
  const review={origin:'live',searches:news.searches,snapshot:news.snapshot,profile:{goal:b.goal},ideaDate:news.date,
    treePicks:idea.passiveIds.map(id=>({id,reason:idea.change}))};
  const update=updateTree(b,context,false,review);
  update.index=data.index;
  update.names=update.added.map(id=>review.treePicks.find(p=>p.id===id).name);
  if(update.canUndo)b.ideaReview=review;
  return news.planUpdate=update;
}
function saveIdea(b,data){
  const news=b.news,idea=selectedIdea(b,data);
  const links=idea.sourceIds.map(i=>{
    const source=news.sources[i];
    check(source,'This idea is missing a source. Refresh the report first.');
    return [source.title,source.published,source.link].filter(Boolean).join(' · ');
  });
  const entry=[idea.title,idea.origin,idea.confidence,idea.change,idea.difference,idea.rule,idea.relevance,idea.mechanism,idea.gain,
    idea.requirements,idea.timing,idea.test,idea.measure,idea.tradeoff,...links].filter(Boolean).join('\n');
  check(!b.notes.includes(entry),'This idea is already in your notes.');
  revise(b,{notes:[b.notes,entry].filter(Boolean).join('\n\n')},'Saved research idea',idea.sourceIds.map(i=>news.sources[i].title));
}
async function ask(b,data,signal) {
  const request=str(data.request,4000,true);
  const sources=selectSources(b,data.sourceIds);
  const provider=data.provider || 'codex';
  const review=provider!=='commands' && data.review===true;
  check(['commands','codex'].includes(provider),'Use Codex for build advice.');
  if(provider==='codex') check(data.confirmCloud===true,'Confirm this request before sharing build information with Codex.');
  if(provider==='codex' && review) check(data.confirmReview===true,'Confirm both Codex requests before starting a review.');
  const history=b.messages.slice(-8).map(m=>pick(m,['role','content']));
  let result;
  if(provider==='commands') result=runCommand({request,build:profile(b),sources});
  else {
    // Never pass raw PoB exports or opaque game codes to the model.
    const cleaned=sources.map(s=>({
      ...pick(s,['title','summary','kind','link']),
      text:s.kind==='note'?s.text.slice(0,8000):JSON.stringify(s.fields),
    }));
    const input=reviewInput(b,data);
    result=await askAgent({request:input.request,provider,model:str(data.model,200),build:input.build,
      sources:isCharacterReview(data)?[]:cleaned,history:isCharacterReview(data)?[]:history,signal,review});
    if(isCharacterReview(data))result.changes={};
  }
  check(!signal?.aborted,'Request stopped.');
  const changes={};
  for(const k of editable) if(Object.hasOwn(result.changes||{},k)) {
    const v=field(k,result.changes[k]);
    if(b[k]!==v) changes[k]=v;
  }
  const sourceNames=sources.map(s=>s.title);
  const checks=(Array.isArray(result.checks)?result.checks:[]).slice(0,12).map(c=>str(c,4000));
  const meta={provider,sourceNames,date:now(),review};
  b.messages.push({...meta,id:randomUUID(),role:'user',content:request},
    {...meta,id:randomUUID(),role:'assistant',content:str(result.answer,30000,true),changes,checks,
      status:Object.keys(changes).length?'pending':'answer'});
  b.messages=b.messages.slice(-60);
}
export function workspace(directory,{seed=true}={}) {
  mkdirSync(directory,{recursive:true});
  const path=join(directory,'builds.json');
  let state=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):initial(seed);
  check(Array.isArray(state.builds) && Number.isInteger(state.version),'Check the data file. The current copy has been left intact.');
  function persist(next){
    const text=JSON.stringify(next);
    check(Buffer.byteLength(text)<=32*1024*1024,'Storage reached 32 MB. Export a backup before removing any source files.');
    writeFileSync(path+'.tmp',text,{mode:0o600});
    if(existsSync(path)) copyFileSync(path, path+'.bak');
    renameSync(path+'.tmp',path);
    state=next;
  }
  if(!existsSync(path)) persist(state);
  else if(seed&&state.version===1&&state.builds.length===1){
    const old=state.builds[0];
    const capture=JSON.parse(readFileSync(new URL('./starter.json',import.meta.url),'utf8'));
    if(!old.archived&&!old.research&&!old.sources.length&&!old.messages.length&&!old.history.length&&keys.every(k=>old[k]===capture.build[k])){
      const updated=structuredClone(state);
      loadCapture(updated.builds[0],capture,'starter');
      updated.version++;
      persist(updated);
    }
  }
  return {
    read:()=>state,
    async act(data,signal,sessionCapture,snapshot,context={}) {
      function current() {
        if(data.version!==state.version||JSON.parse(readFileSync(path,'utf8')).version!==state.version) throw Object.assign(new Error('Your library changed in another window. Reopen Buildsmith to get the latest version.'),{status:409});
      }
      current();
      const next=structuredClone(state);
      let planUpdate;
      let b=next.builds.find(a=>a.id===data.id);
      if(data.op==='character'){
        b=importCharacter(snapshot,b,data);
        if(data.mode==='new'||(b.research?.origin==='campaign'&&!b.research?.reviewVersion)){
          if(b.research?.origin==='campaign')delete b.research;
          campaignResearch(b);
        }
        if(data.mode==='new')next.builds.unshift(b);
      }else if(['new','duplicate','import','experiment'].includes(data.op)) {
        if(data.op==='experiment'){
          check(b?.news&&!b.archived,'Choose a current news report.');
          const parent=b;
          b=fresh({...parent,name:parent.name.slice(0,85).toWellFormed()+' · Experiment'});
          b.news=structuredClone(parent.news);
          delete b.news.planUpdate;
          if(parent.treePlan)b.treePlan=structuredClone(parent.treePlan);
          if(parent.character)b.character={...structuredClone(parent.character),source:'file',key:randomUUID()};
        }else if(data.op==='duplicate') {
          check(b,'Choose a build to duplicate.');
          const parent=b;
          b={...fresh({...b,name:(b.name.slice(0,92)+' · Copy')}),sources:b.sources.map(s=>({...s,id:randomUUID()}))};
          if(parent.research){
            const ids=new Map(parent.sources.map((s,i)=>[s.id,b.sources[i].id]));
            b.research={...parent.research,profile:{...parent.research.profile,name:b.name},sourceIds:parent.research.sourceIds.map(id=>ids.get(id)||id)};
          }
        } else if(data.op==='import') {
          const file=data.file;
          check(file?.format==='buildsmith-1' && file?.build && Array.isArray(file.sources),'Choose a Buildsmith JSON export.');
          b=fresh(file.build);
          for(const s of [...file.sources].reverse()) addSource(b,s);
        } else b=fresh(data.build);
        next.builds.unshift(b);
      } else {
        check(b,'This build could not be found.');
        if(b.archived && data.op!=='archive') throw new Error('Restore the build before editing it.');
        switch(data.op) {
          case 'archive': b.archived=!b.archived; break;
          case 'edit': revise(b,pick({...profile(b),...data.build}, keys),'Manual edit'); break;
          case 'restore': {
            const target=b.history.find(h=>h.id===data.revision);
            check(target,'This version is no longer available.');
            revise(b,target.snapshot,'Restored earlier version');
            break;
          }
          case 'source': {
            const s=addSource(b,data.source);
            if(data.asNew===true) {
              b.sources.shift();
              const newBuild=fresh({name:s.title.slice(0,100),game:b.game,patch:str(data.patch,80),...s.fields});
              newBuild.sources.push(s);
              next.builds.unshift(newBuild); b=newBuild;
            }
            break;
          }
          case 'removeSource': {
            const [s]=selectSources(b,[data.sourceId]);
            b.sources=b.sources.filter(i=>i!==s);
            for(const m of b.messages) if(m.status==='pending' && m.sourceNames.includes(s.title))m.status='outdated';
            break;
          }
          case 'ask': await ask(b,data,signal); break;
          case 'research': planUpdate=await research(b,data,signal,context); break;
          case 'applyIdea':
            await context.checkSave?.();
            planUpdate=applyIdea(b,data,context);
            break;
          case 'applyTreePicks':
          case 'undoTreePicks':
            await context.checkSave?.();
            planUpdate=data.op==='applyTreePicks'?updateTree(b,context):undoTree(b,context);
            break;
          case 'news': {
            check(data.confirmCloud===true,'Confirm research with Codex first.');
            b.news=await exploreNews(b,signal,context.graph,context.progress,context.indexRequest,data.mode);
            b.news.profile=profile(b);
            b.news.snapshot=b.character?.date;
            b.news.treeVersion=context.graph?.version;
            b.news.planDate=b.treePlan?.date;
            await context.checkSave?.();
            break;
          }
          case 'saveIdea': saveIdea(b,data); break;
          case 'saveTree': {
            const plan=context.plan;
            check(plan&&b.character,'Choose a valid tree in the passive viewer.');
            retireUndo(b);
            const review=planReview(b);
            if(review?.planUpdate&&review.planUpdate.status!=='blocked')review.planUpdate.superseded=true;
            const old=b.treePlan||{version:plan.version,ids:plan.base};
            recordTree(b,old,b.treePlan?'Previous plan':'Before first plan');
            b.treePlan={...plan,date:now()};
            break;
          }
          case 'sessionResearch': {
            check(sessionCapture,'A Codex workspace result is required.');
            loadCapture(b,sessionCapture);
            propose(b,defaultRequest);
            break;
          }
          case 'proposeStarter': {
            check(b.research?.origin==='starter','There is no starter report for this character.');
            check(!b.messages.some(m=>m.starter&&m.status==='pending'),'The suggestion is already in chat.');
            propose(b,'Review the included Act 2 suggestions',true);
            break;
          }
          case 'clearChat': b.messages=[]; break;
          case 'apply': case 'dismiss': {
            const m=b.messages.find(i=>i.id===data.messageId && i.status==='pending');
            check(m,'That suggestion is no longer current. Ask again with your latest build.');
            if(data.op==='dismiss'){m.status='dismissed';break;}
            check(Array.isArray(data.fields) && data.fields.length && data.fields.every(k=>editable.includes(k)&&Object.hasOwn(m.changes,k)),'Select the changes to apply.');
            const changes=pick(m.changes,data.fields);
            m.status='applied';m.applied=Object.keys(changes);
            revise(b,changes,m.provider==='commands'?'Applied local edit':'Applied agent suggestion',m.sourceNames);
            break;
          }
          default: throw new Error('Unknown action.');
        }
      }
      current();
      check(!signal?.aborted,'Request stopped.');
      b.updated=now();
      next.version++;
      persist(next);
      return {state:next,id:b.id,...(planUpdate?{planUpdate}:{})};
    }
  };
}

