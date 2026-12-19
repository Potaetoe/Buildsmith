import {esc,heading} from './views.js';

const priorities={balanced:'Balanced',defence:'Defence first',offence:'Offence first',attributes:'Attributes first'};
const maxPaste=12000;
const sampleBoots=['Item Class: Boots','Rarity: Rare','Storm Step','Iron Greaves','--------','Armour: 64','--------',
 'Requirements:','Level: 20','--------','+28 to maximum Life','15% increased Movement Speed','+12% to Lightning Resistance'].join('\n');
const isSample=build=>!build.character&&build.research?.origin==='starter';

// Character responses use pipes. Saved PoB2 XML uses an indented second line.
export function equipmentRows(build){
 const gear=build.character?.fields?.gear??build.gear??'';
 const rows=[];
 for(const entry of gear.split(/\r?\n(?=\S)/)){
   const match=entry.match(/^([^\n]{1,60}?) (?:—|-) ([\s\S]+)$/);
   if(!match||/^(?:PoB totals|Flask|Charm|Jewel|Tree jewel|Weapon set)/i.test(match[1]))continue;
   const [name,...lines]=match[2].split(/\s+\|\s+|\r?\n\s*| · /);
   rows.push({slot:match[1],name,lines});
 }
 if(!rows.length&&isSample(build)){
   rows.push({slot:'Boots',name:'Sample boots',lines:['Armour 40','+15 to maximum Life','10% increased Movement Speed','+8% to Fire Resistance']});
 }
 return rows;
}

function slotKind(name){
 const label=name.toLowerCase().replace(/\s/g,'');
 if(/^(?:helmet|helm)/.test(label))return 'helmet';
 if(/^(?:bodyarmour|chest)/.test(label))return 'body';
 if(/^(?:weapon|offhand|sword|onehand|twohand|axe|mace|staff|staves|dagger|wand|bow|crossbow|shield|quiver|focus|foci|sceptre|spear|quartersta|buckler|flail|claw|talisman)/.test(label))return 'weapon';
 if(/^(?:flask|charm|jewel|currency|gem|map|skillgem|supportgem)/.test(label))return 'unsupported';
 return label.match(/^(boots|gloves|belt|amulet|ring)/)?.[1];
}

const attributes=['Strength','Dexterity','Intelligence'];
const elements=['Fire','Cold','Lightning'];
const flags=/^(?:(?:Implicit|Enchant|Rune|Crafted|Fractured|Mutated|Desecrated) )+/i;
const tag=/\s+\((?:augmented|implicit|enchant|rune|crafted|fractured|mutated|desecrated)\)$/i;
const nameOf=s=>s.toLowerCase().replace(/\b\w/g,c=>c.toUpperCase());

// Match entire lines only. A conditional, bonded or local modifier can otherwise
// look like a global bonus. Use final displayed item properties for local stats.
function readStats(lines){
 const stats=new Map(),other=[];
 function add(label,n,group='defence',unit='',property=false){
   const old=stats.get(label);
   if(old&&property){
     old.value=null;
     return;
   }
   stats.set(label,{label,value:(old?.value??0)+Number(n),group,unit,property});
 }
 for(const input of lines){
   const line=input.trim().replace(flags,'').replace(tag,'');
   if(!line||/^-{3,}$/.test(line))continue;
   let m;
   if((m=line.match(/^([+-]?\d{1,6})% to (Fire|Cold|Lightning|Chaos|all Elemental) Resistances?$/i))){
     for(const type of /^all/i.test(m[2])?elements:[nameOf(m[2])])add(type+' resistance',m[1],'defence','%');
   }else if((m=line.match(/^([+-]?\d{1,6}) to (Strength|Dexterity|Intelligence|all Attributes)$/i))){
     for(const stat of /^all/i.test(m[2])?attributes:[nameOf(m[2])])add(stat,m[1],'attributes');
   }else if((m=line.match(/^([+-]?\d{1,6}) to (maximum Life|maximum Mana|Spirit|Accuracy Rating)$/i))){
     const label=nameOf(m[2]).replace('Maximum ','');
     add(label,m[1],label==='Life'?'defence':label==='Accuracy Rating'?'offence':'attributes');
   }else if((m=line.match(/^(\d{1,5})% (increased|reduced) (Movement Speed|Spell Damage|Minion Damage|Cast Speed)$/i))){
     add(nameOf(m[3]),Number(m[1])*(/^reduced$/i.test(m[2])?-1:1),/^movement/i.test(m[3])?'defence':'offence','%');
   }else if((m=line.match(/^Minions deal (\d{1,5})% increased Damage$/i))){
     add('Minion Damage',m[1],'offence','%');
   }else if((m=line.match(/^\+(\d{1,2}) to (?:the )?Level of all ([a-z ]{1,38}) Skills$/i))){
     add(nameOf(m[2])+' skill levels',m[1],'offence');
   }else if((m=line.match(/^(Armour|Energy Shield|Evasion(?: Rating)?|Ward):? (\d{1,6})$/i))){
     add(nameOf(m[1]).replace(' Rating',''),m[2],'defence','',true);
   }else if((m=line.match(/^Physical Damage:? (\d{1,6})[-–](\d{1,6})$/i))){
     add('Average physical hit (weapon)',(Number(m[1])+Number(m[2]))/2,'offence','',true);
   }else if((m=line.match(/^Attacks per Second:? (\d{1,3}(?:\.\d{1,3})?)$/i))){
     add('Attacks per second',m[1],'offence','',true);
   }else other.push(input);
 }
 return {stats,other};
}

export function compareEquipment(row,text,level){
 if(!row)return {error:'Pick an equipped item first.'};
 if(text.length>maxPaste)return {error:'Copy one item at a time.'};
 const lines=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 const kinds=lines.filter(s=>/^Item Class:/i.test(s));
 const rarities=lines.filter(s=>/^Rarity:/i.test(s));
 const kind=kinds[0]?.slice(11).trim();
 const slot=slotKind(row.slot),candidate=slotKind(kind||'');
 if(kinds.length>1||rarities.length>1)return {error:'Paste just one item.'};
 if(candidate==='unsupported'||(slot&&candidate&&slot!==candidate)){
   return {error:'Check the slot. This item is listed under '+kind+'.'};
 }
 const start=lines.indexOf(rarities[0])+1;
 if(!start||!/^Rarity:\s*(Normal|Magic|Rare|Unique|Relic)$/i.test(rarities[0])||!lines[start]||/^-{3,}/.test(lines[start]))return {error:'Copy the whole item, including its English Rarity line.'};
 if(/unidentified/i.test(row.name)||[...row.lines,...lines].some(s=>/^unidentified$/i.test(s))){
   return {error:'Identify both items before comparing their stats.'};
 }
 const before=readStats(row.lines),after=readStats(lines.slice(start+1));
 const required=lines.map(s=>s.match(/^(?:Requires Level|Requirements: Level:?|Level:|LevelReq:) (\d+)\b/i)?.[1]).find(Boolean);
 const stats=[];
 for(const label of new Set([...before.stats.keys(),...after.stats.keys()])){
   const a=before.stats.get(label),b=after.stats.get(label);
   const {unit,group,property}=a||b;
   const from=a?a.value:property?null:0;
   const to=b?b.value:property?null:0;
   const delta=from===null||to===null?null:Number((to-from).toFixed(3));
   stats.push({label,unit,group,from,to,delta});
 }
 return {name:lines[start],stats,required,locked:Number(required)>Number(level||Infinity),
   unknownSlot:!slot||!candidate||slot==='weapon',other:after.other,oldOther:before.other,
   partial:!before.stats.size||!after.stats.size};
}

const amount=(n,unit)=>n===null?'?':n+unit;
function renderChanges(result,priority){
 if(result.error)return '<p class="stale">'+esc(result.error)+'</p>';
 if(result.partial)return '<p class="stale">Some item stats are missing or unsupported. Check both full items in PoB2 before swapping.</p>';
 const groups=result.stats.toSorted((a,b)=>Number(b.group===priority)-Number(a.group===priority));
 const changed=groups.filter(s=>s.delta!==0);
 const lines=changed.map(s=>{
   const difference=s.delta===null?'Check manually':(s.delta>0?'+':'')+amount(s.delta,s.unit);
   return `<div class="row bar"><span>${esc(s.label)}</span><span>${amount(s.from,s.unit)} → ${amount(s.to,s.unit)} &nbsp; <b class="${s.delta>0?'status':'stale'}">${difference}</b></span></div>`;
 }).join('');
 const check=result.locked?'Requires level '+result.required+'. Wait before equipping.':'Check level, attributes and skill requirements in PoB2.';
 return `<h3>${esc(result.name)}</h3><p class="${result.locked?'stale':'hint'}">${check}${result.unknownSlot?' Confirm slot and weapon compatibility.':''}</p>
 ${lines||'<p>No changes in the stats we could compare.</p>'}
 <p class="hint">Item stats only. Missing bonuses count as zero. A question mark means a property could not be compared. Check conditional effects and full build damage in PoB2.</p>
 <details><summary>Other lines to check</summary><div class="overview">${[result.oldOther,result.other].map((items,i)=>'<div><b>'+(i?'New':'Equipped')+'</b><p class="preserve">'+esc(items.join('\n')||'None')+'</p></div>').join('')}</div></details>`;
}

export function equipment(build){
 const rows=equipmentRows(build);
 const title=heading('Compare gear','','Free on this PC. Your items and plan stay unchanged.');
 if(!rows.length)return title+'<div class="empty">Import a character with equipment to compare items.</div>';
 return title+`<div class="ref"><div class="overview">
 <label class="field">Equipped item<select id="gear-slot">${rows.map((row,i)=>'<option value="'+i+'" data-slot="'+esc(row.slot)+'">'+esc(row.slot+' · '+row.name)+'</option>').join('')}</select></label>
 <label class="field">Gear priority<select id="gear-priority">${Object.entries(priorities).map(([key,value])=>'<option value="'+key+'">'+value+'</option>').join('')}</select></label></div>
 <label class="field">New item<textarea id="gear-paste" rows="4" spellcheck="false" placeholder="Hover over an item in PoE2, press Ctrl+C, then paste its English text here."></textarea></label>
 <div class="flex">${isSample(build)&&rows[0].name==='Sample boots'?'<button type="button" id="gear-example" class="solid">Try sample boots</button><span class="hint">Practice with made-up items.</span>':''}
 ${build.character?'<button type="button" id="gear-build" class="solid" hidden>Test in my build</button>':''}
 <button type="button" id="gear-clear">Clear item</button></div></div>
 <section id="gear-results" aria-live="polite" class="ref">Paste one item to see what you gain and lose.</section>`;
}

export function bindEquipment(container,build,preferences={},savePref=()=>{}){
 const find=id=>container.querySelector('#gear-'+id);
 const paste=find('paste');
 if(!paste)return;
 const slot=find('slot'),priority=find('priority'),result=find('results'),rows=equipmentRows(build);
 if(Object.hasOwn(priorities,preferences.gearPriority))priority.value=preferences.gearPriority;
 function update(){
   if(find('build'))find('build').hidden=!paste.value.trim();
   if(!paste.value.trim()){result.textContent='Paste one item to see what you gain and lose.';return}
   result.innerHTML=renderChanges(compareEquipment(rows[Number(slot.value)],paste.value,build.character?.fields?.level??build.level),priority.value);
 }
 paste.oninput=slot.onchange=update;
 priority.onchange=()=>{update();savePref({gearPriority:priority.value})};
 if(find('example'))find('example').onclick=()=>{paste.value=sampleBoots;update()};
 find('clear').onclick=()=>{paste.value='';update();paste.focus()};
}
