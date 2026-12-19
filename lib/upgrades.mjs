// Validate explicit choices against the local PoB2 graph. No paths are filled in.
const requireThat=(ok,message)=>{if(!ok)throw new Error(message)};
const distinct=ids=>[...new Set(ids)];
export function graphIndex(graph){
  const nodes=new Map(graph.nodes.map(n=>[n.id,n])),adj=new Map();
  for(const [a,b] of graph.edges){
    if(!adj.has(a))adj.set(a,[]);
    if(!adj.has(b))adj.set(b,[]);
    adj.get(a).push(b);adj.get(b).push(a);
  }
  return {nodes,adj};
}
function detached(ids,starts,adj){
  const pending=new Set(ids), stack=[...starts];
  while(stack.length){
    const id=stack.pop();
    for(const n of adj.get(id)||[])if(pending.delete(n))stack.push(n);
  }
  return pending;
}
export function validateIds(graph,input){
  requireThat(Array.isArray(input)&&input.length<=1200&&input.every(Number.isSafeInteger),'Select numeric passive nodes in the current tree.');
  const ids=distinct(input), {nodes,adj}=graphIndex(graph);
  requireThat(ids.length===input.length,'Each node can only be selected once.');
  const current=new Set(graph.allocated);
  for(const id of ids)requireThat(nodes.has(id)&&!graph.start.includes(id)&&(current.has(id)||nodes.get(id).eligible===true),'Choose nodes available to this character. Check class, ascendancy and patch.');
  const groups=new Set();
  for(const id of ids){
    const group=nodes.get(id)?.choiceGroup;
    if(group!=null){requireThat(!groups.has(group),'Only one option is available per choice group.');groups.add(group)}
  }
  const oldGaps=detached(graph.allocated,graph.start,adj);
  const gaps=detached(ids,graph.start,adj);
  requireThat([...gaps].every(id=>oldGaps.has(id)),'This would disconnect a passive. Connect additions to your tree and refund outer nodes first.');
  return ids;
}
export function candidateNodes(graph){
  const {nodes,adj}=graphIndex(graph);
  const existing=new Set([...graph.start,...graph.allocated]);
  const possible=distinct([...existing].flatMap(id=>adj.get(id)||[]))
    .filter(id=>!existing.has(id)&&nodes.get(id)?.eligible===true);
  return possible.slice(0,90).map(id=>{
    const node=nodes.get(id);
    return {id,name:node.name,stats:node.stats.slice(0,3),...(node.attribute?{choices:['Strength','Dexterity','Intelligence']}:{})};
  });
}
export function recommendation(build,graph){
  const now=new Set(graph.allocated), skills=build.character?.fields?.skills||'',level=Number(build.character?.fields?.level);
  const available=new Map(candidateNodes(graph).map(n=>[n.id,n]));
  const notes={}, chosen=[];
  let label='';
  if(build.research?.origin==='live'&&build.research.treePicks?.length&&build.research.snapshot===build.character?.date){
    for(const pick of build.research.treePicks){
      if(!available.has(pick.id)||chosen.includes(pick.id))continue;
      chosen.push(pick.id);
      notes[pick.id]=pick.reason;
    }
    if(chosen.length)label='Codex review · '+chosen.map(id=>notes[id]).join(' ');
  }
  if(!chosen.length&&/^1[._]0$/.test(graph.version)&&/Master at Arms|Duelist1/i.test(build.character?.fields?.className||'')&&
    /Perforate/i.test(skills)&&/Eviscerate/i.test(build.goal)&&level>=30&&level<=40){
    const details=build.character.pobTotals||build.character.fields.gear||'';
    const dex=Number(details.match(/\bDex (\d+)\b/)?.[1]);
    if(now.has(49657)&&available.has(58109)&&(!dex||dex<41)){
      chosen.push(58109);notes[58109]='Choose Dexterity (+5). Check the 41 Dexterity requirement for Eviscerate.';
    }
    if((now.has(42981)||now.has(14091))&&available.has(23993)){
      chosen.push(23993);notes[23993]='12% increased Physical Damage. Compare your bleed and hit damage in PoB2.';
    }
    if(chosen.length)label='Campaign suggestion · '+chosen.map(id=>notes[id]).join(' ');
  }
  if(!chosen.length)return null;
  return {ids:validateIds(graph,[...now,...chosen]),notes,label};
}
export function planData(build,graph){
  const present=new Set(graph.nodes.map(n=>n.id));
  const clean=ids=>ids.filter(id=>present.has(id)&&!graph.start.includes(id));
  const currentIds=graph.allocated;
  const sameVersion=v=>v?.replace('_','.')===graph.version.replace('_','.');
  const history=(build.treeHistory||[]).filter(h=>sameVersion(h.version)).map(h=>({label:h.label+' · '+h.date.slice(0,16).replace('T',' ')+' UTC',ids:clean(h.ids)}));
  const prior=build.treePlan;
  let plannedIds=currentIds,warning='';
  if(prior&&sameVersion(prior.version)){
    try{
      const previous=new Set(clean(prior.base)),goal=new Set(prior.ids);
      const rebased=distinct([...currentIds.filter(id=>!previous.has(id)||goal.has(id)),...prior.ids.filter(id=>!previous.has(id))]);
      plannedIds=validateIds(graph,rebased);
    }catch{warning='Your saved plan conflicts with the new allocation. Compare against History before saving a replacement.'}
  }else if(prior)warning='A saved plan for a different tree version was left untouched.';
  return {currentIds,plannedIds,history,proposal:recommendation(build,graph),warning};
}
export function validatedPlan(build,graph,ids){
  const selected=validateIds(graph,ids);
  const proposal=recommendation(build,graph);
  const notes={...proposal?.notes,...build.treePlan?.notes};
  return {ids:selected,base:graph.allocated,version:graph.version,notes:Object.fromEntries(Object.entries(notes).filter(([id])=>selected.includes(+id)))};
}

