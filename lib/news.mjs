import {withSimulation} from './recommendations.mjs';
import {futureContext} from './future-techniques.mjs';
import {patchIndex} from './patch-index.mjs';
import {discoveryContext} from './discoveries.mjs';
import {runSearch} from './search-runner.mjs';
import {planData} from './upgrades.mjs';
import {newsProfile,passiveOptions,checkMode,newsJob} from './news-job.mjs';
import {official,reportFrom} from './news-report.mjs';

// Publish counts and known source types only. Queries can include build details.
function searchProgress(notify){
  if(!notify)return;
  const channels=new Set();
  return (item,count)=>{
    const terms=JSON.stringify([item.action,item.results]);
    for(const [pattern,label] of [[/pathofexile2?\.com|patch notes|hotfix/i,'GGG and patches'],[/reddit/i,'Reddit'],
      [/youtube|youtu\.be/i,'YouTube'],[/mobalytics|maxroll/i,'guides'],[/poe\.ninja/i,'poe.ninja'],[/poe2db/i,'PoE2DB']]){
      if(pattern.test(terms))channels.add(label);
    }
    notify({count,channels:[...channels]});
  };
}

export async function exploreNews(build,signal,graph,notify,request,mode='overview',{followUp=true,outcomes,proof}={}){
  checkMode(mode);
  const profile=newsProfile(build,graph);
  const candidates=passiveOptions(build,graph);
  const memory=discoveryContext(build);
  const future=mode==='techniques'?futureContext(build):undefined;
  const options={mode,future,graph,candidates,memory,plannedIds:graph&&planData(build,graph).plannedIds};
  const timeout=AbortSignal.timeout(600000);
  const combined=signal?AbortSignal.any([signal,timeout]):timeout;
  const prior=build.news;
  const previous=prior?.league&&Array.isArray(prior.sources)?{
    league:prior.league,date:prior.date,coverage:prior.coverage,
    pages:prior.sources.filter(official).map(({link,published,status,patch,supersededBy})=>
      ({link,published,status,patch,supersededBy}))
  }:undefined;
  combined.throwIfAborted();
  // Technique searches must not consume patch changes before the next impact check.
  const index=mode==='techniques'?undefined:await patchIndex(combined,request,prior?.audit);
  const sameBuild=prior?.profile&&prior.snapshot===build.character?.date&&prior.planDate===build.treePlan?.date&&
    ['game','className','level','patch','skills','gear','passives','goal','rotation'].every(k=>prior.profile[k]===build[k]);
  const lastImpact=sameBuild?prior.lastImpact:undefined;
  const since=mode==='impact'?lastImpact:undefined;
  try{
    const progress=searchProgress(notify);
    async function attempt(excluded,offset=0){
      combined.throwIfAborted();
      const job=newsJob({mode,profile,candidates,previous,index,since,memory,excluded,future,outcomes});
      const trace=await runSearch(withSimulation(job,proof?.guide),combined,(item,count)=>progress?.(item,offset+count));
      const report=reportFrom(trace,profile,new Date().toISOString(),prior,options,index);
      if(proof?.guide)report.simulation=trace.result.simulation;
      report.searches+=offset;
      return report;
    }

    let report=await attempt();
    if(mode==='techniques'&&followUp&&report.reason){
      // One fallback shares the original deadline. Keep citation indexes local to each response.
      const first=report;
      report=await attempt({reason:first.reason,summary:first.answer,
        sources:first.sources.filter(s=>!s.cached).slice(0,4).map(s=>s.title)},first.searches);
      if(first.matched)report.checks.unshift(first.matched+' is already in your saved rotation.');
      report.checks.unshift('Skipped a repeat after '+first.searches+(first.searches===1?' search':' searches')+' and checked for another technique.');
    }
    if(mode==='techniques'&&prior?.audit)report.audit=prior.audit;
    // Only the latest report can supply actionable choices.
    if(sameBuild){
      const summaries={...prior.summaries};
      if(['impact','techniques'].includes(prior.mode)){
        const {mode:kind,date,answer,verdict}=prior;
        const sources=prior.answerIds.map(i=>prior.sources[i]).filter(Boolean);
        summaries[kind]={mode:kind,date,answer,verdict,sources,...(prior.pob?{pob:prior.pob}:{}),answerIds:sources.map((_,i)=>i)};
      }
      delete summaries[mode];
      report.summaries=summaries;
    }
    if(mode==='impact'&&['affected','no-confirmed-impact'].includes(report.verdict))report.lastImpact=report.date;
    else if(lastImpact)report.lastImpact=lastImpact;
    return report;
  }catch(error){
    if(signal?.aborted)throw new DOMException('News search stopped.','AbortError');
    if(timeout.aborted)throw new Error('News search timed out after ten minutes. Your previous report is unchanged.');
    throw error;
  }
}
