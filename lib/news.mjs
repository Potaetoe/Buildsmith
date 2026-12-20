import { techniqueHistory, discoveryPlan } from './discovery-plan.mjs';
import { withSimulation } from './recommendations.mjs';
import { futureContext } from './future-techniques.mjs';
import { patchIndex } from './patch-index.mjs';
import { discoveryContext, recentEvidence } from './discoveries.mjs';
import { runSearch } from './search-runner.mjs';
import { planData } from './upgrades.mjs';
import { newsProfile, passiveOptions, checkMode, newsJob } from './news-job.mjs';
import { official, reportFrom } from './news-report.mjs';

// Publish counts and known source types only. Queries can include build details.
function searchProgress(notify) {
  if (!notify) return;
  const channels = new Set();
  return (item, count, limit) => {
    const terms = JSON.stringify([item.action, item.results]);
    for (const [pattern, label] of [
      [/pathofexile2?\.com|patch notes|hotfix/i, 'GGG and patches'],
      [/reddit/i, 'Reddit'],
      [/youtube|youtu\.be/i, 'YouTube'],
      [/mobalytics|maxroll/i, 'guides'],
      [/poe\.ninja/i, 'poe.ninja'],
      [/poe2db/i, 'PoE2DB']
    ]) {
      if (pattern.test(terms)) channels.add(label);
    }
    notify({ count, ...(limit ? { limit } : {}), channels: [...channels] });
  };
}

/** Run one requested search, validating citations and supported ideas before returning a report. */
export async function exploreNews(
  build,
  signal,
  graph,
  notify,
  request,
  mode = 'overview',
  { outcomes, proof } = {}
) {
  checkMode(mode);
  const profile = newsProfile(build, graph);
  const candidates = passiveOptions(build, graph);
  const memory = discoveryContext(build);
  const future = mode === 'techniques' ? futureContext(build) : undefined;
  const history = mode === 'techniques' ? techniqueHistory(build) : undefined;
  const options = {
    history,
    requirements: build,
    simulation: !!proof?.guide,
    mode,
    future,
    graph,
    candidates,
    memory,
    plannedIds: graph && planData(build, graph).plannedIds
  };
  const timeout = AbortSignal.timeout(600000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const prior = build.news;
  const previous =
    prior?.league && Array.isArray(prior.sources)
      ? {
          league: prior.league,
          date: prior.date,
          coverage: prior.coverage,
          pages: prior.sources.filter(official).map(({ link, published, status, patch, supersededBy }) => ({
            link,
            published,
            status,
            patch,
            supersededBy
          }))
        }
      : undefined;
  combined.throwIfAborted();
  // Technique searches must not consume patch changes before the next impact check.
  const index = mode === 'techniques' ? undefined : await patchIndex(combined, request, prior?.audit);
  const sameBuild =
    prior?.profile &&
    prior.snapshot === build.character?.date &&
    prior.planDate === build.treePlan?.date &&
    ['game', 'className', 'level', 'patch', 'skills', 'gear', 'passives', 'goal', 'rotation'].every(
      k => prior.profile[k] === build[k]
    );
  const lastImpact = sameBuild ? prior.lastImpact : undefined;
  const since = mode === 'impact' ? lastImpact : undefined;
  try {
    const progress = searchProgress(notify);
    combined.throwIfAborted();
    const job = newsJob({
      mode,
      profile,
      discovery: history && discoveryPlan(profile, history),
      candidates,
      previous,
      index,
      since,
      memory,
      future,
      outcomes
    });
    const trace = await runSearch(
      withSimulation(job, proof?.guide),
      combined,
      progress,
      mode,
      recentEvidence(build)
    );
    const report = reportFrom(trace, profile, new Date().toISOString(), prior, options, index);

    if (trace.usage) report.usage = trace.usage;
    if (mode === 'techniques' && prior?.audit) report.audit = prior.audit;
    // Only the latest report can supply actionable choices.
    if (sameBuild) {
      const summaries = { ...prior.summaries };
      if (['impact', 'techniques'].includes(prior.mode)) {
        const { mode: kind, date, answer, verdict } = prior;
        const sources = prior.answerIds.map(i => prior.sources[i]).filter(Boolean);
        summaries[kind] = {
          mode: kind,
          date,
          answer,
          verdict,
          sources,
          ...(prior.pob ? { pob: prior.pob } : {}),
          answerIds: sources.map((_, i) => i)
        };
      }
      delete summaries[mode];
      report.summaries = summaries;
    }
    if (mode === 'impact' && ['affected', 'no-confirmed-impact'].includes(report.verdict))
      report.lastImpact = report.date;
    else if (lastImpact) report.lastImpact = lastImpact;
    return report;
  } catch (error) {
    if (signal?.aborted) throw new DOMException('News search stopped.', 'AbortError');
    if (timeout.aborted)
      throw new Error('News search timed out after ten minutes. Your previous report is unchanged.');
    throw error;
  }
}
