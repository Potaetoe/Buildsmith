import {btn,date,esc,fields} from './views.js';

const labels={better:'Helped',worse:'Made things worse',same:'No change',failed:'Could not use it'};
const words=text=>' '+String(text||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' ';
const lines=text=>String(text||'').split('\n').map(s=>s.trim()).filter(Boolean);

function savedTips(b){
  const seen=new Set(),tips=[];
  (b.discoveries||[]).forEach((record,i)=>{
    if(record.superseded||!record.current)return;
    record.ideas.forEach((tip,j)=>{
      if(tip.applicability!=='now'||seen.has(tip.change))return;
      seen.add(tip.change);
      if(b.futureTechniques?.some(t=>t.date===record.date)||b.experiments?.some(t=>t.linked&&t.change===tip.change))return;
      tips.push({...tip,ref:'saved:'+i+':'+j});
    });
  });
  return tips;
}

// Compare only visible fields. The import does not tell us which skills a player actually uses.
export function localChecks(b,focus='all'){
  const current=b.character?.fields||b;
  const checks=[];
  const add=(area,message)=>checks.push({area,message});
  const refresh=b.character&&b.history?.find(h=>h.reason==='Refreshed from Path of Building 2');
  if(!b.goal?.trim())add('goal','Choose a goal to help guide your next upgrade.');
  if(!current.skills?.trim())add('skills','No skills listed. Check your skill import before testing a new combo.');
  if(!current.gear?.trim())add('gear','No gear listed. Check your equipment import first.');
  // Item modifiers alone omit tree bonuses, penalties and conditional effects.
  const totals=b.character?.pobTotals||lines(current.gear).find(s=>s.startsWith('PoB totals (saved configuration) - '));
  const low=totals?.match(/\b(?:Cold|Fire|Lightning|Chaos) Resist -\d+(?:\.\d+)?%/g);
  if(low)add('gear','Saved PoB2 totals · '+low.join(', ')+'. Check your in-game values before changing gear.');
  const ready=b.futureTechniques?.find(t=>t.missing?.length===0);
  if(ready)add('tips',ready.title+' is ready for a fresh check in Discoveries.');
  for(const tip of savedTips(b))checks.push({area:'tips',message:'Saved idea · '+tip.change,ref:tip.ref});
  if(refresh){
    const changes=refresh.changed.map(k=>fields[k]||k);
    add('changes','Last PoB2 refresh · '+changes.join(', ')+'. See History for the earlier setup.');
  }
  const rotation=words(b.rotation);
  if(current.skills?.trim()){
    const names=lines(current.skills).map(line=>line.replace(/^Main - /,'').split(/[+(\[]/)[0].trim());
    const missing=[...new Set(names.filter(name=>name&&!rotation.includes(words(name))))];
    if(!b.rotation?.trim())add('skills','Write down your skill order for packs and bosses so you can compare it with new tips.');
    else if(missing.length)add('skills','Skills not named in your rotation · '+missing.slice(0,5).join(', ')+(missing.length>5?' and '+(missing.length-5)+' more':'')+'. Check which ones you use.');
    else add('skills','Your rotation names all listed skill groups. Check the order and weapon sets in game.');
  }
  const gear=lines(current.gear).filter(line=>!line.startsWith('PoB totals'));
  if(gear.length){
    const previous=lines(refresh?.snapshot?.gear),changed=gear.filter(line=>!previous.includes(line));
    const slots=changed.map(line=>line.split(/ - | — /)[0]).filter(slot=>slot.length<40);
    if(refresh?.changed.includes('gear')&&slots.length)add('gear','New or changed gear lines · '+slots.slice(0,5).join(', ')+'.');
    else add('gear',gear.length+' equipment lines. Compare an item before swapping gear.');
  }
  const plan=b.treePlan;
  if(plan?.base&&plan.ids){
    const original=new Set(plan.base),target=new Set(plan.ids);
    const added=plan.ids.filter(id=>!original.has(id)).length;
    const removed=plan.base.filter(id=>!target.has(id)).length;
    if(added||removed)add('plan','Saved tree vs its starting point · '+added+' added, '+removed+' removed. Check points in game.');
  }
  for(const item of b.futureTechniques||[]){
    if(item.missing?.length)add('tips',item.title+' · Waiting for '+item.missing.join(', ')+'.');
  }
  if(focus!=='all')checks.sort((a,b)=>Number(b.area===focus)-Number(a.area===focus));
  return checks;
}

const logButton=(ref,label)=>btn('log-trial',label,'edit','',ref);
export const experimentButton=index=>logButton('idea:'+index,'Did this help?');

export function coach(b,focus='all'){
  const checks=localChecks(b,focus),trials=b.experiments||[];
  const row=check=>'<p>'+esc(check.message)+'</p>'+(check.ref?logButton(check.ref,'Did this help?'):'');
  const results=trials.map(t=>'<details><summary>'+esc(t.title)+' · '+esc(labels[t.outcome])+'</summary>'+
    '<p class="hint">'+esc([date(t.date),t.setup.level&&'Level '+t.setup.level,t.setup.patch].filter(Boolean).join(' · '))+'</p>'+
    [t.change,t.measure,t.notes].filter(Boolean).map(text=>'<p class="preserve">'+esc(text)+'</p>').join('')+
    logButton('edit:'+t.id,'Edit result')+'</details>').join('');
  return '<section class="ref"><div class="bar"><h3>Quick check</h3><small>On this PC · Free</small></div>'+
    row(checks[0])+(checks.length>1?'<details><summary>More checks ('+(checks.length-1)+')</summary>'+checks.slice(1).map(row).join('')+'</details>':'')+
    '<div class="bar">'+logButton('new','Log a test')+(trials.length?'<small>Last result · '+esc(labels[trials[0].outcome])+'</small>':'')+'</div>'+
    (results?'<details><summary>Test log ('+trials.length+')</summary>'+results+'</details>':'')+'</section>';
}

export function openExperiment(b,value,{dialog,modal,act,render,notify}){
  const [kind,i,j]=value.split(':');
  const prior=b.experiments?.find(t=>value==='edit:'+t.id);
  const idea=kind==='idea'?b.news?.ideas[i]:kind==='saved'?b.discoveries?.[i]?.ideas[j]:null;
  if(!prior&&!idea&&value!=='new')throw new Error('Choose a current tip or test.');
  const linked=prior?.linked||!!idea,source=prior||idea;
  dialog(prior?'Edit result':'Log a test','<form id="trial">'+
    (linked?'<h3>'+esc(source.title)+'</h3><p>'+esc(source.change)+'</p>':
      '<label class="field">What did you try?<input name="title" required maxlength="160" value="'+esc(prior?.title)+'" placeholder="Swapped a support gem"></label>')+
    (idea?.test?'<p class="hint">'+esc(idea.test)+'</p>':'')+
    '<label class="field">What happened?<select name="outcome" required><option value="">Choose a result</option>'+
    Object.entries(labels).map(([key,label])=>'<option value="'+key+'" '+(prior?.outcome===key?'selected':'')+'>'+label+'</option>').join('')+'</select></label>'+
    '<label class="field">Before and after (optional)<input name="measure" maxlength="120" value="'+esc(prior?.measure)+'" placeholder="Same boss, 45 seconds → 39 seconds"></label>'+
    '<label class="field">Notes (optional)<textarea name="notes" rows="2" maxlength="500">'+esc(prior?.notes)+'</textarea></label>'+
    '<p class="hint">'+(linked?'With sharing on, Codex can use the tip and result. Measurements and notes stay on this PC.':'Personal tests stay on this PC.')+'</p>'+
    '<div class="actions">'+(prior?'<button type="button" id="remove-trial">Delete result</button>':'')+
    btn('close','Cancel')+'<button type="submit" class="solid">Save result</button></div></form>');
  const form=modal.querySelector('#trial');
  async function save(data){
    if(form.inert)return;
    form.inert=true;
    try{
      await act('recordExperiment',{ref:value,...data});
      modal.close();
      render();
      notify(data.remove?'Result deleted.':'Saved in the test log on Overview.');
    }catch(e){form.inert=false;notify(e.message)}
  }
  form.onsubmit=e=>{e.preventDefault();void save(Object.fromEntries(new FormData(form)))};
  if(prior)form.querySelector('#remove-trial').onclick=e=>{
    const button=e.currentTarget;
    if(button.dataset.confirm)return void save({remove:true});
    button.dataset.confirm='yes';
    button.textContent='Confirm delete';
  };
}
