import { trialBatch } from './trial-batch.mjs';
import { measureTrial } from './trial-measurement.mjs';
import { trialReport } from './trial-report.mjs';

export { proposal, withSimulation } from './simulation.mjs';

const unavailable = 'PoB2 unavailable. Save your character in PoB2 and refresh in My characters.';

function researchGuide(menu, baseline) {
  // Share group names and measurements only. Never forward the save path, XML or executable inputs.
  return {
    skill: baseline.skill,
    stats: baseline.before,
    slots: menu.slots,
    groups: menu.skills.map(skill => ({
      name: skill.name,
      gems: skill.gems.map(({ name, level, enabled }) => ({ name, level, enabled }))
    }))
  };
}

function ideaJob(idea, sources) {
  const source = idea.sourceIds
    ?.map(index => sources?.[index])
    .find(item => item?.evidence === 'observed' && !item.supersededBy && !item.cached);
  return {
    idea,
    answer: idea.change,
    simulation: idea.simulation,
    meta: {
      idea,
      future: idea.applicability !== 'now',
      observed: !!source,
      link: source?.link,
      tradeoff: idea.tradeoff
    }
  };
}

function reviewJob(entry, build) {
  const { advice, tradeoff, link, observed, future, simulation } = entry;
  const waiting =
    simulation?.kind === 'support' &&
    build.futureTechniques?.some(item => item.missing?.includes(simulation.gem));
  return {
    answer: advice,
    simulation,
    meta: { advice, tradeoff, link, observed, future: future || !!waiting }
  };
}

function discardInputs(report) {
  delete report.candidates;
  delete report.simulation;
  for (const idea of report.ideas || []) delete idea.simulation;
}

async function verify(context, report, mode) {
  context.signal.throwIfAborted();
  const review = mode === 'review';
  const options = ((review ? report.candidates : report.ideas) || []).slice(0, 3);
  const jobs = options.map(entry =>
    review ? reviewJob(entry, context.build) : ideaJob(entry, report.sources)
  );
  if (!options.length || (review && report.treePicks?.length)) {
    const observed = !!report.sources?.some(source => source.evidence === 'observed');
    jobs.push({
      answer: report.answer,
      simulation: report.simulation,
      treePicks: report.treePicks,
      meta: { observed }
    });
  }
  discardInputs(report);
  // Attach rejection handlers to every trial before a cancellation can reject the whole batch.
  const results = await Promise.all(
    jobs.map(async job => ({
      result: await measureTrial(context, job, mode),
      meta: job.meta
    }))
  );
  context.signal.throwIfAborted();
  return trialReport(context, report, mode, options, results);
}

/** Measure this revision once, then verify recommendations against the same character and plan. */
export async function prepareProof(compare, db, data, signal, build, graph) {
  const revision = { id: build.id, version: data.version };
  const run = changes => compare(db, { ...revision, changes }, signal, changes);
  let menu, baseline;
  try {
    signal.throwIfAborted();
    const saved = await run();
    const enabled = saved.skills.filter(skill => skill.enabled);
    const main = enabled.find(skill => skill.id === saved.main) ?? enabled[0];
    menu = { ...saved, main: main.id };
    const costs = enabled.slice(0, 24).map(skill => skill.id);
    signal.throwIfAborted();
    baseline = await run({ main: menu.main, ...(compare.batch ? { costs } : {}) });
    signal.throwIfAborted();
  } catch {
    signal.throwIfAborted();
    return {
      async verify(report) {
        signal.throwIfAborted();
        discardInputs(report);
        return { note: unavailable, blocked: true, tests: [] };
      }
    };
  }

  const trial = trialBatch(compare, db, revision, signal, run);
  const context = { menu, baseline, trial, signal, build, graph };
  return { guide: researchGuide(menu, baseline), verify: (report, mode) => verify(context, report, mode) };
}
