import {esc,fields,icon,btn,date,kinds,canFilter,heading,fileStatus,sourceLink,rows} from './views.js';
import {guidedChecks,discoveries,proposal} from './reports.js';
import {openCharacters,characterPanel} from './characters.js';
import {createUpdates} from './updates.js';
import {createChecks} from './checks.js';

import {coach,openExperiment} from './coach.js';
import {equipment,bindEquipment} from './equipment.js';
import {mountRotation} from './rotation.js';
import {mountComparison} from './compare.js';
import {defaults,setupCard,openSetup,openSettings,showRecovery} from './settings.js';

const $=s=>document.querySelector(s);
const token=$('meta[name=buildsmith]').content;
const modal=$('#modal');
let state, active=localStorage.getItem('active'), section='overview',timer;
let savedMode='',gearTarget;
let filterPreview=null;
const prefs=()=>({...defaults,...state?.preferences,goalGem:build()?.preferences?.goalGem??true});
const filterFor=b=>({focus:b?.preferences?.focus||'auto',stage:b?.preferences?.stage||'auto'});
const compact=matchMedia('(max-width:760px)');
let libraryOpen=false;
function syncPanes(){
 const frame=$('.frame');
 frame.classList.toggle('library-open',libraryOpen);
 frame.classList.toggle('drawer-open',libraryOpen);
 $('#main').inert=$('#compact').inert=libraryOpen;
 const menu=$('#compact [data-act=toggle-library]');
 if(menu){menu.setAttribute('aria-controls','side');menu.setAttribute('aria-expanded',String(libraryOpen))}
}
function closePanes(restore=false){
 const wasLibrary=libraryOpen;
 libraryOpen=false;
 syncPanes();
 if(restore&&wasLibrary)$('#compact [data-act=toggle-library]')?.focus({preventScroll:true});
}
compact.addEventListener('change',()=>{libraryOpen=false;syncPanes()});
const fileReceipts=new Map();
const exportSettings=id=>{
 const b=state?.builds.find(item=>item.id===id);
 return {...filterFor(b),goal:b?.preferences?.goalGem??true,autoExport:prefs().autoExport};
};
const keepDraft=()=>Boolean(window.hasTreeDraft?.(active));
const reviewFor=b=>b.research?.snapshot?b.research:b.lastPlanReview;
const fileBasis=b=>JSON.stringify([b.character?.date,b.treePlan?.date,b.level,b.patch,b.className,b.name,b.skills,b.goal,b.rotation,b.gear,b.passives]);
function receiptFor(b){
 const entry=fileReceipts.get(b.id);
 return entry?.basis===fileBasis(b)?entry.files:null;
}
function rememberFiles(b,files){
 if(files)fileReceipts.set(b.id,{basis:fileBasis(b),files:{...receiptFor(b),...files}});
}
function planSummary(b,compact=false){
 if(!b.character)return '';
 const r=reviewFor(b),update=r?.planUpdate;
 const relevant=!update?.superseded&&r?.origin==='live'&&r.snapshot===b.character.date&&(!r.profile||r.profile.goal===b.goal);
 const picks=relevant?r.treePicks||[]:[];
 const receipt=receiptFor(b);
 const saved=Boolean(b.treePlan);
 const preview=update?.status==='preview';
 const canApply=picks.length&&(!update||['blocked','undone'].includes(update.status)||preview&&update.added.length);
 const changes=relevant&&update?.canUndo?update.added:[];
 const details=picks.filter(p=>changes.includes(p.id)||canApply&&(!preview||update.added.includes(p.id)));
 const hasUpdate=relevant&&update&&(!saved||update.canUndo||update.status!=='applied');
 const title=hasUpdate?update.message:canApply?'The last review has passive suggestions ready to add.':saved?'Your passive plan is saved separately from your character.':'Your plan starts with the imported passives.';
 const actions=(section!=='tree'?btn('tab','Passive tree','tree','','tree'):'')+
   (canApply?btn('apply-picks','Apply to plan','check','solid'):'')+
   (relevant&&(update?.canUndo||update?.canUndoPrevious)?btn('undo-picks',update.canUndoPrevious?'Undo last applied change':'Undo plan changes','hist'):'')+
   (section!=='tree'?btn('planner','Preview .build','export'):'');
 if(compact&&!canApply&&!hasUpdate&&!receipt)return '';
 return `<section class="plan-summary ${compact?'compact':''}">
 <div class="flex plan-label">${icon('tree')}<h3>${preview?'Proposed passives':changes.length?'Last saved passive changes':'Passive plan'}</h3>${b.treePlan?.date?`<small>${esc(date(b.treePlan.date))}</small>`:''}</div>
 <p role="status">${esc(title)}</p>
 ${details.length?`<details class="picks"><summary>${esc(details.map(p=>p.name||'Passive').join(' · '))}</summary>${details.map(p=>`<div><b>${esc(p.name||'Passive')} · #${esc(p.id)}</b><span>${esc(p.reason)}</span></div>`).join('')}</details>`:''}
 ${keepDraft()?'<p class="character-warning">Save or discard your tree edits before changing the saved plan.</p>':''}
 ${actions?`<div class="flex wrap">${actions}</div>`:''}
 ${fileStatus(receipt)}
 </section>`;
}
function treeReceipt(b){
 const content=planSummary(b,true);
 if(!content)return '';
 const files=receiptFor(b);
 const failed=Object.values(files||{}).some(f=>f.error);
 const update=reviewFor(b)?.planUpdate;
 const title=failed?'Check file placement':
    !update?.superseded&&update?.canUndo?'Codex updated your plan · Review or undo':
    !update?.superseded&&update?.status==='undone'?'Codex changes undone · Review details':
    files?'PoE2 files · View placement details':'Review passive suggestions';
 return `<details class="tree-change" ${failed?'open':''}><summary>${esc(title)}</summary>${content}</details>`;
}
const build=()=>state?.builds.find(b=>b.id===active&&!b.archived);
const choose=(id)=>{active=id;section='overview';savedMode='';gearTarget=null;checks.reset();localStorage.setItem('active',active||'')};
function notify(msg){
  const e=modal.open?$('#error'):$('#toast');
  e.textContent=msg;e.hidden=false;clearTimeout(timer);
  if(!modal.open)timer=setTimeout(()=>e.hidden=true,5000);
}
async function api(path,body,signal) {
  const r=await fetch('/api/'+path,{method:body?'POST':'GET',headers:{'x-buildsmith':token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal});
  const result=await r.json();
  if(!r.ok) throw new Error(result.error||'The request failed.');
  return result;
}
async function act(op,data={},signal) {
  if(checks.busy&&!checks.owns(signal))throw new Error('Finish or stop the current request first.');
  if(op==='research'&&data.characterReview)data={...data,previewOnly:!prefs().autoApply};
  const result=await api('action',{version:state.version,id:active,op,...data},signal);
  state=result.state;
  if(result.files)rememberFiles(state.builds.find(b=>b.id===result.id),result.files);
  if(active!==result.id || !build())choose(state.builds.find(b=>b.id===result.id&&!b.archived)?.id || state.builds.find(b=>!b.archived)?.id);
  return result;
}
const updates=createUpdates({
 api,modal,$,dialog,notify,
 hasDraft:()=>state.builds.some(b=>window.hasTreeDraft?.(b.id))
});
const checks=createChecks({
 api,act:(...args)=>act(...args),notify,render:()=>render(),
 settings:()=>exportSettings(active),keepDraft,counter:()=>$('#news-elapsed'),
 show(){
   section='discoveries';savedMode='';main();
   if(matchMedia('(min-width:791px)').matches)$('#main').scrollTop=0;
   else $('.tabs').scrollIntoView({block:'start'});
 }
});
function sidebar(){
 const list=state.builds.filter(b=>!b.archived);
 $('#compact').innerHTML=`${btn('toggle-library','Library','book','plain')}<strong>Buildsmith</strong>`;
 $('#side').innerHTML=`<div class="brand"><img src="mark.svg" width="35" height="35" alt="">Buildsmith${btn('close-panes','','close','ghost','','Close library')}</div>
 <div class="nav-wrap">${btn('characters','My characters','people','solid full')}${btn('new','New build','plus','full new-build')}
 <div class="caption spaced">My builds <span>${list.length}</span></div>
 <nav>${list.map(b=>`<button data-act="select" data-value="${b.id}" class="build-item ${b.id===active?'on':''}">
 <span class="sigil">${icon('sword',19)}</span><span><b>${esc(b.name)}</b><small>${esc(b.character?[(b.level&&'Lvl '+b.level),b.className].filter(Boolean).join(' · '):b.research?.origin==='starter'?'Example · Level 22':b.game)}</small></span></button>`).join('')}</nav></div>
 <div class="utility">${btn('settings','Settings','grid','plain')}${btn('import','Import backup','import','plain')}${btn('archive-list','Archive','archive','plain')}
 ${btn('codex-status','Check Codex','spark','plain')}${btn('updates',updates.label(),'export',updates.available?'plain available':'plain')}${btn('help','How to use','help','plain')}</div>
 <div class="storage">${icon('refresh',17)}<span id="sync-status" role="status">${esc(syncLabel)}</span></div>`;
}
function overview(b){
 const tools=canFilter(b)?'':btn('research','Find player builds','search');
 const block=(key,ic,html,cls='')=>`<section class="build-block ${cls}"><div class="block-head">${icon(ic)}<h3>${fields[key]}</h3>
 ${btn('edit','','edit','ghost tiny',key,'Edit '+fields[key].toLowerCase())}</div>${html||btn('edit','Add '+fields[key].toLowerCase(),'plus','plain muted',key)}</section>`;
 const split=b.rotation.split(/\s*(?:→|->|›)\s*/);
 const rotation=split.length>1 && split.length<9?`<div class="sequence">${split.map((s,i)=>`<span><em>${i+1}</em>${esc(s)}</span>`).join(icon('arrow',15))}</div>`:esc(b.rotation).replace(/\s+(?=Boss(?:es)?:)/gi,'<br><br>');
 const paragraph=key=>{
   if(!b[key])return '';
   if(key==='gear'&&b.character)return b.gear.split('\n').map(line=>{
     const [item,...mods]=line.split(' | ');
     return mods.length?`<details class="gear-row"><summary>${esc(item)}</summary><div class="preserve">${esc(mods.join('\n'))}</div></details>`:`<p class="hint">${esc(item)}</p>`;
   }).join('');
   if(key==='passives'&&b.character)return `<details class="gear-row"><summary>Show allocations and node details</summary><div class="preserve">${esc(b[key])}</div></details>`;
   return `<div class="preserve">${esc(b[key])}</div>`;
 };
 const edited=b.character&&['level','className','skills','gear','passives'].some(k=>(b.character.fields[k]||'')!==(b[k]||''));
 return setupCard(b)+heading('What would you like to check?',tools+(b.news||b.research?btn('tab','Saved results','hist','','discoveries'):'')+(b.setupComplete?btn('setup','My goal','target'):''))+(edited?'<p class="character-warning">Your plan differs from the import. Reviews use the imported setup and your current goal.</p>':'')+guidedChecks(b,checks.busy,prefs())+coach(b,b.preferences?.coachFocus)+`<div class="overview">
 ${block('goal','target',paragraph('goal'),'goal')}
 ${block('rotation','flow',rotation)}
 ${b.character?`<div class="wide">${planSummary(b)}</div>`:''}
 ${block('skills','bolt',b.skills&&`<ul class="lines">${b.skills.split('\n').filter(Boolean).map(s=>`<li>${esc(s)}</li>`).join('')}</ul>`)}
 ${block('gear','shield',paragraph('gear'))}
 ${block('passives','tree',paragraph('passives'))}
 ${block('notes','book',paragraph('notes'))}
 ${b.character?characterPanel(b):''}
 </div>`;
}
function sources(b){
 return `${heading('Sources',btn('add-source','Add source','plus','solid'),'Compare a source with your build or choose which fields to copy.')} ${b.sources.length?b.sources.map(s=>`<section class="ref">
 <div class="flex"><strong>${esc(s.title)}</strong><small>${s.research?'Research':kinds[s.kind]}</small>${btn('remove-source','','trash','ghost tiny',s.id,'Remove source')}</div>
 <p>${esc(s.summary)}</p>${s.research?sourceLink(s):''}
 ${s.warnings.map(w=>`<p class="hint">${esc(w)}</p>`).join('')}
 <details><summary>View source</summary>${s.link?`<a target="_blank" rel="noopener noreferrer" href="${esc(s.link)}">${esc(s.link)}</a>`:''}${rows(s.fields)}<pre>${esc(s.text)}</pre>${btn('copy-text','Copy original','copy','',s.id)}</details>
 <div class="flex wrap">${Object.keys(s.fields).length?btn('compare','Compare','grid','',s.id)+btn('copy','Review changes','arrow','',s.id):''}${s.kind==='note'||s.fields.notes?btn('tip','Save tip to notes','book','',s.id):''}</div></section>`).join(''):`<div class="empty">${icon('book',30)}<h3>Keep a player’s idea with your build</h3><p>Paste a PoB2 export, a guide excerpt or a tip you want to try.</p></div>`}`;
}
function lootPriority(t){
 const [label,...rest]=t.split(/\s+[—–-]\s+/);
 const marks={'Red triangle':['weapon','▲'],'Pink star':['target','★'],'Gold diamond':['craft','◆'],'Lavender border':['swap','▭'],'Cyan circle':['stats','●'],'Blue border':['armour','▭']};
 if(!Object.hasOwn(marks,label)||!rest.length)return `<li>${esc(t)}</li>`;
 const [key,symbol]=marks[label];
 return `<li><span class="marker ${key}"><i aria-hidden="true">${symbol}</i>${esc(label)}</span><span>${esc(rest.join(' – '))}</span></li>`;
}
async function loadFilter(autoInstall=true){
 const el=$('#loot-preview'), b=build();
 if(!el||!canFilter(b))return;
 const version=state.version;
 const settings=filterFor(b);
 filterPreview=null;
 el.setAttribute('aria-busy','true');
 const request=String(++filterRequest);
 el.dataset.request=request;
 const valid=()=>el.isConnected&&el.dataset.request===request&&b.id===active&&version===state.version;
 try{
   const result=await api('filter',{id:b.id,...settings,version,autoInstall});
   if(!valid())return;
   filterPreview=result;
   if(result.placement)rememberFiles(b,{filter:result.placement});
   const placement=result.placement;
   const current=el.contains(document.activeElement)?document.activeElement.id:null;
   const selector=(key,title)=>`<label class="field">${title}<select id="filter-${key}" data-setting="${key}">
     ${Object.entries(result.options[key]).map(([k,v])=>`<option value="${esc(k)}" ${settings[key]===k?'selected':''}>${esc(v)}</option>`).join('')}
   </select></label>`;
   const resolved=['focus','stage'].map(k=>result.options[k][result[k]]||result[k]).join(' · ');
   const actions=btn('download-filter','Download .filter','export')+(!placement||placement.error?btn('retry-filter',placement?'Retry save':'Save to PoE2','refresh','solid'):'');
   el.innerHTML=heading('Loot filter',actions,'Preview only. Choose Save to PoE2 to write this filter. All drops stay visible.')+
     (placement?fileStatus({filter:placement}):'<p class="notice">Preview only. Save when ready.</p>')+`
     <div class="filter-controls">${selector('focus','Weapon focus')}${selector('stage','Progression')}</div>
     <section class="ref goal">
       <div class="block-head">${icon('filter')}<h3>${esc(resolved)}</h3></div>
       <ul class="priorities">${result.priorities.map(lootPriority).join('')}</ul>
       ${result.warnings.map(t=>`<p class="hint">${esc(t)}</p>`).join('')}
       <details class="filter-code"><summary>Preview ${esc(result.filename)}</summary><pre>${esc(result.content)}</pre></details>
     </section>
     <section class="ref install"><h3>Use in Path of Exile 2</h3>
     <p>${placement?.error?'Download the file and place it in the folder opened by the in-game filter button. ':''}Open <b>Options → Game → Item Filter</b>. Refresh the list and select <b>${esc((placement?.filename||result.filename).replace(/\.filter$/i,''))}</b>.</p></section>`;
   if(current)document.getElementById(current)?.focus({preventScroll:true});
 }catch(error){
   if(valid())el.innerHTML=`<div class="notice failure" role="alert">${esc(error.message)}</div>${btn('retry-filter','Try again','hist')}`;
 }finally{
   if(valid())el.removeAttribute('aria-busy');
 }
}
let filterRequest=0;
function historyView(b) {
 return `${heading('History',b.history.length?btn('restore','Undo last edit','hist','',b.history[0].id):'','Restore an earlier build edit here. Compare previous passive plans in Passive tree.')}
 ${b.character?planSummary(b,true):''}
 ${b.history.length?b.history.map(h=>`<section class="ref"><div class="flex"><strong>${esc(h.reason)}</strong><small>${date(h.date)}</small></div>
 <p>${h.changed.map(k=>esc(fields[k]||k)).join(' · ')}</p>
 ${h.sourceNames.length?`<p class="hint">From ${esc(h.sourceNames.join(', '))}</p>`:''}
 <details><summary>Before this edit</summary>${rows(h.snapshot)}${btn('restore','Restore this version','hist','',h.id)}</details></section>`).join(''):`<div class="empty">${icon('hist',28)}<h3>No edits yet</h3><p>Your last 60 edits will appear here.</p></div>`}`;
}
async function showCodex(){
 dialog('Codex CLI', '<p id="cli-check" class="hint">Checking the local installation and login…</p>');
 const here=$('#cli-check');
 try{
  const s=await api('codex-status');
  if(!here.isConnected)return;
  const messages=[];
  if(!s.installed)messages.push('Install the Codex CLI and sign in with codex login.');
  else {
    if(!s.signedIn)messages.push('Sign in using codex login under your Windows account.');
    if(!s.supported)messages.push('Update the Codex CLI to use structured output and search.');
    if(s.restricted)messages.push('This process is running with network access disabled. Open the desktop application from your regular Windows session.');
    if(s.advisory)messages.push('Windows reported a local state or temporary file access error. Check that Codex starts under this Windows account.');
  }
  here.outerHTML='<div class="choices">'+rows({Installation:s.installed?'codex-cli '+s.version:'Unavailable',Login:s.signedIn?'Signed in':'Unconfirmed',Capabilities:s.supported?'Structured reviews supported':'Unconfirmed',Network:s.restricted?'Restricted by host':'No host restriction reported'})+'</div>'+
    messages.map(t=>'<p class="character-warning">'+esc(t)+'</p>').join('')+
    '<p class="hint">Installation and login checks use no model calls. Improve my build uses Codex with your setup, rotation, goal and discoveries. Choose how to apply passives and save files in Settings.</p><div class="actions">'+btn('close','Close','','plain')+btn('codex-status','Recheck','refresh')+
    (build()?.character&&s.signedIn&&s.supported&&!s.restricted?btn('cli-review','Improve my build','spark','solid'):'')+'</div>';
 }catch(e){if(here.isConnected)here.textContent=e.message}
}

async function mountTree(b,external=null){
 const container=$('#tree-root');
 if(!container)return;
 const request={id:b.id,version:state.version};
 try{
   const view=await api('tree',request);
   if(!container.isConnected)return;
   if(checks.busy){$('#tree-panel').innerHTML='<div class="notice">Finish the current request before editing passives.</div>';return}
   if(view.warning)view.graph.warnings.push(view.warning);
   if(external){
     view.proposal={ids:external.ids,label:'Imported planner · '+external.name};
     view.graph.warnings.push(...external.warnings,'Imported comparison uses the planner’s passives only. Exported gems, gear and weapon sets come from this character.');
   }
   const panel=$('#tree-panel');
   await window.showPassiveTree(panel,{build:b,api,...view,autoExport:prefs().autoExport,external:Boolean(external),
    save:async (ids,fromReview)=>{
      const settings=exportSettings(b.id);
      const r=fromReview?await api('action',{...request,op:'applyTreePicks',settings}):
        await api('save-tree',{...request,ids,settings});
      const updated=r.state.builds.find(item=>item.id===b.id);
      rememberFiles(updated,r.files);
      if(r.state.version>=state.version)state=r.state;
      request.version=r.state.version;
      if(fromReview&&!r.files)throw new Error(r.planUpdate?.message||'Check the latest review before applying it.');
      if(panel.isConnected){
        if(Object.values(r.files).some(f=>f.error))notify('Plan saved. Check the file placement warning.');
      }
      return r.files;
    },
    afterSave:()=>{if(panel.isConnected&&$('#tree-receipt'))$('#tree-receipt').innerHTML=treeReceipt(build())},
    exportPlan:ids=>exportPlanner(ids)
   });
   if(panel.isConnected&&$('#tree-receipt'))$('#tree-receipt').innerHTML=treeReceipt(b);
 }catch(e){
   if(container.isConnected)$('#tree-panel').innerHTML='<p class="notice failure">'+esc(e.message)+'</p>';
 }
}

async function exportPlanner(ids){
 const b=build();
 if(!b?.character)throw new Error('Import your character from PoB2 first.');
 const meta={id:b.id,version:state.version,ids};
 const target=/eviscerate/i.test(b.goal);
 dialog('PoE2 planner file', '<p class="hint">Preview your selection. Save to PoE2 writes a new file or reuses an identical one.</p>'+
    (target?`<label class="flex planner-option"><input id="plan-goal" type="checkbox" ${prefs().goalGem?'checked':''}> Include Eviscerate from level 41</label>`:'')+
    '<div id="plan-body" aria-live="polite"></div>',true);
 const host=$('#plan-body');
 let revision=0;
 async function refresh(install=false){
   const seq=++revision;
   const body={...meta,goal:!!$('#plan-goal')?.checked,autoInstall:install};
   host.textContent='Matching passive and gem IDs in Path of Building 2…';
   try{
    const p=await api('planner',body);
    if(!host.isConnected||revision!==seq)return;
    if(!ids&&p.placement){
      rememberFiles(b,{planner:p.placement});
      const status=$('.plan-summary .file-status');
      if(status)status.outerHTML=fileStatus(receiptFor(b));
    }
    host.innerHTML=(p.placement?fileStatus({planner:p.placement}):'')+
      '<section class="ref planner-result"><h3>'+esc(p.summary)+'</h3>'+
      '<details><summary>Inspect planner JSON</summary><pre>'+esc(p.content)+'</pre></details></section>'+
      (p.placement?.error?'<p>Save the download to <b>Documents / My Games / Path of Exile 2 / BuildPlanner</b>.</p>':'')+
      '<div class="actions wrap">'+btn('plan-download','Download .build','export')+(!p.placement||p.placement.error?btn('plan-retry',p.placement?'Retry save':'Save to PoE2','export'):'')+btn('close','Done','check','solid')+'</div>';
    $('[data-act=plan-download]').onclick=()=>saveFile(p.filename,p.content,'application/octet-stream');
    if(!p.placement||p.placement.error)$('[data-act=plan-retry]').onclick=()=>refresh(true);
   }catch(e){if(host.isConnected&&revision===seq)host.textContent=e.message}
 }
 if(target)$('#plan-goal').onchange=()=>refresh();
 await refresh();
}

function importPlanner(){
 const b=build();
 dialog('Compare an in-game build','<p>Choose a .build file from PoE2. This previews the passive differences. Your gems, equipment and weapon set assignments stay as they are.</p>'+
 '<label class="field">PoE2 Build Planner file<input id="native-build" type="file" accept=".build,application/json"></label>'+
 '<label class="field">Target level<input id="native-lvl" type="number" min="1" max="100" value="'+esc(b.level||100)+'"></label>'+
 '<div id="native-result"></div><div class="actions">'+btn('close','Cancel','','plain')+btn('read-native','Compare passives','tree','solid')+'</div>');
 $('[data-act=read-native]').onclick=async e=>{
  const button=e.currentTarget;
  try{
    const f=$('#native-build').files[0];
    if(!f||f.size>2*1024*1024)throw new Error('Choose a .build file up to 2 MiB.');
    const level=Number($('#native-lvl').value);
    if(!Number.isInteger(level)||level<1||level>100)throw new Error('Choose a target level from 1 to 100.');
    button.disabled=true;
    const parsed=await api('read-planner',{id:b.id,version:state.version,text:await f.text(),level});
    if(!button.isConnected)return;
    if(parsed.partial)throw new Error('Some planned nodes are missing in this version. Check your PoB2 patch before comparing.');
    modal.close();await mountTree(b,parsed);
  }catch(e){notify(e.message);button.disabled=false}
 };
}

function main(installFilter=false){
 $('.frame').classList.toggle('tree-page',section==='tree');
 syncPanes();
 const b=build();
 if(state.recoveryRequired){
   $('#main').innerHTML='<section class="ref"><h2>Recover your library</h2><p>Your main save could not be read. Review the previous copy before restoring it. Sync is paused.</p>'+btn('backup','Review backup','hist','solid')+'</section>';
   return;
 }
 if(!b){$('#main').innerHTML=`<div class="empty"><h1>Start a build</h1>${btn("backup","Restore last save","hist")}${btn('new','New build','plus','solid')} ${btn('archive-list','Restore from archive','archive')}</div>`;return}
 const tabs=[['overview','Overview','grid'],['discoveries','Results','search'],...(b.character?[['tree','Passive tree','tree'],['compare','Compare','flow']]:[])];
 const tools=[['equipment','Compare gear','shield'],...(canFilter(b)?[['filter','Loot filter','filter']]:[]),['sources','Sources','book'],['history','History','hist']];
 const tool=tools.find(([id])=>id===section);
 const extra='<details class="tool-menu"><summary>'+esc(tool?.[1]||'More')+'</summary><div>'+tools.map(([id,label,ic])=>btn('tab',label,ic,id===section?'current':'',id)).join('')+'</div></details>';
 const progress=checks.progress();
 const pasted=section==='compare'&&$('#gear-paste')?.value.trim();
 const pendingItem=pasted?{text:pasted,slot:$('#gear-slot').selectedOptions[0].dataset.slot}:null;
 const views={overview,tree:()=>`<div id="tree-root"><div id="tree-panel"><p class="hint">Reading your local PoB2 tree.</p></div></div>`,
  compare:()=>heading('Compare build',btn('tab','Compare gear','shield','','equipment'),'Free on this PC. PoB2 tests a copy. Your files stay unchanged.')+'<div id="comparison"></div>',
  equipment,discoveries:b=>discoveries(b,{...progress,savedMode,preferences:prefs(),files:receiptFor(b),plan:planSummary(b)}),
  sources,filter:()=>'<div id="loot-preview"><p class="hint">Preparing filter.</p></div>',history:historyView};
 $('#main').innerHTML=`<header class="banner">
 <div class="intro"><div class="caption">${esc(b.game)}${b.patch?' / '+esc(b.patch):''}</div>
 <h1>${esc(b.name)}</h1><div class="identity">${b.level?`<b>Level ${esc(b.level)}</b>`:''}${b.className?`<span>${esc(b.className)}</span>`:''}</div></div>
 <div class="flex build-tools">${btn('edit','Edit build','edit')}${btn('options','','dots','ghost','','More build actions')}${progress.busy&&section!=='discoveries'?btn('stop','Stop search','stop'):''}</div></header>
 <nav class="tabs" aria-label="Build sections">${tabs.map(([id,label,ic])=>`<button type="button" data-act="tab" data-value="${id}" ${section===id?'aria-current="page"':''} class="${section===id?'current':''}">${icon(ic,16)}${label}</button>`).join('')}${extra}</nav>
 <div class="canvas">${views[section](b)}</div>`;
 syncPanes();
 if(section==='discoveries'){
   const panel=$('[data-rotation]');
   if(panel)mountRotation(panel,b,panel.dataset.rotation==='review'?b.research?.pob:b.news?.pob);
 }
 if(section==='compare')void mountComparison($('#comparison'),api,{id:b.id,version:state.version},gearTarget?{slot:gearTarget.target.slot,text:pendingItem?.text||'',target:gearTarget}:pendingItem);
 if(section==='equipment')bindEquipment($('.canvas'),b,b.preferences,options=>act('configure',{options}).catch(e=>notify(e.message)));
 if($('#gear-build'))$('#gear-build').onclick=()=>$('.tabs [data-value="compare"]').click();
 if(section==='tree')void mountTree(b);
 if(section==='filter'&&canFilter(b))void loadFilter(installFilter);
}

function render(reset=false){
 sidebar();main();syncPanes();
 if(reset)$('#main').scrollTop=0;
}
function dialog(title,body,large=false){
 modal.className=large?'large':'';
 modal.innerHTML=`<header class="bar"><h2 id="dialog-title">${esc(title)}</h2>${btn('close','','close','ghost','','Close')}</header>${body}<div id="error" role="alert" hidden></div>`;
 if(!modal.open)modal.showModal();
 modal.scrollTop=0;
}
const formEnd=label=>`<div class="actions">${btn('close','Cancel','','plain')}<button class="solid">${esc(label)}</button></div></form>`;
function input(key,label,value='',limit=100,required=false,area=0){
 const common=`name="${key}" maxlength="${limit}" ${required?'required':''}`;
 return `<label class="field">${esc(label)}${area?`<textarea ${common} rows="${area}">${esc(value)}</textarea>`:`<input ${common} value="${esc(value)}" ${key==='level'?'inputmode="numeric" pattern="[1-9][0-9]{0,3}"':''}>`}</label>`;
}
function editor(create,key){
 const b=create?{}:build();
 const cols=(a,b)=>`<div class="cols">${a}${b}</div>`;
 dialog(create?'New build':'Edit build',`<form id="editor" data-new="${create}">${input('name','Build name',b.name,100,true)}
 <input type="hidden" name="game" value="Path of Exile 2">
 ${cols(input('patch','Patch / league',b.patch,80),input('level','Level',b.level,4))}
 ${input('className','Class / spec',b.className,12000)}
 ${input('goal','Goal',b.goal,12000,false,2)}
 ${create?'<p class="hint">Once saved, add skills and gear or import another player’s setup under Sources.</p>':
 ['skills','gear','rotation','passives','notes'].map(k=>input(k,fields[k],b[k],12000,false,k==='rotation'?2:3)).join('')}
 ${formEnd(create?'Create build':'Save build')}`,true);
 if(key) $('#editor [name="'+key+'"]')?.focus();
}
function addSource(){
 dialog('Add a source',`<form id="source">
 <p class="hint">Paste a player’s build, a tip or a Path of Building 2 export. Links are bookmarks. Include the actual text for analysis.</p>
 ${input('title','Player or source name','',120,true)}
 ${input('link','Source link (optional)','',2048)}
 <label class="field">Build or tip<textarea required name="text" maxlength="600000" rows="6" placeholder="Skills: …&#10;Gear: …&#10;Rotation: …&#10;Notes: …"></textarea></label>
 <div class="flex wrap">${btn('load-source','Open XML or text file','import')}<input type="file" id="raw-file" accept=".xml,.txt" hidden>${btn('example','Try an example','','plain accent')}</div>
 <div id="preview"></div><div class="actions">${btn('close','Cancel','','plain')}<button class="solid" id="inspect">Preview source</button></div></form>`,true);
}
let pendingSource;
async function inspect(form) {
 const data=Object.fromEntries(new FormData(form));
 const r=await api('preview',{game:build().game,text:data.text});
 if(!form.isConnected || data.text!==form.elements.text.value)return;
 pendingSource=data;
 $('#preview').innerHTML=`<div class="ref"><strong>${kinds[r.kind]}</strong><p>${esc(r.summary)}</p>${rows(r.fields)}
 ${r.warnings.map(w=>`<p class="hint">${esc(w)}</p>`).join('')}</div>
 ${Object.keys(r.fields).length?`<label class="flex"><input type="checkbox" id="fork"> Create a separate build from these fields</label>`:''}`;
 $('#inspect').textContent='Save source';$('#preview').scrollIntoView({block:'nearest'});
}
const characterAPI=(op,options={})=>api('characters',{op,...options});
async function reviewCharacter(){
 if(!build()?.character)throw new Error('Choose an imported character first.');
 await checks.review();
}

function showCharacters(target){
 return openCharacters({
   $,modal,dialog,notify,characterAPI,state,active,onReview:reviewCharacter,
   onSaved(result){state=result.state;choose(result.id);render(true)}
 },target);
}

function confirmAction(title,text,label,fn){
 dialog(title,`<p>${esc(text)}</p><div class="actions">${btn('close','Cancel','','plain')}<button type="button" id="confirm" class="solid">${esc(label)}</button></div>`);
 $('#confirm').onclick=async e=>{e.target.disabled=true;try{await fn();modal.close()}catch(err){e.target.disabled=false;notify(err.message)}};
}
function saveFile(filename,data,type) {
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=filename;
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
}
function download(json) {
 const b=build(),profile=Object.fromEntries(['name','game','patch',...Object.keys(fields)].map(k=>[k,b[k]]));
 const name=b.name.replace(/[^a-z0-9_-]+/gi,'-')||'Build';
 if(json)saveFile(name+'.json',JSON.stringify({format:'buildsmith-1',build:profile,sources:b.sources.map(({title,text,link})=>({title,text,link}))},null,2),'application/json');
 else saveFile(name+'.txt',[b.name,[b.game,b.patch].filter(Boolean).join(' · '),...Object.entries(fields).map(([k,v])=>v+'\n'+(b[k]||'—')),'Sources',...b.sources.map(s=>[s.title,s.link,s.summary].filter(Boolean).join('\n'))].join('\n\n'),'text/plain');
 modal.close();
}

async function action(a,v) {
 if(['research','retry','review-character','explore-news','cli-review'].includes(a)&&state?.preferences?.cloud===false)throw new Error('Live searches are off. Enable Codex in Settings.');
 if(state?.recoveryRequired&&!['backup','close','help','toggle-library','close-panes'].includes(a))throw new Error('Review the backup first.');
 if(a==='stop'){checks.stop();return}
 if(a==='close'){modal.close();return}
 if(checks.busy&&!['tab','download-filter','retry-filter','toggle-library','close-panes'].includes(a))throw new Error('Finish or stop the current request first.');
 if(libraryOpen&&a!=='close-panes')closePanes();
 const b=build();
 async function update(op,data,msg,reset=false){
   await act(op,data);modal.close();render(reset);if(msg)notify(msg);
 }
 switch(a){
  case 'settings':case 'setup':{
    if(!b)throw new Error('Choose a build first.');
    const tools={dialog,modal,save:async data=>{
      try{
        await act('configure',data);
        if(!data.setup)restoredPause=false;
        syncLabel=restoredPause?'PoB2 sync paused':prefs().sync?'PoB2 sync on':'PoB2 sync off';
        modal.close();render();notify(data.setup?'Goal saved.':'Settings saved.');
      }catch(error){notify(error.message)}
    }};
    if(a==='settings')openSettings(b,prefs(),tools);else openSetup(b,tools);
    break;
  }
  case 'backup':
    if(state.builds.some(x=>window.hasTreeDraft?.(x.id)))throw new Error('Save or discard unsaved tree edits first.');
    await showRecovery({version:state.version,api,dialog,modal,notify,restore:async token=>{
      const result=await act('restoreBackup',{token});
      restoredPause=true;syncLabel='PoB2 sync paused';
      choose(result.id);fileReceipts.clear();modal.close();render(true);notify('Library restored. Sync paused until you save Settings or restart. Game files unchanged.');
    }});break;
  case 'log-trial':openExperiment(b,v,{dialog,modal,act,render,notify});break;
  case 'toggle-library':libraryOpen=true;syncPanes();$('#side [data-act=close-panes]')?.focus();break;
  case 'close-panes':closePanes(true);break;
  case 'apply-picks':case 'undo-picks':{
    if(keepDraft())throw new Error('Save or discard your edits in Passive tree first.');
    const result=await act(a==='apply-picks'?'applyTreePicks':'undoTreePicks',{settings:exportSettings(b.id)});
    render();notify(result.planUpdate.message);break;
  }
  case 'view-idea':{
    const idea=document.querySelectorAll('.canvas article.idea')[Number(v)];
    if(!idea)break;
    for(let parent=idea.closest('details');parent;parent=parent.parentElement.closest('details'))parent.open=true;
    idea.focus({preventScroll:true});
    idea.scrollIntoView({block:'center'});
    break;
  }
  case 'explore-news':
    await checks.news(v);break;
  case 'experiment':
    if(keepDraft())throw new Error('Save or discard your edits in Passive tree first.');
    await act('experiment');section='discoveries';render(true);notify('Experimental copy created. Your original build is unchanged.');break;
  case 'apply-idea':{
    if(keepDraft())throw new Error('Save or discard your edits in Passive tree first.');
    const index=Number(v);
    confirmAction('Apply to plan?',`Add compatible passives from “${b.news.ideas[index].title}” to your saved plan${prefs().autoExport?' and save both PoE2 files':' without writing game files'}. Equipment, skills and imported passives stay unchanged.`,'Apply to plan',async()=>{
      const result=await act('applyIdea',{index,date:b.news.date,settings:exportSettings(b.id)});
      modal.close();render();$('#idea-receipt')?.focus();notify(result.planUpdate.message);
    });
    break;
  }
  case 'defer-idea':await update('deferIdea',{index:Number(v),date:b.news.date},'Saved for later.');break;
  case 'forget-future':
    confirmAction('Stop tracking this technique?','This removes the reminder. Your earlier research stays in Previous discoveries.','Stop tracking',
      ()=>update('forgetFuture',{date:v},'Removed the reminder.'));
    break;
  case 'save-idea':await update('saveIdea',{index:Number(v),date:b.news.date},'Saved the idea and sources to Notes. Undo it in History.');break;
  case 'codex-status':await showCodex();break;
  case 'updates':await updates.open();break;
  case 'recheck-update':await updates.refresh();break;
  case 'download-update':await updates.download();break;
  case 'install-update':await updates.install();break;
  case 'cli-review':modal.close();await reviewCharacter();break;
  case 'planner':await exportPlanner();break;
  case 'import-plan':importPlanner();break;
  case 'characters':await showCharacters();break;
  case 'refresh-character':await showCharacters(b.character);break;
  case 'review-character':await reviewCharacter();break;
  case 'select':if(v!==active){choose(v);render(true)}break;
  case 'new':editor(true);break;
  case 'edit':editor(false,v);break;
  case 'saved-check':
    savedMode=v;checks.reset();main();$('#main').scrollTop=0;break;
  case 'target-item':
    gearTarget=b.research?.pob?.tests[Number(v)];
    section='compare';main();$('#main').scrollTop=0;break;
  case 'tab':
    if(v==='filter'&&!canFilter(b))return;
    if(v===section){$('.tool-menu')?.removeAttribute('open');return}
    $('#toast').hidden=true;
    section=v;savedMode='';gearTarget=null;main();
    ($('.tool-menu .current')?$('.tool-menu summary'):$('.tabs .current'))?.focus({preventScroll:true});
    if(matchMedia('(min-width:791px)').matches)$('#main').scrollTop=0;
    else $('.tabs')?.scrollIntoView({block:'start'});
    break;
  case 'research':await checks.research();break;
  case 'proposeStarter':
    await update('proposeStarter');document.querySelector('.proposal')?.closest('details')?.setAttribute('open','');break;
  case 'retry':await checks.retry();break;
  case 'retry-filter':await loadFilter();break;
  case 'download-filter':
    if(!filterPreview||section!=='filter'||!canFilter(b))throw new Error('Wait for the preview to finish.');
    saveFile(filterPreview.filename,filterPreview.content,'text/plain');
    break;
  case 'duplicate':await update('duplicate',{},'Copy created.',true);break;
  case 'options':dialog('Manage build',`<div class="choices">${btn('edit','Edit build','edit')+btn('duplicate','Duplicate build','copy')}${btn('export','Export build','export')}${btn('archive','Move to archive','archive')}</div>`);break;
  case 'archive':await update('archive',{},'Moved to archive.',true);break;
  case 'archive-list':dialog('Archived builds',`<div class="choices">${state.builds.filter(i=>i.archived).map(i=>btn('unarchive','Restore '+i.name,'hist','',i.id)).join('')||'<p class="hint">No archived builds.</p>'}</div>`);break;
  case 'unarchive':await update('archive',{id:v},'Build restored.',true);break;
  case 'restore':confirmAction('Restore this version?','The current version will remain available in History. Your sources will stay in place.','Restore',()=>update('restore',{revision:v},'Version restored.'));break;
  case 'add-source':pendingSource=null;addSource();break;
  case 'load-source':$('#raw-file').click();break;
  case 'example':{
    const e=$('#source').elements;e.title.value='Practice setup · example';e.link.value='';
    e.text.value='Level: '+(Math.min(9999,(Number(b.level)||1)+1))+'\nNotes: Record one boss attempt before changing gear. Repeat it with the new setup.';
    pendingSource=null;await inspect($('#source'));break;
  }
  case 'remove-source':confirmAction('Remove this source?','This removes the original text from the source list. Previous edits and conversation excerpts will remain.','Remove',()=>update('removeSource',{sourceId:v},'Source removed.'));break;
  case 'copy-text':await navigator.clipboard.writeText(b.sources.find(s=>s.id===v).text);notify('Copied original source.');break;
  case 'compare':case 'copy':case 'tip':
  {
    await act('sourceAction',{kind:a,sourceIds:[v]});
    const current=build(),result=current.messages.at(-1);
    render();
    dialog(a==='compare'?'Compare with my build':'Review changes',
      '<p class="preserve">'+esc(result.content)+'</p>'+result.checks.map(c=>'<p class="hint">'+esc(c)+'</p>').join('')+proposal(result,current),true);
    break;
  }
  case 'dismiss':await update('dismiss',{messageId:v});break;
  case 'apply':await update('apply',{messageId:v,fields:[...document.querySelectorAll('#p-'+v+' input:checked')].map(e=>e.value)},'Changes applied. See History to undo.');break;
  case 'export':dialog('Export build',`<p class="hint">JSON includes current fields and original sources for reimport. The text summary is easy to read and share. Neither includes version history.</p><div class="choices">${btn('json','Buildsmith backup (.json)','export')}${btn('txt','Readable summary (.txt)','file')}</div>`);break;
  case 'json':case 'txt':download(a==='json');break;
  case 'import':$('#import').click();break;
  case 'help':dialog('How to use Buildsmith',`<h3>1. Start with your character</h3>
 <p>Import a character in Path of Building 2. Buildsmith checks PoB2’s last character response and linked XML saves every few seconds. For the first import of a saved build, choose My characters. If you edit the setup, use Refresh to compare it before syncing. Reviews use the imported setup and your goal. Duplicate a build to experiment separately.</p>
 <h3>2. Improve my build</h3><p>Codex checks current player builds, ranks upgrades and previews compatible passives. You can enable automatic changes in Settings. Review the changes or undo them in Results. Find player builds runs a separate advice-only search.</p>
 <h3>3. Compare and adapt</h3><p>Use Save tip to notes to review a player’s advice before adding it. Sources also accepts Path of Building 2 exports and labeled text. Select a source to compare or copy specific fields. History lets you undo a change.</p>
 <h3>4. Save game files</h3><p>Preview the planner or loot filter, then save the file you want. Settings can save both when your plan changes. Choose each saved version inside PoE2.</p>
 <h3>5. Explore game news</h3><p>Choose What changed? for patch impact or What am I missing? for new player strategies. Expand the evidence to check sources or create an experimental copy. Apply to plan adds compatible passives. Undo restores the prior plan. Save files separately unless automatic saving is on.</p>
 <p class="hint">Buildsmith stores planning notes. PoB2 estimates damage locally. Check timing and requirements in game.</p>
 <p class="hint">This product isn't affiliated with or endorsed by Grinding Gear Games in any way.</p>`);break;
 }
}
document.addEventListener('click',e=>{
 if(!e.target.closest('.tool-menu'))$('.tool-menu')?.removeAttribute('open');
 const t=e.target.closest('button[data-act]');
 if(t)action(t.dataset.act,t.dataset.value).catch(err=>notify(err.message));
});
document.addEventListener('input',e=>{
 if(e.target.form?.id==='source' && ['text','link','title'].includes(e.target.name)){
  pendingSource=null;$('#preview').innerHTML='';$('#inspect').textContent='Preview source';
 }

});
document.addEventListener('change',async e=>{
 try{
  const t=e.target;
  if(t.dataset.setting){
    const options={focus:$('#filter-focus').value,stage:$('#filter-stage').value};
    await act('configure',{options});
    await loadFilter(false);return;
  }
  if(!['import','raw-file'].includes(t.id)||!t.files?.length)return;
  const f=t.files[0];t.value='';
  if(f.size>(t.id==='import'?34*1024*1024:2400000))throw new Error('File too large.');
  const text=await f.text();
  if(t.id==='import'){
    let file;try{file=JSON.parse(text)}catch{throw new Error('Choose a valid Buildsmith JSON backup.')}
    await act('import',{file});render(true);notify('Imported as a new build.');
  }else{
    if(text.length>600000)throw new Error('The source exceeds 600,000 characters.');
    const elements=$('#source').elements;elements.text.value=text;
    if(!elements.title.value)elements.title.value=f.name.slice(0,120);
    pendingSource=null;$('#preview').innerHTML='';$('#inspect').textContent='Preview source';await inspect($('#source'));
  }
 }catch(err){notify(err.message)}
});
document.addEventListener('submit',async e=>{
 e.preventDefault();const f=e.target;
 try{
  if(f.id==='editor'){
    const data=Object.fromEntries(new FormData(f));
    const create=f.dataset.new==='true';await act(create?'new':'edit',{build:data});modal.close();render(create);notify('Build saved.');
  }
  if(f.id==='source'){
    if(!pendingSource)return await inspect(f);
    const asNew=!!$('#fork')?.checked;
    await act('source',{source:pendingSource,asNew});pendingSource=null;modal.close();
    section=asNew?'overview':'sources';render(asNew);
    notify(asNew?'Created a separate build.':'Source saved.');
  }
 }catch(err){notify(err.message)}
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!modal.open&&$('.drawer-open')){e.preventDefault();closePanes(true);return}
});
let restoredPause=false,syncing=false,syncLabel='Checking PoB2…';
async function syncPoB(first=false){
 if(restoredPause)return;
 if(!state||state.recoveryRequired||!prefs().sync){syncLabel='PoB2 sync off';return}
 if(syncing||checks.busy||modal.open||section==='tree'||section==='equipment'||section==='compare'||keepDraft())return;
 syncing=true;
 try{
   const version=state.version;
   const result=await characterAPI('sync',{version});
   syncLabel=result.conflicts?'PoB2 · Review changes':result.skipped?'PoB2 · Check linked saves':'PoB2 sync on';
   if(result.updated && result.state.version>state.version){
     state=result.state;
     if(first||!build())choose(result.id);
     if(!first){
       render(false);
       notify('Synced '+result.updated+' '+(result.updated===1?'build':'builds')+' from PoB2. Previous changes are in History.');
     }
   }
 }catch(e){
   syncLabel='PoB2 sync paused';
   if(first||/changed|reload/i.test(e.message))notify(e.message);
 }finally{
   if($('#sync-status'))$('#sync-status').textContent=syncLabel;
   syncing=false;
 }
}
(async()=>{
 try {
   state=await api('state');
   await syncPoB(true);
   if(!build())choose(state.builds.filter(b=>!b.archived).sort((a,b)=>b.updated.localeCompare(a.updated))[0]?.id);
   render(true);
   void updates.poll();
   setInterval(updates.poll,6*60*60*1000);
   setInterval(()=>syncPoB(),4000);
   window.addEventListener('focus',()=>syncPoB());
 }catch(e){notify(e.message)}
})();
