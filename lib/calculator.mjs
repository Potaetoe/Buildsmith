import {spawn} from 'node:child_process';
import {lstat,readFile} from 'node:fs/promises';
import {isAbsolute,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {calcSource} from './calc-source.mjs';
import {treeMap} from './tree-map.mjs';
import {planData,validatedPlan} from './upgrades.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const engineError='PoB2 could not calculate this setup. Update PoB2, open the build and save it again.';
const slots=/^(?:Weapon [12]|Helmet|Body Armour|Gloves|Boots|Amulet|Ring [123]|Belt)$/;
const stats={
  CombinedDPS:'Skill DPS',AverageDamage:'Average hit',Speed:'Uses per second',HitChance:'Hit chance (%)',
  BleedDPS:'Bleed DPS',ManaCost:'Mana cost',Life:'Life',EnergyShield:'Energy shield',Mana:'Mana',Spirit:'Spirit',SpiritUnreserved:'Free Spirit',ManaUnreserved:'Free mana',
  Armour:'Armour',Evasion:'Evasion',TotalEHP:'Effective hit pool',FireResist:'Fire resist (%)',
  ColdResist:'Cold resist (%)',LightningResist:'Lightning resist (%)',ChaosResist:'Chaos resist (%)',
  MovementSpeedMod:'Movement speed (%)',Str:'Strength',Dex:'Dexterity',Int:'Intelligence'
};
function check(ok,message=engineError){if(!ok)throw new Error(message)}

function invoke(exe,install,input,signal){
  return new Promise((resolve,reject)=>{
    const child=spawn(exe,[],{cwd:install,windowsHide:true,timeout:25000,stdio:['pipe','pipe','ignore']});
    const cancel=()=>child.kill();
    signal.addEventListener('abort',cancel,{once:true});
    if(signal.aborted)cancel();
    let output='';
    child.stdout.setEncoding('utf8').on('data',chunk=>{
      output+=chunk;
      if(output.length>131072)cancel();
    });
    child.on('error',()=>reject(new Error(engineError)));
    child.stdin.on('error',()=>{}); // An early engine exit closes the pipe.
    child.on('close',code=>{
      signal.removeEventListener('abort',cancel);
      try{
        signal.throwIfAborted();
        check(code===0);
        resolve(JSON.parse(output));
      }catch{reject(new Error(engineError))}
    });
    child.stdin.end(JSON.stringify(input));
  });
}

export function choices(meta,b,source){
  check(Array.isArray(meta.skills)&&Array.isArray(meta.slots));
  const skills=meta.skills.filter(s=>s.name&&s.gems?.length);
  const rotation=(b.rotation||'').toLowerCase();
  const first=skills.filter(s=>s.enabled&&rotation.includes(s.name.toLowerCase()))
    .sort((a,c)=>rotation.indexOf(a.name.toLowerCase())-rotation.indexOf(c.name.toLowerCase()))[0];
  check(skills.some(s=>s.enabled),'Enable a skill in a saved PoB2 skill group first.');
  return {main:first?.id??meta.main,skills,slots:meta.slots.filter(s=>slots.test(s)),plan:!!b.treePlan,source};
}

export function validateChanges(input,menu){
  const main=menu.skills.find(s=>s.id===input?.main&&s.enabled);
  check(main,'Choose a saved skill to measure.');
  const result={main:main.id};
  const {gear,skill,plan}=input;
  if(gear){
    check(menu.slots.includes(gear.slot)&&typeof gear.text==='string'&&gear.text.length<=16384&&
      !gear.text.includes('\0')&&/^Rarity: /mi.test(gear.text),'Choose an equipped slot and paste the full English item text.');
    result.gear={slot:gear.slot,text:gear.text.replaceAll('\r','')};
  }
  if(skill){
    const {group,gem,enabled,level}=skill;
    const target=menu.skills.find(s=>s.id===group&&s.enabled)?.gems.find(g=>g.id===gem);
    check(target&&typeof enabled==='boolean'&&Number.isInteger(level)&&level>0&&level<=40,'Choose a saved gem and a valid level.');
    check(group!==main.id||gem!==1||enabled,'Choose a different skill to measure before turning this one off.');
    result.skill={group,gem,enabled,level};
  }
  if(plan===true)result.plan=true;
  check(result.plan||result.gear||result.skill,'Pick a change to compare.');
  return result;
}

function totals(values){
  check(Number.isFinite(values?.Life));
  return Object.fromEntries(Object.entries(stats).filter(([key])=>Number.isFinite(values[key]))
    .map(([key,name])=>[name,key==='MovementSpeedMod'?values[key]*100:values[key]]));
}

export function summary(result,changes,level){
  check(result.error!=='skill','PoB2 could not use the selected skill. Check your active weapon set.');
  check(result.error!=='item','PoB2 could not equip that item. Check its slot and copy the complete item again.');
  check(result.error!=='gem','PoB2 did not accept this gem level or setting.');
  const {before,after,skill}=result;
  const warnings=[];
  check(before&&after&&typeof skill==='string');
  if(result.mismatch)warnings.push('PoB2 calculated different defences from the pasted item. Check the modifiers in PoB2.');
  if(result.partial)warnings.push('PoB2 could not read all item modifiers. Check this swap in PoB2.');
  if(result.requiredLevel>Number(level))warnings.push('Requires level '+result.requiredLevel+'. This is a future upgrade.');
  for(const attr of ['Str','Dex','Int']){
    if(after[attr]<after['Req'+attr])warnings.push('You need '+after['Req'+attr]+' '+attr+' for this setup.');
  }
  for(const type of ['Fire','Cold','Lightning','Chaos']){
    const key=type+'Resist';
    if(after[key]<0&&after[key]<before[key])warnings.push(type+' resistance drops to '+after[key]+'%.');
  }
  if(changes.plan)warnings.push('Plan preview · '+changes.add.length+' added, '+Object.keys(changes.remove).length+' refunded. Check available points.');
  if(!after.CombinedDPS)warnings.push('No damage reported. Check the selected skill and weapon set in PoB2.');
  return {before:totals(before),after:totals(after),skill,warnings,
    ...(changes.costs&&result.costs?{costs:result.costs,granted:result.granted}:{}),
    ...(changes.active&&Number.isFinite(result.activeCost)?{activeCost:result.activeCost}:{})};
}

// Keep one result in memory. Never store XML or item text in the library.
export function calculator({install,folders}){
  let running=false,last;
  async function compare(db,data,signal,internal){
    check(!running,'A comparison is running. Wait for it to finish.');
    running=true;
    try{
      const state=db.read();
      const current=()=>check(!state.recoveryRequired&&data.version===db.read().version,'Your build changed. Reopen Compare build.');
      current();
      const b=state.builds.find(x=>x.id===data.id&&!x.archived);
      check(b?.character,'Choose an imported character first.');
      check(install&&isAbsolute(install)&&!/^[\\/]{2}/.test(install),'Install PoB2 locally first.');
      const local=async path=>(await lstat(path).catch(()=>null))?.isFile();
      check(await local(join(install,'lua51.dll'))&&await local(join(install,'Launch.lua')),'Install the Windows desktop version of PoB2 first.');
      const packaged=join(root,'runtime/Calculator.exe');
      const exe=await local(packaged)?packaged:join(root,'desktop/dist/Calculator.exe');
      check(await local(exe),'Install the latest Buildsmith release to enable the calculator.');
      const {xml,source}=await calcSource(b,folders,install);
      const manifest=await readFile(join(install,'manifest.xml'),'utf8');
      const version=manifest.match(/\bnumber="([\d.]+)"/)?.[1];
      check(version);
      const meta=await invoke(exe,install,{xml},signal);
      const menu=choices(meta,b,'PoB2 '+version+' · '+source);
      current();
      if(data.changes===undefined)return menu;
      const changes=internal??validateChanges(data.changes,menu);
      async function prepare(changes){
        if(changes.plan){
          check(changes.target||b.treePlan,'Save a passive plan first.');
          const graph=await treeMap(b,install);
          const view=planData(b,graph);
          check(!view.warning,view.warning);
          const {ids}=validatedPlan(b,graph,changes.target??view.plannedIds);
          changes.add=ids.filter(id=>!graph.allocated.includes(id));
          changes.remove=Object.fromEntries(graph.allocated.filter(id=>!ids.includes(id)).map(id=>[id,true]));
          check(!graph.nodes.some(n=>changes.add.includes(n.id)&&(n.variant||n.attribute)),
            'Choose new attributes or variants in PoB2 first, then save and refresh.');
        }
        return changes;
      }
      if(Array.isArray(internal)){
        check(internal.length>0&&internal.length<=8);
        const batch=[],indices=[],rows=internal.map(()=>null);
        for(const [index,trial] of internal.entries()){
          try{batch.push(await prepare(trial));indices.push(index)}catch{signal.throwIfAborted()}
        }
        if(batch.length){
          const results=await invoke(exe,install,{xml,batch},signal);
          current();
          check(Array.isArray(results)&&results.length===batch.length);
          for(const [i,result] of results.entries()){
            try{rows[indices[i]]=summary(result,batch[i],b.character.fields.level)}
            catch{ /* An invalid gem must not discard independent measurements. */ }
          }
        }
        return rows;
      }
      await prepare(changes);
      const key=createHash('sha256').update(xml).update(manifest).update(JSON.stringify(changes)).digest('hex');
      if(last?.key===key)return last.value;
      const result=await invoke(exe,install,{xml,changes},signal);
      current();
      const value=summary(result,changes,b.character.fields.level);
      last={key,value};
      return value;
    }finally{running=false}
  }
  compare.batch=(db,data,signal,trials)=>compare(db,{...data,changes:trials},signal,trials);
  return compare;
}
