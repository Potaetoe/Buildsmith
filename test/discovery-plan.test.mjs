import test from 'node:test';
import assert from 'node:assert/strict';
import { discoveryPlan, shortlist, techniqueHistory } from '../lib/discovery-plan.mjs';
import { remember } from '../lib/discoveries.mjs';
import { duplicateTechnique } from '../lib/novelty.mjs';
import { budgetJob } from '../lib/search-budget.mjs';

const sample = n => ({
  title: 'Option ' + n,
  addition: 'Support ' + n,
  steps: ['Cast'],
  change: 'Link Support ' + n + ' to Cast.',
  applicability: 'now',
  sourceIds: [0],
  confidence: 'medium'
});

test('older useful interactions survive eviction, restart and a rewritten title', () => {
  const b = {};
  for (let n = 0; n < 24; n++) {
    b.news = {
      mode: 'techniques',
      date: new Date(2026, 0, n + 1).toISOString(),
      answer: 'Try ' + n,
      ideas: [sample(n)],
      sources: [{ link: 'https://poe2db.tw/us/Example' + n }]
    };
    remember(b, 'news');
  }
  assert.equal(b.discoveries.length, 6);
  assert.equal(b.pastTechniques.length, 16);
  const restored = JSON.parse(JSON.stringify(b));
  const history = techniqueHistory(restored);
  const again = { ...sample(2), title: 'A better opening', change: 'Use Support 2 with Cast.' };
  assert.equal(duplicateTechnique(again, {}, history), 'discovered');
  assert.equal(
    duplicateTechnique({ ...again, steps: ['Other'], change: 'Use Support 2 on Other.' }, {}, history),
    undefined
  );
  const plan = discoveryPlan(
    { skills: 'Cast (Level 3) + Boost\nGuard (Level 4)', rotation: 'Cast then Guard' },
    history
  );
  assert.equal(plan.focus[0], 'Guard');
  assert.equal(plan.known.length, 22);
  assert.doesNotMatch(JSON.stringify(plan), /https|sourceIds|confidence/);
  restored.news = {
    mode: 'impact',
    date: '2026-03-05',
    answer: 'Correction',
    sources: [
      {
        link: 'https://poe2db.tw/us/Example2',
        status: 'live',
        evidence: 'observed',
        supersededBy: 'Correction'
      }
    ]
  };
  remember(restored, 'news');
  assert.equal(duplicateTechnique(again, {}, techniqueHistory(restored)), undefined);
});
test('a stronger late candidate can replace a renamed swap before the three PoB2 slots are used', () => {
  const sources = [
    { link: 'https://guide.org/page', evidence: 'observed', status: 'demonstration' },
    { link: 'https://rules.org/page', evidence: 'observed', status: 'discovery' }
  ];
  const best = { ...sample(4), sourceIds: [0, 1] };
  const same = { ...sample(4), title: 'Alternative title', change: 'Use Support 4 on Cast.' };
  const selected = shortlist(
    [{ ...sample(1), applicability: 'later' }, same, sample(2), sample(3), best],
    sources
  );
  assert.deepEqual(
    selected.map(i => i.title),
    ['Option 4', 'Option 2', 'Option 3']
  );
});
test('an eligible reminder is retained and the guided budgets stay fixed', () => {
  const reminder = { ...sample(5), revisitedDate: '2026-01-01' };
  assert.equal(shortlist([sample(1), sample(2), sample(3), reminder], [])[0], reminder);
  for (const [mode, target, limit] of [
    ['impact', 4, 6],
    ['techniques', 5, 12],
    ['review', 4, 10]
  ]) {
    const job = budgetJob({ system: '' }, mode);
    assert.equal(job.limit, limit);
    assert.ok(job.system.includes('at most ' + target + ' web tool calls'));
  }
});

test('a documented pack trigger can differ from a saved boss combo, but a relabeled repeat is skipped', () => {
  const profile = { skills: 'Guard\nRush', rotation: 'Packs: Rush then retreat. Bosses: Guard then Rush.' };
  const idea = {
    title: 'Quick opener',
    steps: ['Guard', 'Rush'],
    change: 'Hold Guard then Rush on packs.',
    timing: 'While holding Guard',
    rule: 'Rush can trigger during Guard',
    difference: 'Skip the windup',
    test: 'Alternate pack openings.'
  };
  assert.equal(duplicateTechnique(idea, profile), undefined);
  assert.equal(
    duplicateTechnique(
      { ...idea, change: 'Guard then Rush against bosses.', test: 'Compare boss attempts.' },
      profile
    ),
    'rotation'
  );
  assert.equal(duplicateTechnique({ ...idea, test: 'Compare attempts.' }, profile), 'rotation');
  assert.equal(duplicateTechnique({ ...idea, timing: '' }, profile), 'rotation');
  assert.equal(duplicateTechnique(idea, { ...profile, rotation: 'Guard then Rush.' }), 'rotation');
  assert.equal(
    duplicateTechnique(idea, { ...profile, rotation: 'Packs: Guard then Rush. Bosses: Rush.' }),
    'rotation'
  );
  assert.equal(
    duplicateTechnique(idea, profile, [{ ideas: [{ ...idea, title: 'Previous title' }] }]),
    'discovered'
  );
});
