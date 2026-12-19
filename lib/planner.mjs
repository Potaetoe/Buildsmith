// Native PoE2 .build V1, https://www.pathofexile.com/developer/docs/game#buildplanner
// The file describes recommendations. No raw character, file paths, credentials,
// item IDs or account fields go into a plan. Resolve game IDs from installed PoB2.
import {lstat,readFile} from 'node:fs/promises';
import {join,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {localTree,characterTree,matchClass} from './pobtree.mjs';

const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const uint=v=>Number.isInteger(v)&&v>=0&&v<=0xffffffff;
const check=(ok,message)=>{if(!ok)throw new Error(message)};
const string=(s,max=1024)=>typeof s==='string'&&s.length<=max&&s.isWellFormed()&&!/[\0-\x08\x0b\x0c\x0e-\x1f]/.test(s);
const clean=(s,n=200)=>typeof s==='string'?s.replace(/<[^<>]{1,64}>/g,'').replace(/[<>{}\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim().slice(0,n).toWellFormed():'';
const passiveId=/^[A-Za-z_][A-Za-z0-9_+.-]{0,199}$/;
const gemId=/^Metadata\/[Ii]tems\/Gems?\/[a-zA-Z][a-zA-Z0-9_+-]{0,199}$/;
const ascId=/^[A-Za-z0-9_]{1,80}$/;
const maxBytes=2*1024*1024;
const activeId=entry=>typeof entry==='string'?entry:entry.id;
const count=(p)=>({
  passives:p.passives?.length||0,skills:p.skills?.length||0,
  supports:(p.skills??[]).reduce((n,g)=>n+(g.support_skills?.length??0),0),slots:p.inventory_slots?.length||0
});
function validateInterval(input){
  if(input===undefined)return;
  check(uint(input)||(Array.isArray(input)&&input.length===2&&input.every(uint)&&input[0]<=input[1]),'Invalid planner level interval.');
}
function validateGroup(list,kind){
  if(list===undefined)return;
  check(Array.isArray(list)&&list.length<=(kind==='passive'?6000:500),'Invalid planner '+kind+' list.');
  for(const entry of list){
    const raw=typeof entry==='string';
    check(obj(entry)||raw,'Invalid planner '+kind+'.');
    if(kind==='slot'){
      check(!raw&&string(entry.inventory_id,100)&&/^\w+$/.test(entry.inventory_id),'Invalid planner inventory slot.');
      for(const key of ['slot_x','slot_y'])check(entry[key]===undefined||uint(entry[key]),'Invalid planner slot index.');
      check(entry.unique_name===undefined||string(entry.unique_name),'Invalid planner unique name.');
    }else{
      const id=activeId(entry);
      check(string(id,260)&&(kind==='passive'?passiveId:gemId).test(id),'Invalid planner '+kind+' ID.');
    }
    if(raw)continue;
    validateInterval(entry.level_interval);
    check(entry.additional_text===undefined||string(entry.additional_text,65536),'Invalid planner hint.');
    if(kind==='skill')validateGroup(entry.support_skills,'support');
    else check(entry.support_skills===undefined,'Unexpected nested support skills.');
    if(kind==='passive')check(entry.weapon_set===undefined||[0,1,2].includes(entry.weapon_set),'Planner weapon sets must be 0, 1 or 2.');
  }
}

// Import is deliberately local. A link in a community plan is never fetched.
export function parsePlanner(text){
  check(typeof text==='string'&&Buffer.byteLength(text)<=maxBytes,'Choose a .build JSON file up to 2 MiB.');
  let plan;
  try{plan=JSON.parse(text.replace(/^\uFEFF/,''))}catch{throw new Error('Invalid .build JSON. Choose a native PoE2 plan.')}
  check(obj(plan)&&string(plan.name,512)&&plan.name.trim(),'A .build file needs a build name.');
  for(const k of ['author','description','link'])check(plan[k]===undefined||string(plan[k],65536),'Invalid planner '+k+'.');
  check(plan.ascendancy===undefined||(string(plan.ascendancy,80)&&ascId.test(plan.ascendancy)),'Invalid planner ascendancy.');
  validateGroup(plan.passives,'passive');
  validateGroup(plan.skills,'skill');
  validateGroup(plan.inventory_slots,'slot');
  return plan;
}

async function context(build,options){
  check(build?.game==='Path of Exile 2'&&(!build.character?.realm||build.character.realm==='poe2'),'Choose a Path of Exile 2 character.');
  const install=options.install??process.env.BUILDSMITH_POB2_HOME??(process.env.APPDATA&&join(process.env.APPDATA,'Path of Building Community (PoE2)'));
  const fields={...build,...build.character?.fields};
  const spec={...characterTree(fields),...build.character?.tree};
  const version=/^\d{1,2}_\d{1,2}$/.test(spec.version)?spec.version:'';
  const tree=options.tree?.nodes?options.tree:version&&install?await localTree(install,version).catch(()=>null):null;
  const {asc}=tree?matchClass(tree,spec.ascendancy||fields.className||''):{};
  return {spec,install,tree,asc};
}

function makePassives({tree,spec},options,warnings){
  const ids=options.ids??spec.ids;
  check(Array.isArray(ids)&&ids.length<=6000&&ids.every(uint),'Select valid numeric passive nodes.');
  if(ids.length)check(tree?.nodes,'This build needs its matching PoB2 tree. Check your PoB2 installation and patch version.');
  const sets=options.weaponSets??spec.weaponSets??{},assignment=new Map(),out=[],omitted=[],unsupported=[];
  for(const set of [1,2,3]){
    const entries=sets[set]??[];
    check(Array.isArray(entries)&&entries.every(uint),'Invalid weapon-set node list.');
    for(const id of entries)assignment.set(id,assignment.has(id)&&assignment.get(id)!==set?-1:set);
  }
  for(const id of new Set(ids)){
    const node=tree.nodes[id], set=assignment.get(id)??0;
    // Match PoB2 Modules/BuildExportPoE2.lua. Synthetic clusters, quest
    // rewards, and missing hashes aren't lookup keys in PassiveSkills.
    if(id>=65536||node?.skill!==id||!string(node.stringId,200)||!passiveId.test(node.stringId)){
      omitted.push(id);continue;
    }
    if(set===3||set===-1){unsupported.push(id);continue}
    const entry={id:node.stringId,weapon_set:set};
    const attribute=spec.attributes?.[id],choice=clean(spec.choices?.[id],80);
    const tip=[
      ['Strength','Dexterity','Intelligence'].includes(attribute)?'Choose '+attribute+'.':choice?'Choose '+choice+'.':'',
      clean(options.notes?.[id],360)
    ].filter(Boolean).join(' ');
    if(tip)entry.additional_text=tip;
    out.push(entry);
  }
  if(omitted.length)warnings.push('Skipped '+omitted.length+' unmapped or special passive IDs ('+omitted.slice(0,12).join(', ')+(omitted.length>12?', …':'')+').');
  if(unsupported.length)warnings.push('Skipped '+unsupported.length+' passives in weapon set 3 or conflicting sets. The planner accepts only sets 0, 1 and 2.');
  if(ids.length)check(out.length,'No selected passives match native IDs in this PoB2 tree.');
  return out;
}

// Read generated data as text only. These files contain declarative data but
// accepting arbitrary Lua or generating IDs from English names would be unsafe.
async function dataFile(install,filename){
  if(!install||!isAbsolute(install)||/^[\\/]{2}/.test(install))return '';
  try{
    const dir=join(install,'Data'),path=join(dir,filename);
    if(!(await lstat(dir)).isDirectory())return '';
    const info=await lstat(path);
    if(!info.isFile()||info.size>8*1024*1024)return '';
    return await readFile(path,'utf8');
  }catch{return ''}
}
const label=s=>s.toLowerCase().replace(/[’]/g,"'").trim();
function gemMap(data){
  const byName=new Map();
  for(const record of data.split(/^\t(?=\[")/m)){
    const id=/^\t\tgameId = "([^"]+)",?\r?$/m.exec(record)?.[1];
    const name=/^\t\tname = "([^"]+)",?\r?$/m.exec(record)?.[1];
    if(!name||!id||!gemId.test(id))continue;
    const key=label(name);
    const support=/^\s*(?:support = true|gemType = "Support"),?\r?$/m.test(record);
    const unavailable=/^\s*(?:meta = true|Tier = 0),?\r?$/m.test(record);
    const item={id,support,unavailable};
    // Ambiguous labels, e.g. several different gear-granted Parry skills,
    // should never silently pick the first active ID.
    if(!byName.has(key))byName.set(key,item);
    else if(byName.get(key)?.id!==id)byName.set(key,null);
  }
  return byName;
}
function makeSkills(build,data,goal,warnings){
  const byName=gemMap(data);
  if(!byName.size){
    warnings.push('PoB2 gem data is unavailable. No gem IDs were guessed.');
    return [];
  }
  const out=[],seen=new Set(),skipped=new Set();
  for(const line of (build.skills??build.character?.fields?.skills??'').split('\n')){
    const group=line.replace(/^Main - /,'').replace(/ \[(?:requires |off in weapon set ).*$/,'').trim();
    if(!group)continue;
    const [main,...supports]=group.split(/\s+\+\s+/).map(part=>part.replace(/ \((?:level |quality |[0-9]+% quality|corrupted).*?\)$/i,'').trim());
    const active=byName.get(label(main));
    if(!active||active.unavailable||active.support){skipped.add(main);continue}
    if(seen.has(active.id)){skipped.add(main);continue}
    seen.add(active.id);
    const entry={id:active.id};
    if(goal&&/^1\.0(?:\.|$)/.test(build.patch||'')&&Number(build.level)>=31&&Number(build.level)<41){
      if(/^Perforate$/i.test(main))entry.additional_text='Aim for gem level 9 at 32 Strength and Dexterity. At character level 36, gem level 10 needs 37 of each.';
      if(/^Engage$/i.test(main))entry.additional_text='Hit a Parried target to gain a Frenzy charge. Test this on a boss before switching to Eviscerate.';
    }
    const supportIds=new Set();
    for(const name of supports){
      const gem=byName.get(label(name));
      if(!gem?.support||gem.unavailable){skipped.add(name);continue}
      supportIds.add(gem.id);
    }
    if(supportIds.size)entry.support_skills=[...supportIds];
    out.push(entry);
  }
  if(skipped.size)warnings.push('Omitted granted, ambiguous, unsupported or duplicate gems ('+[...skipped].slice(0,8).map(name=>clean(name,45)).join(', ')+(skipped.size>8?', …':'')+').');
  if(goal){
    const target=byName.get('eviscerate');
    if(target&&!target.unavailable&&!target.support&&!seen.has(target.id)){
      out.push({id:target.id,level_interval:[41,100],additional_text:'Optional transition. Check both sword requirements and sustain Frenzy charges on bosses before switching.'});
    }else if(!target)warnings.push('Eviscerate could not be resolved from the local PoB2 gem list.');
  }
  return out;
}

function makeSlots(build,data,goal,warnings){
  const byName=new Map(),out=[],gear=build.gear??build.character?.fields?.gear??'';
  for(const row of data.matchAll(/\["([\w ]+)"\]\s*=\s*\{\s*id\s*=\s*"(\w+)",\s*slot_x\s*=\s*(\d+)\s*\}/g)){
    byName.set(row[1],{inventory_id:row[2],slot_x:Number(row[3])});
  }
  if(!byName.size){
    warnings.push('PoB2 inventory slot mappings are unavailable. Gear hints were omitted.');
    return out;
  }
  const aliases=new Map(Object.entries({
    Weapon:'Weapon 1',Offhand:'Weapon 2',Weapon2:'Weapon 1 Swap',Offhand2:'Weapon 2 Swap',
    Helm:'Helmet',BodyArmour:'Body Armour',Ring:'Ring 1',Ring2:'Ring 2'
  }));
  const melee=goal||/\b(Perforate|Bloodied Blade|Eviscerate)\b/i.test(build.skills??'');
  const defense='Prioritize maximum life and missing resistances.';
  const lines=gear.split('\n');
  const included=new Set();
  for(const row of lines){
    const name=/^([A-Za-z0-9 ]+?)(?: \(set [123][^)]*\))? (?:—|-) /.exec(row)?.[1];
    if(!name)continue;
    const key=aliases.get(name)||name,slot=byName.get(key);
    if(!slot||included.has(key))continue;
    let tip;
    if(/^Weapon 1/.test(key)){
      if(!melee)tip='Compare weapon damage and skill requirements in Path of Building before switching.';
      else{
        const match=row.match(/Physical Damage (\d+)-(\d+)/);
        tip='Compare physical hit range'+(match?' against '+match[1]+'–'+match[2]:'')+' and check attack speed.';
        if(goal)tip+=' Verify attribute requirements before equipping two swords.';
      }
    }else if(/^Weapon 2/.test(key))tip='Check off-hand requirements and which skills use this weapon set.';
    else if(key==='Boots')tip='Look for movement speed. '+defense;
    else if(key==='Amulet'&&goal)tip='Check Strength and Dexterity requirements on both swords before taking Giant’s Blood.';
    else if((key.startsWith('Ring')||key==='Gloves')&&melee)tip='Compare added physical damage to attacks. '+defense;
    else if(['Helmet','Body Armour','Belt','Gloves','Amulet','Ring 1','Ring 2','Ring 3'].includes(key))tip=defense;
    if(tip){
      out.push({...slot,additional_text:tip});
      included.add(key);
    }
  }
  return out;
}

export async function makePlanner(build,options={}){
  const ctx=await context(build,options);
  const {install,asc}=ctx, warnings=[];
  const [gemData,slotData]=await Promise.all([dataFile(install,'Gems.lua'),dataFile(install,'InventorySlots.lua')]);
  const goal=options.goal===true&&/\bEviscerate\b/i.test(build.goal||'');
  const level=/^(?:100|[1-9]\d?)$/.test(build.level)?' L'+build.level:'';
  const title=clean(asc?.name,60)||'PoE2';
  const plan={
    name:clean(options.name,100)||('Buildsmith '+title+level+(goal?' • Eviscerate':'')),
    author:'Buildsmith',
    description:goal?'Keep your campaign setup until Eviscerate is available and Frenzy charges are reliable. Check both sword requirements in PoB2.':
      'Planned passives, gem links and gear priorities. Check requirements before changing your setup.',
    ...(asc?.internalId?{ascendancy:asc.internalId}:{}),
    passives:makePassives(ctx,options,warnings),
    skills:makeSkills(build,gemData,goal,warnings),
    inventory_slots:makeSlots(build,slotData,goal,warnings)
  };
  if(!asc)warnings.push('No matching ascendancy was found. The plan has no ascendancy field.');
  if(!plan.passives.length)warnings.push('No passive nodes selected. Only available gem and gear hints are included.');
  check(plan.passives.length||plan.skills.length||plan.inventory_slots.length,'No exportable material found. Select a PoB2 character with a matching tree or recognized gems.');
  // Keep distinct versions identifiable in the game's picker as well as on disk.
  const digest=createHash('sha256').update(JSON.stringify(plan)).digest('hex').slice(0,8);
  if(!options.name)plan.name+=' · '+digest;
  const content=JSON.stringify(plan,null,2)+'\n';
  parsePlanner(content);
  const counts=count(plan);
  const quantity=(value,label)=>value+' '+label+(value===1?'':'s');
  const summary=[quantity(counts.passives,'passive'),quantity(counts.skills,'active gem'),
    quantity(counts.supports,'support'),quantity(counts.slots,'gear hint')].join(', ')+'.';
  // Changing the plan produces a distinct filename. Hosts may safely use exclusive creation.
  const filename='Buildsmith-PoE2-'+(goal?'Eviscerate-':'')+(level.trim()?level.trim()+'-':'')+digest+'.build';
  return {filename,content,summary,counts,warnings,plan};
}

export async function readPlannerIds(build,text,options={}){
  const plan=parsePlanner(text),{tree,asc}=await context(build,options);
  check(tree?.nodes,'Select a character with a matching local PoB2 tree.');
  check(plan.passives?.length,'This .build file has no passive nodes to compare.');
  check(!asc||!plan.ascendancy||plan.ascendancy===asc.internalId,'This plan uses a different ascendancy. Select a matching character to compare.');
  const indexed=new Map();
  for(const node of Object.values(tree.nodes)){
    if(uint(node?.skill)&&node.skill<65536&&node.stringId)indexed.set(node.stringId,node.skill);
  }
  const warnings=[],weaponSets={1:[],2:[],3:[]},unique=new Map(),unmatched=[];
  let ranged=false;
  for(const entry of plan.passives){
    const hash=indexed.get(activeId(entry));
    if(hash===undefined){unmatched.push(activeId(entry));continue}
    const range=entry.level_interval;
    if(range!==undefined){
      ranged=true;
      if(options.level!==undefined){
        check(uint(options.level),'Select a valid planner level.');
        const [lo,hi]=Array.isArray(range)?range:[range,Infinity];
        if(options.level<lo||options.level>hi)continue;
      }
    }
    const set=entry.weapon_set??0;
    check(!unique.has(hash)||unique.get(hash)===set,'A passive has different weapon sets across stages. Choose a single level to compare.');
    unique.set(hash,set);
  }
  const ids=[...unique.keys()];
  check(ids.length,'No matching passive nodes in this plan and the selected PoB2 tree.');
  for(const [id,set] of unique)if(set)weaponSets[set].push(id);
  if(unmatched.length)warnings.push(unmatched.length+' planner nodes could not be located in this tree. Review the comparison before applying it.');
  if(ranged&&options.level===undefined)warnings.push('This plan uses level intervals. The comparison combines all stages.');
  if(plan.ascendancy&&!asc)warnings.push('The selected character has no confirmed ascendancy. Check class compatibility.');
  return {name:clean(plan.name,120),ids,weaponSets,warnings,counts:count(plan),partial:unmatched.length>0,
    summary:ids.length+' passive nodes matched in the local tree.'};
}
