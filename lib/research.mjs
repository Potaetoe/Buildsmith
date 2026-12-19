import {withSimulation} from './recommendations.mjs';
import {validateResearch} from './research-report.mjs';
import {runSearch} from './search-runner.mjs';
import {researchJob} from './research-job.mjs';

export async function discover(options){
  const timeout=AbortSignal.timeout(300000);
  const signal=options.signal?AbortSignal.any([timeout,options.signal]):timeout;
  const job=withSimulation(researchJob(options),options.proof?.guide);
  try {
    const trace=await runSearch(job,signal);
    const report=validateResearch(options.build,trace.result,trace);
    if(options.neighbors?.length){
      const allowed=new Set(options.neighbors.map(n=>n.id));
      report.treePicks=[];
      const picks=trace.result.treePicks;
      if(!Array.isArray(picks))report.invalidPicks=1;
      else for(const p of picks){
        const reason=typeof p?.reason==='string'?p.reason.replace(/[\u0000-\u001F]/g,' ').trim().slice(0,220):'';
        if(!reason||report.treePicks.length===3||!allowed.delete(p?.id)){
          report.invalidPicks=(report.invalidPicks||0)+1;
          continue;
        }
        report.treePicks.push({id:p.id,reason});
      }
    }
    if(options.proof?.guide)report.simulation=trace.result.simulation;
    return report;
  }catch(e){
    if(options.signal?.aborted)throw new DOMException('Research stopped.','AbortError');
    if(timeout.aborted)throw new Error('Research timed out after five minutes. The previous report is unchanged.');
    throw e;
  }
}
