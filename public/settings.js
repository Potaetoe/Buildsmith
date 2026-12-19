import {esc,btn,date} from './views.js';

export const defaults={sync:true,cloud:true,autoApply:false,autoExport:false,shareTrials:false};
const goals=['Finish the campaign','Survive more hits','Beat bosses faster','Clear packs faster','Improve my gear on a budget'];
const options=(entries,value)=>Object.entries(entries).map(([id,name])=>'<option value="'+id+'" '+(id===value?'selected':'')+'>'+name+'</option>').join('');

export function setupCard(b){
 if(b.setupComplete)return '';
 const sample=b.research?.origin==='starter'&&!b.character;
 const message=sample?'Explore a sample for free, or import a hero from Path of Building 2.':
   [b.character?.league,b.character?.modified&&'Source updated '+date(b.character.modified),b.goal||'Pick a goal before your first check.'].filter(Boolean).map(esc).join(' · ');
 return '<section class="ref welcome"><div><h3>'+(sample?'Start with a sample':'Is this your goal?')+'</h3><p>'+message+'</p></div><div class="flex wrap">'+
   (sample?btn('characters','Import my hero','people','solid'):'')+btn('setup',sample?'Try the sample':'Set my goal','target',sample?'':'solid')+'</div></section>';
}

export function openSetup(b,{dialog,modal,save}){
 dialog('Set my goal','<form id="setup-form"><p class="hint">'+esc([b.name,b.className,b.level&&'Level '+b.level,b.character?.league].filter(Boolean).join(' · '))+'</p>'+
   '<label class="field">Start with a goal<select name="preset"><option value="">My own goal</option>'+goals.map(g=>'<option>'+g+'</option>').join('')+'</select></label>'+
   '<label class="field">What do you want to do?<textarea name="goal" required rows="2" maxlength="12000">'+esc(b.goal)+'</textarea></label>'+
   '<label class="field">How do you fight? (optional)<textarea name="rotation" rows="5" maxlength="12000" placeholder="Packs: …&#10;Bosses: …">'+esc(b.rotation)+'</textarea></label>'+
   '<p class="hint">No AI is used to save. Live checks share these two fields with Codex. Leave out private details.</p>'+
   '<div class="actions">'+btn('close','Cancel')+'<button class="solid">Save goal</button></div></form>');
 const f=modal.querySelector('form');
 f.elements.preset.onchange=()=>{f.elements.goal.value=f.elements.preset.value||b.goal||'';f.elements.goal.focus()};
 f.onsubmit=e=>{e.preventDefault();save({options:{},setup:{goal:f.elements.goal.value,rotation:f.elements.rotation.value}})};
}

export function openSettings(b,p,{dialog,modal,save}){
 const tick=(name,label)=>'<label class="pref"><input type="checkbox" name="'+name+'" '+(p[name]?'checked':'')+'>'+label+'</label>';
 const select=(name,label,choices,fallback)=>'<label class="field">'+label+'<select name="'+name+'">'+options(choices,b.preferences?.[name]||fallback)+'</select></label>';
 dialog('Settings','<form id="preferences"><h3>On this PC</h3>'+
   tick('sync','Sync linked PoB2 saves and the latest character')+
   tick('cloud','Allow live Codex checks when I ask')+
   tick('shareTrials','Share results from saved tips with Codex')+
   '<p class="hint">Checks use your Codex allowance. Custom tests, notes and measurements stay on this PC.</p>'+
   tick('autoApply','Apply compatible passives after Improve my build')+
   tick('autoExport','Save planner and filter files when the plan changes')+
   '<p class="hint">Leave both off to preview first and save files yourself.</p>'+
   '<h3>For '+esc(b.name)+'</h3><div class="pref-grid">'+
   select('rankPriority','Rank improvements',{balanced:'Balanced',damage:'Damage first',defence:'Defence first'},'balanced')+
   select('coachFocus','Local check focus',{all:'All',skills:'Skills',gear:'Gear',tips:'Tips'},'all')+
   select('gearPriority','Gear priority',{balanced:'Balanced',defence:'Defence',offence:'Offence',attributes:'Attributes'},'balanced')+
   select('focus','Loot filter',{auto:'From build',swords:'Swords',maces:'Maces',bows:'Bows',crossbows:'Crossbows',spears:'Spears',quarterstaves:'Quarterstaves',caster:'Caster weapons',general:'General gear'},'auto')+
   select('stage','Game stage',{auto:'From level',campaign:'Campaign',endgame:'Endgame'},'auto')+'</div>'+
   (/eviscerate/i.test(b.goal)?tick('goalGem','Include Eviscerate from level 41 in planner files'):'')+
   '<div class="actions">'+btn('backup','Restore last save','hist')+btn('close','Cancel')+'<button class="solid">Save settings</button></div></form>',true);
 const form=modal.querySelector('form');
 form.onsubmit=e=>{
   e.preventDefault();
   const options={};
   for(const input of form.querySelectorAll('input,select'))options[input.name]=input.type==='checkbox'?input.checked:input.value;
   save({options});
 };
}

export async function showRecovery({version,api,dialog,modal,restore,notify}){
 const {backup}=await api('action',{op:'previewBackup',version});
 dialog('Restore last save','<p>Replace the whole library and settings with the previous save from '+esc(date(backup.savedAt))+'. Game files stay unchanged.</p>'+
   backup.builds.map(b=>'<p class="ref">'+esc([b.name,b.level&&'Level '+b.level,b.points+' planned points',b.archived&&'Archived'].filter(Boolean).join(' · '))+'</p>').join('')+
   '<div class="actions">'+btn('close','Cancel')+'<button class="solid" id="restore-library">Restore library</button></div>');
 modal.querySelector('#restore-library').onclick=async e=>{
   e.target.disabled=true;
   try{await restore(backup.token)}catch(error){notify(error.message);e.target.disabled=false}
 };
}
