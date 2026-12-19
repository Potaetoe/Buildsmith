import {runCodex} from './agent.mjs';
import {searchTrace} from './search-events.mjs';

export async function runSearch(job,signal,onSearch){
  const trace=searchTrace(onSearch);
  await runCodex(job,signal,trace.write);
  signal.throwIfAborted();
  return trace.finish();
}
