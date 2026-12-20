// Compare each trial with its own control. DPS is comparable only for the selected skill.
function evaluate(test, main, priority) {
  const { before, after } = test;
  const delta = k => (Number.isFinite(before[k]) && Number.isFinite(after[k]) ? after[k] - before[k] : 0);
  const percent = k => (before[k] > 0 ? (100 * delta(k)) / before[k] : 0);
  const resist = ['Cold', 'Lightning', 'Fire', 'Chaos'].map(t => t + ' resist (%)');
  const fixed = resist
    .filter(k => before[k] < 0 && delta(k) > 0)
    .reduce((sum, k) => sum + Math.min(-before[k], delta(k)), 0);
  const mainSkill = test.skill === main;
  const dps = mainSkill ? percent('Skill DPS') : 0;
  const ehp = percent('Effective hit pool');
  const mana = delta('Mana cost');
  const unranked = reason => ({ test, reason, band: 0, value: 0 });
  if (test.future) return unranked('Check the missing requirements.');
  if (test.active)
    return unranked(
      (Number.isFinite(test.activeCost) ? test.activeCost + ' mana. ' : '') +
        'Timing and boss effects need an in-game test.'
    );
  if (test.warnings.some(w => w !== 'Check available points.'))
    return unranked('Check the PoB2 warning first.');
  if (!test.observed) return unranked('Source needs confirmation.');
  if (resist.some(k => delta(k) < 0) || delta('Life') < 0 || ehp < -0.01 || delta('Skill DPS') < -0.01)
    return unranked('Trade-off · a damage or defence stat falls.');
  if (mana > 0 && dps < 0.01) return unranked('Higher mana cost without a measured main skill gain.');
  if (fixed && priority !== 'damage')
    return {
      test,
      band: 3,
      value: fixed,
      reason: 'Closes ' + Number(fixed.toFixed(2)) + ' points of negative resistance.'
    };
  const gains = [
    { value: dps, label: main + ' DPS', preferred: priority === 'damage' },
    { value: ehp, label: 'effective hit pool', preferred: priority === 'defence' }
  ]
    .filter(g => g.value >= 0.005)
    .sort((a, b) => Number(b.preferred) - Number(a.preferred) || b.value - a.value);
  if (!gains.length) return unranked('No measurable gain in the ranking stats.');
  const gain = gains[0];
  return {
    test,
    band: gain.preferred ? 2 : 1,
    value: gain.value,
    reason:
      '+' +
      Number(gain.value.toFixed(2)) +
      '% ' +
      gain.label +
      (mana > 0 ? ' · +' + mana + ' mana per use' : '')
  };
}

/** Rank comparable trials against their own baselines, excluding unsupported results. */
export function rankTrials(proof, priority = 'balanced') {
  const sorted = proof.tests
    .map(t => evaluate(t, proof.skill, priority))
    .sort((a, b) => b.band - a.band || b.value - a.value);
  proof.tests = sorted.map(({ test, reason, band }, i) => {
    delete test.rank;
    if (band) test.rank = i + 1;
    test.reason = reason;
    return test;
  });
  if (sorted.length)
    proof.ranking =
      priority === 'damage'
        ? 'Main skill DPS first, then effective hit pool.'
        : 'Negative resistances first, then ' +
          (priority === 'defence'
            ? 'effective hit pool, then main skill DPS.'
            : 'the larger % gain in effective hit pool or main skill DPS.');
  return proof;
}

// Reorder existing measurements without another search, calculation or passive edit.
export function rerank(report, priority) {
  const proof = report?.pob;
  if (!proof?.ranking) return;
  rankTrials(proof, priority);
  const best = proof.tests.find(t => t.rank === 1);
  if (report.mode === 'techniques' && report.ideas?.length && best?.ideaTitle) {
    const index = report.ideas.findIndex(i => i.title === best.ideaTitle);
    if (index < 0) return;
    const [idea] = report.ideas.splice(index, 1);
    report.ideas.unshift(idea);
    report.answer = idea.change;
    report.answerIds = idea.sourceIds;
    report.verdict = 'techniques-found';
    if (report.planUpdate?.index !== undefined) {
      const prior = report.planUpdate.index;
      report.planUpdate.index = prior === index ? 0 : prior < index ? prior + 1 : prior;
    }
  } else if (!report.mode && proof.originalAnswer) {
    report.answer = best?.advice || proof.originalAnswer;
  }
}
