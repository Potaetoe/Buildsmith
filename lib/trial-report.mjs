import { missingRequirements } from './future-techniques.mjs';
import { rankTrials } from './ranking.mjs';

function displayFirstTechnique(report, options, tests, owners, build) {
  const ordered = new Set(tests.filter(test => test.rank).map(test => owners.get(test.label)));
  for (const idea of options) {
    if (idea.applicability === 'now') ordered.add(idea);
  }
  report.ideas = [...new Set([...ordered, ...options])];
  const [first] = report.ideas;
  const future = first.applicability === 'later';
  report.verdict = future ? 'future' : 'techniques-found';
  report.answerIds = first.sourceIds;
  report.answer = first.change;
  if (future)
    report.answer += ' Missing from your setup · ' + missingRequirements(build, first).join(', ') + '.';
}

function baselineReport(menu, baseline) {
  const proof = { skill: baseline.skill, stats: baseline.before, tests: [] };
  if (baseline.costs) {
    proof.costs = menu.skills
      .filter(skill => skill.enabled)
      .map(skill => ({ name: skill.name, mana: baseline.costs[skill.id] ?? null }));
  }
  if (Array.isArray(baseline.granted)) {
    proof.costs ??= [];
    proof.costs.push(...baseline.granted);
  }
  return proof;
}

function describeLimits(proof, options, notes) {
  if (!proof.tests.length || proof.blocked) {
    proof.note = [...notes].join(' ');
  } else if (
    proof.tests.length === 1 &&
    proof.tests[0].future &&
    options.length === 1 &&
    options[0].addition
  ) {
    proof.note =
      'Future test only. You still need ' + options[0].addition + '. PoB2 cannot confirm the full rotation.';
  } else if (notes.size) {
    proof.note = 'Some ideas could not be measured. Check their requirements in game.';
  }
}

/** Attach safe measurement details and promote the best supported result in the saved report. */
export function trialReport({ build, menu, baseline }, report, mode, options, results) {
  const proof = baselineReport(menu, baseline);
  const owners = new Map();
  const notes = new Set();
  for (const { result, meta } of results) {
    const { idea, ...details } = meta;
    if (!result.tests.length && meta.advice) {
      const { advice, tradeoff, link, observed } = meta;
      proof.unmeasured ??= [];
      proof.unmeasured.push({ advice, tradeoff, link, observed });
    }
    if (result.blocked) {
      if (idea) {
        idea.passiveIds = [];
        idea.treePicks = [];
      } else {
        proof.blocked = true;
      }
    }
    if (result.note && (!result.tests.length || result.blocked)) notes.add(result.note);
    for (const test of result.tests) {
      if (owners.has(test.label)) continue;
      owners.set(test.label, idea);
      proof.tests.push({ ...test, ...details, ...(idea ? { ideaTitle: idea.title } : {}) });
    }
  }
  describeLimits(proof, options, notes);
  rankTrials(proof, build.preferences?.rankPriority);
  if (mode === 'techniques' && options[0]?.sourceIds) {
    displayFirstTechnique(report, options, proof.tests, owners, build);
  }
  const best = proof.tests.find(test => test.rank === 1);
  if (mode === 'review' && best) {
    proof.originalAnswer = report.answer;
    if (best.advice) report.answer = best.advice;
  }
  return proof;
}
