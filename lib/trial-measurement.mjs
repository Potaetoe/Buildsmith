import { proposal, simulationFor } from './simulation.mjs';
import { mergeTreePicks, planData } from './upgrades.mjs';

async function measurePassives({ build, graph, menu, baseline, trial }, picks) {
  const review = { origin: 'live', snapshot: build.character.date, treePicks: picks };
  const merged = mergeTreePicks({ ...build, research: review }, graph);
  const { plannedIds } = planData(build, graph);
  const fresh = picks.filter(pick => !plannedIds.includes(pick.id));
  if (!fresh.length) return;
  if (!merged.plan || merged.added.length !== fresh.length) throw new Error('Unsupported passive selection.');

  // A saved plan is the control for new picks. Using the import here would count earlier edits twice.
  const { main } = menu;
  const [prior, result] = await Promise.all([
    build.treePlan ? trial({ main, plan: true, target: plannedIds }) : baseline,
    trial({ main, plan: true, target: merged.plan.ids })
  ]);
  const warnings = result.warnings.filter(warning => !warning.startsWith('Plan preview'));
  const count = merged.added.length;
  const label =
    (build.treePlan ? 'Saved plan' : 'Current build') +
    ' + ' +
    count +
    (count === 1 ? ' passive' : ' passives');
  return {
    blocked: warnings.length > 0,
    test: {
      label,
      skill: result.skill,
      before: prior.after,
      after: result.after,
      warnings: [...warnings, 'Check available points.']
    }
  };
}

function noChange(mode, idea) {
  if (mode === 'impact') return 'PoB2 checks current stats. Patch history comes from sources.';
  if (idea?.applicability === 'later') return 'Future idea. Test it after you unlock the requirements.';
  return 'No change PoB2 can measure. Check this in game.';
}

/** Test one proposal and its passive picks independently, withholding unsupported changes. */
export async function measureTrial(context, { answer, idea, simulation, treePicks }, mode) {
  const { menu, trial, signal } = context;
  const proof = { tests: [] };
  const picks = mode === 'review' ? treePicks : idea?.passiveIds?.map(id => ({ id, reason: idea.change }));
  const future = mode === 'techniques' && idea?.applicability === 'later';
  const applicable = mode === 'review' || idea?.applicability === 'now';
  signal.throwIfAborted();
  if (applicable || future) {
    try {
      const candidate = simulationFor(menu, idea, simulation, future);
      if (candidate && candidate.kind !== 'none') {
        const { label, changes } = proposal(menu, candidate, [answer, idea?.change].join(' '));
        const result = await trial(changes);
        const test = { ...result, label };
        if (changes.mod) test.target = changes.mod;
        if (changes.active) test.active = true;
        proof.tests.push(test);
      }
    } catch {
      signal.throwIfAborted();
      proof.note = 'PoB2 could not confirm this change. Check it in game.';
    }
  }
  if (picks?.length && !applicable) proof.blocked = true;
  if (picks?.length && applicable) {
    signal.throwIfAborted();
    try {
      const passive = await measurePassives(context, picks);
      if (passive) {
        proof.tests.push(passive.test);
        if (passive.blocked) proof.blocked = true;
      } else {
        proof.note ??= 'These passive choices are already in the saved plan.';
      }
    } catch {
      signal.throwIfAborted();
      proof.blocked = true;
      proof.note = 'Passive changes paused. PoB2 could not test the exact picks.';
    }
  }
  if (!proof.tests.length && !proof.note) proof.note = noChange(mode, idea);
  return proof;
}
