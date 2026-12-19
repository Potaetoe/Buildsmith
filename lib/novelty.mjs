// This is a conservative backstop to the semantic comparison in the search.
// Owning two skills does not establish that the player uses them in sequence.
const normalize=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const includes=(text,phrase)=>phrase&&(' '+text+' ').includes(' '+phrase+' ');

function sequence(change,skills,steps){
  const names=skills.split('\n',100).map(line=>line.split(/[(+\[]/)[0]);
  names.push(...steps);
  const words=' '+change+' ';
  const found=[...new Set(names.map(normalize))].filter(name=>includes(change,name));
  return found.filter(name=>!found.some(other=>other!==name&&includes(other,name)))
    .sort((a,b)=>words.indexOf(' '+a+' ')-words.indexOf(' '+b+' '));
}

function follows(text,steps){
  if(steps.length<2)return false;
  let from=0;
  const words=' '+text+' ';
  for(const step of steps){
    const start=words.indexOf(' '+step+' ',from);
    if(start<0||from&&start-from>160)return false;
    from=start+step.length+1;
  }
  return true;
}

function routines(profile){
  return (profile.rotation||'').split(/\n|\b(?:repeat|otherwise|alternatively)\b|(?:packs?|boss(?:es)?|mapping|clearing)\s*:/i).map(normalize);
}

// Display only skill names matched to the local setup in the saved order.
export function rotationLabel(profile,steps){
  if(!Array.isArray(steps)||steps.length<2||steps.length>12)return '';
  const names=(profile.skills||'').split('\n').map(line=>line.split(/[(+\[]/)[0].trim()).filter(Boolean);
  const match=steps.map(step=>names.find(name=>normalize(name)===normalize(step)));
  if(match.some(name=>!name)||!routines(profile).some(line=>follows(line,match.map(normalize))))return '';
  return match.join(' → ');
}

export function duplicateTechnique(idea,profile,memory=[]){
  const change=normalize(idea.change);
  const addition=normalize(idea.addition);
  const newPart=addition&&includes(change,addition);
  const steps=sequence(change,profile.skills||'',idea.steps);
  const rotation=routines(profile);
  const setup=[profile.skills,profile.gear,profile.passives,...(profile.plannedChanges?.additions?.names||[])].map(normalize);
  const equipped=newPart&&setup.some(line=>includes(line,addition));
  if(rotation.some(line=>includes(line,change)||follows(line,steps)&&
    (!newPart||equipped||includes(line,addition))))return 'rotation';
  if(equipped&&steps.length<2)return 'setup';
  for(const record of memory){
    if(record.superseded||idea.revisitedDate&&record.date===idea.revisitedDate)continue;
    for(const saved of record.ideas||[]){
      // A later upgrade becoming usable now is worth resurfacing.
      if(saved.applicability==='later'&&idea.applicability==='now')continue;
      const prior=normalize(saved.change);
      const priorSteps=normalize(saved.steps?.join(' '));
      if(prior===change||(!newPart||includes(prior,addition)||normalize(saved.addition)===addition)&&
        (normalize(saved.title)===normalize(idea.title)||follows(prior,steps)||follows(priorSteps,steps)))return 'discovered';
    }
  }
}
