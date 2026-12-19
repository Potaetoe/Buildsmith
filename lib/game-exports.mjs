import {canInstall,saveGameFile} from './game-files.mjs';
import {treeMap} from './tree-map.mjs';
import {planData,validatedPlan} from './upgrades.mjs';
import {makePlanner,readPlannerIds} from './planner.mjs';
import {filterOptions,generateFilter} from './filter.mjs';

export const treeRoutes=new Set(['/api/tree','/api/save-tree','/api/planner','/api/install-planner','/api/read-planner']);

// Commit a validated plan before exporting. An unavailable game directory must
// never discard a completed review, and one failed file cannot block the other.
function placement(game,kind,output){
  try {
    return {...saveGameFile(game,kind,output,{allowAlternate:true}),warnings:output.warnings,
      ...(kind==='planner'?{name:output.plan.name,summary:output.summary}:{})};
  } catch(error){return {error:error.message,filename:output.filename,warnings:output.warnings}}
}
function plannerFor(b,graph,plan,install,goal){
  return makePlanner(b,{install,ids:[...plan.ids,...(plan.ids.length?graph.offTree:[])],goal,notes:plan.notes});
}

export function gameExports({db,gameFolder,pobInstall}){
  async function exportSaved(result,graph,settings){
    if(result.state.preferences?.autoExport===false||settings?.autoExport===false)return {...result,files:{}};
    const b=result.state.builds.find(b=>b.id===result.id);
    const files={};
    // Only consume settings, never client-supplied paths, file text or node data.
    const current=()=>{if(db.read().version!==result.state.version)throw new Error('The plan changed. Generate again from the latest version.')};
    try{
      const view=planData(b,graph);
      if(view.warning)throw new Error(view.warning);
      const plan=validatedPlan(b,graph,view.plannedIds);
      const out=await plannerFor(b,graph,plan,pobInstall,settings?.goal!==false);
      current();
      files.planner=placement(gameFolder,'planner',out);
    }catch(e){files.planner={error:e.message}}
    try{
      const filter=generateFilter(b,{focus:settings?.focus,stage:settings?.stage});
      current();
      files.filter=placement(gameFolder,'filter',filter);
    }catch(e){files.filter={error:e.message}}
    return {...result,files};
  }

  async function tree(path,data,signal){
    const state=db.read();
    if(state.recoveryRequired&&(data.autoInstall||path==='/api/install-planner'||path==='/api/save-tree'))
      throw new Error('Restore the previous library before saving a plan or game file.');
    if(data.version!==state.version)throw Object.assign(new Error('This snapshot changed. Reopen the tree before continuing.'),{status:409});
    const b=state.builds.find(b=>b.id===data.id&&!b.archived);
    if(!b?.character)throw new Error('Choose an imported PoE2 character first.');
    const graph=await treeMap(b,pobInstall);
    const info=planData(b,graph);
    if(path==='/api/tree')return {graph,...info};
    if(path==='/api/read-planner'){
      const parsed=await readPlannerIds(b,data.text,{install:pobInstall,level:data.level});
      parsed.ids=parsed.ids.filter(id=>!graph.start.includes(id));
      if(!parsed.ids.length)throw new Error('No passive nodes match this stage of the plan.');
      return parsed;
    }
    const plan=validatedPlan(b,graph,data.ids??info.plannedIds);
    if(path==='/api/save-tree'){
      const saved=await db.act({op:'saveTree',version:data.version,id:b.id},signal,undefined,undefined,{plan});
      return exportSaved(saved,graph,data.settings);
    }
    if(data.ids==null&&info.warning)throw new Error(info.warning);
    const out=await plannerFor(b,graph,plan,pobInstall,data.goal===true);
    if(state.version!==db.read().version)throw new Error('Generate a file from the latest plan.');
    if(path==='/api/planner')return {...out,canInstall:canInstall(gameFolder,'planner'),
      ...(data.autoInstall===true?{placement:placement(gameFolder,'planner',out)}:{})};
    if(data.filename!==out.filename)throw new Error('Preview the latest planner file before saving.');
    return saveGameFile(gameFolder,'planner',out);
  }

  function filter(path,data){
    const state=db.read();
    if(state.recoveryRequired&&(data.autoInstall||path==='/api/install-filter'))
      throw new Error('Restore the previous library before saving a filter.');
    if(data.version!==state.version)throw Object.assign(new Error('Reload your latest build before generating a filter.'),{status:409});
    const build=state.builds.find(b=>b.id===data.id && !b.archived);
    if(!build)throw Object.assign(new Error('Choose an active build.'),{status:404});
    const filter=generateFilter(build,{focus:data.focus,stage:data.stage});
    if(path==='/api/install-filter')return saveGameFile(gameFolder,'filter',filter);
    return {...filter,options:filterOptions,canInstall:canInstall(gameFolder,'filter'),
      ...(data.autoInstall===true?{placement:placement(gameFolder,'filter',filter)}:{})};
  }
  return {tree,filter,exportSaved};
}
