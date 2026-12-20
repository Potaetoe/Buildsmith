import { recentEvidence } from './discoveries.mjs';
import { pick, profile, check, now, loadoutFields } from './build-profile.mjs';
import { discover } from './research.mjs';
import { storeReport, propose } from './research-records.mjs';
import { reviewCandidates } from './upgrades.mjs';
import { updateTree } from './plan-history.mjs';
import { planChanges } from './news-job.mjs';

export const isCharacterReview = data => data.characterReview === true;

/** Use PoB2 for gear and passives and the player’s description for skill order. */
export function reviewInput(b, data) {
  if (!isCharacterReview(data)) {
    return { build: profile(b) };
  }
  const c = b.character;
  check(c && b.game === c.game, 'Import a PoE2 character before reviewing it.');
  const build = profile({
    name: 'PoE2 character',
    game: b.game,
    patch: c.fields.patch || b.patch,
    goal: b.goal,
    rotation: b.rotation,
    ...pick(c.fields, loadoutFields)
  });
  const evidence = [];
  if (c.pobTotals)
    evidence.push(
      c.pobTotals +
        '. Configured totals can reflect missing campaign bonuses or endgame penalties. Verify in game.'
    );
  if (c.jewelCount === 0)
    evidence.push('GGG returned zero equipped passive tree jewels. Check allocated sockets.');
  if (evidence.length) build.gear = (evidence.join('\n') + '\n' + build.gear).slice(0, 12000);
  return { build, characterReview: true, fromGame: c.fromGame === true, warnings: c.warnings };
}
export async function research(b, data, signal, context) {
  check(data.confirmCloud === true, 'Confirm research with Codex first.');
  const neighbors = isCharacterReview(data) && context.graph ? reviewCandidates(b, context.graph) : [];
  const result = await discover({
    ...reviewInput(b, data),
    progress: context.progress,
    evidence: recentEvidence(b),
    signal,
    neighbors,
    proof: context.proof,
    memory: context.memory,
    outcomes: context.outcomes,
    plannedChanges: planChanges(b, context.graph)
  });
  if (isCharacterReview(data)) {
    result.changes = {};
    if (context.proof) result.pob = await context.proof.verify(result, 'review');
    await context.checkSave?.();
  }
  check(!signal?.aborted, 'Research stopped.');
  storeReport(b, result, 'live', now());
  if (result.usage) b.research.usage = result.usage;
  if (result.pob) b.research.pob = result.pob;
  propose(b);
  if (isCharacterReview(data)) {
    const prior = b.lastPlanReview?.planUpdate;
    const priorUndo = prior?.canUndo || prior?.canUndoPrevious;
    delete b.lastPlanReview;
    b.research.passivePool = 'ordinary';
    b.research.treePicks = result.treePicks ?? [];
    b.research.snapshot = b.character.date;
    if (result.invalidPicks) b.research.invalidPicks = result.invalidPicks;
    if (result.pob?.blocked && b.research.treePicks.length) {
      b.research.treePicks = [];
      b.research.planUpdate = {
        status: 'blocked',
        added: [],
        skipped: [],
        message: 'Plan unchanged. PoB2 could not confirm these passives.'
      };
      return b.research.planUpdate;
    }
    return updateTree(b, { ...context, previewOnly: data.previewOnly === true }, priorUndo);
  }
}
