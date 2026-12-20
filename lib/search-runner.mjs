import { budgetError, budgetJob, guardBudget } from './search-budget.mjs';
import { runCodex } from './agent.mjs';
import { searchTrace } from './search-events.mjs';

/** Apply the selected search budget and return the completed request’s evidence. */
export async function runSearch(job, signal, onSearch, mode, evidence = []) {
  job = budgetJob(job, mode);
  if (job.limit && evidence.length)
    job.prompt = JSON.stringify({ ...JSON.parse(job.prompt), recentEvidence: evidence });
  const trace = searchTrace(
    (item, count) => {
      if (count > job.limit) throw budgetError(job.limit);
      onSearch?.(item, count, job.limit);
    },
    job.limit ? guardBudget(job.limit) : undefined
  );
  await runCodex(job, signal, trace.write);
  signal.throwIfAborted();
  const traceResult = trace.finish();
  if (job.limit) traceResult.usage = { limit: job.limit, provided: evidence.length };
  return traceResult;
}
