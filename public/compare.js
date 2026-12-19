import {esc} from './views.js';

const number=new Intl.NumberFormat('en',{maximumFractionDigits:3});
const value=n=>Number.isFinite(n)?number.format(n):'—';

export function comparisonResult({before,after,skill,warnings=[]}){
 const changed=[],same=[];
 for(const label of new Set([...Object.keys(before),...Object.keys(after)])){
   const a=before[label],b=after[label];
   const diff=Number.isFinite(a)&&Number.isFinite(b)?b-a:null;
   const delta=diff===null?'—':(diff>0?'+':'')+value(diff);
   const rows=value(a)===value(b)?same:changed;
   rows.push(`<tr><th scope="row">${esc(label)}</th><td>${value(a)}</td><td>${value(b)}</td><td>${delta}</td></tr>`);
 }
 const table=rows=>`<table><thead><tr><th>Stat</th><th>Before</th><th>After</th><th>Change</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
 const dps='Skill DPS',gain=before[dps]>0?(after[dps]/before[dps]-1)*100:0;
 const change=Math.abs(gain)>=0.05?' · '+(gain>0?'+':'')+gain.toFixed(1)+'% DPS':'';
 return `<h3>${esc(skill)}${change}</h3>
 ${warnings.map(w=>'<p class="character-warning">'+esc(w)+'</p>').join('')}
 ${changed.length?table(changed):'<p>No visible change in the stats PoB2 reported.</p>'}
 ${same.length?'<details><summary>Unchanged stats ('+same.length+')</summary>'+table(same)+'</details>':''}
 <p class="hint">PoB2 uses your saved settings. Damage is for the selected skill. Actual fights and your full rotation may differ.</p>`;
}

const options=rows=>rows.map(r=>`<option value="${esc(r.id)}">${esc(r.name)}${r.enabled===false?' (off)':''}</option>`).join('');
const tick=(id,label)=>`<label class="pref"><input type="checkbox" id="compare-${id}">${label}</label>`;

function controls({source,skills,slots,plan},groups){
 return `<div class="overview"><form class="ref"><fieldset>
 <label class="field">Measure damage for<select id="compare-main">${options(skills.filter(s=>s.enabled!==false))}</select></label>
 <h3>What would you like to try?</h3>
 ${slots.length?tick('gear','Swap an item'):''}
 <fieldset id="compare-gear-fields" hidden disabled>
 <label class="field">Replace<select id="compare-slot"><option value="">Choose a slot</option>${options(slots.map(id=>({id,name:id})))}</select></label>
 <label class="field">New item<textarea rows="4" id="compare-item" placeholder="Copy an item in PoE2 with Ctrl+C. Paste its English text here." spellcheck="false"></textarea></label>
 </fieldset>
 ${groups.length?tick('skill','Change a gem'):''}
 <fieldset id="compare-skill-fields" hidden disabled>
 <label class="field">Skill<select id="compare-group">${options(groups)}</select></label>
 <label class="field">Gem<select id="compare-gem"></select></label>
 <div class="filter-controls"><label class="field">Level<input id="compare-level" type="number" min="1" required></label>
 ${tick('enabled','Enabled')}</div>
 <p class="hint" id="compare-original"></p>
 </fieldset>
 ${plan?tick('plan','Use my saved passive plan'):'<p class="hint">Save a plan in Passive tree to test passive changes.</p>'}
 <button class="solid" id="compare-run" disabled>Calculate</button>
 <p class="hint">${esc(source)}</p>
 </fieldset></form>
 <section class="ref" id="compare-result" aria-live="polite"></section></div>`;
}

export function targetResult(test,result,changes){
 if(!test?.target)return '';
 if(changes.gear?.slot!==test.target.slot||changes.skill||changes.plan||result.skill!==test.skill)
   return '<p class="hint">Test only the target slot with the original skill to compare this recommendation.</p>';
 const labels={Lightning:'Lightning resist (%)',Cold:'Cold resist (%)',Fire:'Fire resist (%)',Chaos:'Chaos resist (%)',Life:'Life',Strength:'Strength',Dexterity:'Dexterity',Intelligence:'Intelligence'};
 const stat=Object.entries(labels).find(([name])=>test.target.line.includes(name))?.[1];
 if(!stat||!Number.isFinite(result.after[stat])||!(test.after[stat]>test.before[stat])||
   Object.keys(test.before).some(k=>test.before[k]!==result.before[k]))
   return '<p class="stale">The baseline or target could not be matched. Refresh the review first.</p>';
 const losses=Object.keys(result.before).filter(k=>k==='Mana cost'?result.after[k]>result.before[k]:result.after[k]<result.before[k]);
 const met=result.after[stat]>=test.after[stat];
 const title=!met?'Below target':losses.length||result.warnings.length?'Target reached · check trade-offs':'Target reached';
 return '<h3>'+title+'</h3><p>'+esc(stat)+' · Target '+value(test.after[stat])+' · Replacement '+value(result.after[stat])+'</p>'+
   losses.map(k=>'<p class="stale">'+esc(k)+' '+value(result.before[k])+' → '+value(result.after[k])+'</p>').join('');
}

function bind(root,data,run,pasted){
 const groups=data.skills.filter(s=>s.gems.length&&s.enabled!==false);
 root.innerHTML=controls(data,groups);
 if(pasted?.target)root.querySelector('form').insertAdjacentHTML('afterbegin','<h3>Test a replacement</h3><p>Target · '+esc(pasted.target.label)+'</p>');
 const form=root.querySelector('form'),find=id=>root.querySelector('#compare-'+id);
 const result=find('result'),main=find('main');
 if(!main.options.length)throw new Error('Enable a skill in your PoB2 save before comparing.');
 if([...main.options].some(o=>Number(o.value)===data.main))main.value=data.main;
 const group=()=>groups.find(s=>s.id===Number(find('group').value));
 const gem=()=>group().gems.find(g=>g.id===Number(find('gem').value));
 function selectGem(){
   const g=gem();
   find('level').value=g.level;
   find('enabled').checked=g.enabled;
   find('original').textContent='Saved gem · Level '+g.level+' · '+(g.enabled?'On':'Off');
 }
 function selectGroup(){
   find('gem').innerHTML=options(group().gems);
   selectGem();
 }
 if(groups.length){
   if(groups.some(s=>s.id===Number(main.value)))find('group').value=main.value;
   selectGroup();
 }
 if(pasted&&find('gear')){
   find('gear').checked=true;
   find('item').value=pasted.text;
   const normalize=s=>s.toLowerCase().replaceAll(' ','');
   const hint=({Weapon:'Weapon 1',Offhand:'Weapon 2',Helm:'Helmet',Ring:'Ring 1'})[pasted.slot]||pasted.slot;
   find('slot').value=data.slots.find(slot=>normalize(slot)===normalize(hint))||'';
 }
 function update(){
   for(const key of ['gear','skill']){
     const fields=find(key+'-fields');
     fields.hidden=fields.disabled=!find(key)?.checked;
   }
   const gear=find('gear')?.checked,skill=find('skill')?.checked;
   const plan=find('plan')?.checked;
   let hint='';
   if(!gear&&!skill&&!plan)hint='Pick one or more changes to see the effect on your build.';
   else if(gear&&(!find('slot').value||!find('item').value.trim()))hint='Choose a slot and paste an item.';
   else if(skill&&!gear&&!plan&&gem().level===find('level').valueAsNumber&&gem().enabled===find('enabled').checked)hint='Change the level or turn the gem on or off.';
   find('run').disabled=Boolean(hint);
   result.textContent=hint||'Select Calculate to see your build before and after.';
 }
 form.oninput=e=>{
   if(e.target===main&&groups.some(s=>s.id===Number(main.value))&&!find('skill')?.checked){
     find('group').value=main.value;
     selectGroup();
   }
   if(e.target===find('group'))selectGroup();
   if(e.target===find('gem'))selectGem();
   update();
 };
 form.onsubmit=async e=>{
   e.preventDefault();
   const fields=form.querySelector('fieldset');
   if(fields.disabled||find('run').disabled)return;
   const changes={main:Number(main.value)};
   if(find('gear')?.checked)changes.gear={slot:find('slot').value,text:find('item').value.trim()};
   if(find('skill')?.checked)changes.skill={group:group().id,gem:gem().id,level:find('level').valueAsNumber,enabled:find('enabled').checked};
   if(find('plan')?.checked)changes.plan=true;
   fields.disabled=true;
   result.innerHTML='<div class="progress"><span class="spinner"></span>Calculating in PoB2…</div>';
   try{
     const comparison=await run(changes);
     result.innerHTML=targetResult(pasted?.target,comparison,changes)+comparisonResult(comparison);
   }
   catch(error){result.innerHTML='<p class="failure notice">'+esc(error.message)+'</p>'}
   finally{fields.disabled=false}
   if(result.getBoundingClientRect().top>window.innerHeight-80)result.scrollIntoView({block:'start'});
 };
 update();
}

export async function mountComparison(root,api,request,pasted){
 root.innerHTML='<p class="hint">Reading your local PoB2 save…</p>';
 try{
   const data=await api('compare',request);
   if(root.isConnected)bind(root,data,changes=>api('compare',{...request,changes}),pasted);
 }catch(error){
   root.innerHTML='<div class="ref"><h3>Check your PoB2 save</h3><p>'+esc(error.message)+'</p><button type="button">Try again</button></div>';
   root.querySelector('button').onclick=()=>mountComparison(root,api,request,pasted);
 }
}
