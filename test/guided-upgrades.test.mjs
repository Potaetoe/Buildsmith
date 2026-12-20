import test from 'node:test';
import assert from 'node:assert/strict';
import { routines, sequenceCost, resourceBalance } from '../public/rotation.js';
import { targetResult } from '../public/compare.js';
import { discoveries, measurement } from '../public/reports.js';
import { missingRequirements, milestones } from '../lib/future-techniques.mjs';
import { trialBatch } from '../lib/trial-batch.mjs';

test('sequences separate packs, boss and fallback while keeping repeated casts', () => {
  const names = ['Arc', 'Arc Burst', 'Guard'];
  const rows = routines('Packs: Arc Burst then Arc. Bosses: Guard → Arc → Arc. Repeat. Arc', names);
  assert.deepEqual(
    rows.map(r => r.steps),
    [
      ['Arc Burst', 'Arc'],
      ['Guard', 'Arc', 'Arc']
    ]
  );
  assert.deepEqual(sequenceCost(rows[1].steps, [{ name: 'Arc', mana: 4 }]), { mana: 8, unknown: ['Guard'] });
  assert.deepEqual(sequenceCost(['Guard'], [{ name: 'Guard', mana: 0 }]), { mana: 0, unknown: [] });
  assert.deepEqual(
    sequenceCost(
      ['Arc'],
      [
        { name: 'Arc', mana: 2 },
        { name: 'Arc', mana: 4 }
      ]
    ).unknown,
    ['Arc']
  );
});
test('resource checks respect spending order and reject invalid amounts', () => {
  assert.deepEqual(resourceBalance([-2, 3]), { required: 2, net: 1 });
  assert.deepEqual(resourceBalance([3, -2]), { required: 0, net: 1 });
  assert.equal(resourceBalance([NaN]), null);
});
test('only unreserved Spirit counts and all three attributes gate rechecks', () => {
  const gate = milestones({ minStrength: 15, minIntelligence: 10, minDexterity: 12, freeSpirit: 30 });
  const fields = { level: '20', skills: '' };
  const b = {
    character: {
      fields,
      pobTotals: 'PoB totals (saved configuration) - Str 14, Dex 11, Int 9, Spirit 90, Spirit Unreserved -1'
    }
  };
  assert.equal(missingRequirements(b, gate).length, 4);
  b.character.pobTotals =
    'PoB totals (saved configuration) - Str 15, Dex 12, Int 10, Spirit 90, Spirit Unreserved 30';
  assert.deepEqual(missingRequirements(b, gate), []);
  delete b.character.pobTotals;
  assert.match(missingRequirements(b, gate).join(' '), /30 free Spirit \(unknown\)/);
  assert.throws(() => milestones({ freeSpirit: -1 }));
});
test('old reminders recognize explicit requirements without using item modifiers as totals', () => {
  const gate = {
    requiredSkills: [],
    requiredGear: [],
    requirements: 'Reach 48 Dexterity and make 30 Spirit available.'
  };
  assert.deepEqual(missingRequirements({ gear: '+55 to Dexterity' }, gate), [
    '48 Dexterity (unknown)',
    '30 free Spirit (unknown)'
  ]);
});
test('one batch keeps positions when an individual trial fails', async () => {
  const calls = [];
  const run = trialBatch(
    {
      batch: async (d, r, s, rows) => {
        calls.push(rows);
        return [2, null, 6];
      }
    },
    {},
    {},
    new AbortController().signal
  );
  const outcomes = await Promise.allSettled([1, 2, 3].map(run));
  assert.deepEqual(calls, [[1, 2, 3]]);
  assert.deepEqual(
    outcomes.map(r => r.value),
    [2, undefined, 6]
  );
  assert.equal(outcomes[1].status, 'rejected');
});
test('batch failure falls back locally and cancellation prevents additional work', async () => {
  const ctrl = new AbortController(),
    compare = {
      batch: async () => {
        throw new Error('engine');
      }
    };
  let calls = 0;
  const run = trialBatch(compare, {}, {}, ctrl.signal, async n => {
    calls++;
    return n;
  });
  assert.deepEqual(await Promise.all([1, 2].map(run)), [1, 2]);
  ctrl.abort();
  await assert.rejects(run(3));
  assert.equal(calls, 2);
});
test('gear highlights losses and rejects a different baseline or combined trial', () => {
  const before = { Life: 80, Strength: 15 };
  const target = {
    target: { slot: 'Boots', line: '+10 to maximum Life' },
    skill: 'Arc',
    before,
    after: { Life: 90 }
  };
  const swap = { before, after: { Life: 90, Strength: 12 }, warnings: [], skill: 'Arc' };
  const gear = { slot: 'Boots' };
  assert.match(targetResult(target, swap, { gear }), /check trade-offs.*Strength 15 → 12/);
  assert.match(targetResult(target, { ...swap, before: { Life: 50 } }, { gear }), /could not be matched/);
  assert.match(targetResult(target, swap, { gear, plan: true }), /Test only/);
});
test('archived findings reopen read only with source provenance and no executable picks', () => {
  const history = {
    date: '2026-01-01',
    mode: 'impact',
    answer: 'Earlier finding',
    verdict: 'reported',
    answerIds: [0],
    sources: [
      { title: 'Test guide', link: 'https://poe2db.tw/us/Arc', status: 'discovery', evidence: 'observed' }
    ],
    ideas: [{ title: 'Option', passiveIds: [1] }]
  };
  const html = discoveries(
    {
      game: 'PoE2',
      savedChecks: { impact: history },
      news: { date: '2026-02-01', mode: 'techniques', ideas: [], sources: [] }
    },
    { savedMode: 'impact', preferences: { cloud: false } }
  );
  assert.match(html, /Earlier finding/);
  assert.match(html, /Community evidence/);
  assert.doesNotMatch(html, /apply-idea|explore-news|view-idea/);
});
test('unsupported review options show their limits and cannot be ranked', () => {
  const html = measurement({
    tests: [],
    unmeasured: [{ advice: 'Try <skill>', tradeoff: 'Timing', observed: false }]
  });
  assert.match(html, /Needs an in-game test · Try &lt;skill&gt;/);
  assert.doesNotMatch(html, /Try first/);
});
