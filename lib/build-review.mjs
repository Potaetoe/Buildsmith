import {pick,profile,check,now,loadoutFields} from './build-profile.mjs';
import {discover} from './research.mjs';
import {storeReport,propose} from './research-records.mjs';
import {reviewCandidates} from './upgrades.mjs';
import {updateTree} from './plan-history.mjs';

export const isCharacterReview=data=>data.characterReview===true;

// The review always uses the last imported loadout. Keep private identifiers local.
export function reviewInput(b,data){
  if(!isCharacterReview(data)){
    return {build:profile(b)};
  }
  const c=b.character;
  check(c && b.game===c.game,'Import a PoE2 character before reviewing it.');
  const build=profile({name:'PoE2 character',game:b.game,patch:c.fields.patch||b.patch,goal:b.goal,...pick(c.fields,loadoutFields)});
  const evidence=[];
  if(c.pobTotals)evidence.push(c.pobTotals+'. Configured totals can reflect missing campaign bonuses or endgame penalties. Verify in game.');
  if(c.jewelCount===0)evidence.push('GGG returned zero equipped passive tree jewels. Check allocated sockets.');
  if(evidence.length)build.gear=(evidence.join('\n')+'\n'+build.gear).slice(0,12000);
  return {build,characterReview:true,fromGame:c.fromGame===true,warnings:c.warnings};
}
export async function research(b,data,signal,context){
  check(data.confirmCloud===true,'Confirm research with Codex first.');
  const neighbors=isCharacterReview(data)&&context.graph?reviewCandidates(b,context.graph):[];
  const result=await discover({...reviewInput(b,data),signal,neighbors});
  if(isCharacterReview(data)){
    result.changes={};
    await context.checkSave?.();
  }
  check(!signal?.aborted,'Research stopped.');
  storeReport(b,result,'live',now());
  propose(b);
  if(isCharacterReview(data)){
    const priorUndo=b.lastPlanReview?.planUpdate?.canUndo;
    delete b.lastPlanReview;
    b.research.treePicks=result.treePicks??[];
    b.research.snapshot=b.character.date;
    if(result.invalidPicks)b.research.invalidPicks=result.invalidPicks;
    return updateTree(b,context,priorUndo);
  }
}
