import { linkKey } from './source-links.mjs';
import { withSimulation } from './recommendations.mjs';
import { validateResearch } from './research-report.mjs';
import { runSearch } from './search-runner.mjs';
import { researchJob } from './research-job.mjs';

/** Run a time-limited player search and accept only passive IDs offered for this review. */
export async function discover(options) {
  const timeout = AbortSignal.timeout(300000);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
  const job = withSimulation(researchJob(options), options.proof?.guide);
  try {
    const trace = await runSearch(
      job,
      signal,
      (_, count, limit) => options.progress?.({ count, limit, channels: [] }),
      options.characterReview ? 'review' : undefined,
      options.evidence
    );
    const report = validateResearch(options.build, trace.result, trace);
    if (trace.usage) report.usage = trace.usage;
    if (options.neighbors?.length) {
      const allowed = new Set(options.neighbors.map(n => n.id));
      report.treePicks = [];
      const picks = trace.result.treePicks;
      if (!Array.isArray(picks)) report.invalidPicks = 1;
      else
        for (const p of picks) {
          const reason =
            typeof p?.reason === 'string'
              ? p.reason
                  // biome-ignore lint/suspicious/noControlCharactersInRegex: Passive explanations are single-line labels.
                  .replace(/[\u0000-\u001F]/g, ' ')
                  .trim()
                  .slice(0, 220)
              : '';
          if (!reason || report.treePicks.length === 3 || !allowed.delete(p?.id)) {
            report.invalidPicks = (report.invalidPicks || 0) + 1;
            continue;
          }
          report.treePicks.push({ id: p.id, reason });
        }
    }
    if (options.proof?.guide) report.candidates = reviewTrials(trace.result, report.sources);
    return report;
  } catch (e) {
    if (options.signal?.aborted) throw new DOMException('Research stopped.', 'AbortError');
    if (timeout.aborted)
      throw new Error('Research timed out after five minutes. The previous report is unchanged.');
    throw e;
  }
}

// Map the original citation index through the already validated source list.
export function reviewTrials(reply, sources) {
  const accepted = [];
  if (!Array.isArray(reply.candidates)) return accepted;
  for (const c of reply.candidates.slice(0, 3)) {
    if (
      !Number.isInteger(c?.sourceIndex) ||
      typeof c.advice !== 'string' ||
      !c.advice.trim() ||
      c.advice.length > 450 ||
      typeof c.tradeoff !== 'string' ||
      c.tradeoff.length > 350 ||
      !c.simulation
    )
      continue;
    let key;
    try {
      key = linkKey(reply.sources[c.sourceIndex].link);
    } catch {
      continue;
    }
    const source = sources.find(s => linkKey(s.link) === key);
    if (!source) continue;
    accepted.push({
      simulation: c.simulation,
      advice: c.advice.trim(),
      tradeoff: c.tradeoff.trim(),
      link: source.link,
      observed: source.evidence === 'observed',
      future: source.stage === 'later'
    });
  }
  return accepted;
}
