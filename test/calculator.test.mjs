import test from 'node:test';
import assert from 'node:assert/strict';
import { calculator, choices, validateChanges, summary } from '../lib/calculator.mjs';
import { comparisonResult } from '../public/compare.js';

const skills = ['Aura', 'Attack'].map((name, i) => ({
  id: i + 1,
  name,
  enabled: true,
  gems: [{ id: 1, name, enabled: true, level: 3 }]
}));
const menu = choices(
  { skills, main: 1, slots: ['Helmet', 'Boots', 'Flask 1'] },
  { rotation: 'Attack first', treePlan: {} },
  'Fixture'
);
test('comparison uses rotation and equipped slots, with no paths or arbitrary plan input', () => {
  assert.equal(menu.main, 2);
  assert.deepEqual(menu.slots, ['Helmet', 'Boots']);
  const gear = { slot: 'Boots', text: 'Rarity: Rare\nExample' };
  const skill = { group: 2, gem: 1, level: 4, enabled: true };
  assert.deepEqual(
    validateChanges({ main: 2, gear, skill, plan: true, add: [5], xml: 'x', exe: 'bogus' }, menu),
    { main: 2, gear, skill, plan: true }
  );
  for (const input of [
    {},
    { main: 9, gear },
    { plan: [1] },
    { gear: { ...gear, slot: 'Ring' } },
    { gear: { ...gear, text: 'bad' } },
    { skill: { ...skill, enabled: false } },
    { skill: { ...skill, group: 3 } },
    { skill: { ...skill, level: 2.1 } },
    { skill: { ...skill, level: 99 } }
  ]) {
    assert.throws(() => validateChanges({ main: 2, ...input }, menu));
  }
});

test('report flags requirements and resistance losses, keeping missing stats unknown', () => {
  const before = { Life: 900, CombinedDPS: 100, ColdResist: 4, Str: 50, MovementSpeedMod: 1.05 };
  const after = { Life: 880, CombinedDPS: 123, ColdResist: -2, Str: 40, ReqStr: 46 };
  const r = summary(
    { before, after, skill: '<Attack>', partial: true, mismatch: true, requiredLevel: 42 },
    { plan: true, add: [1], remove: {} },
    30
  );
  assert.equal(r.before['Movement speed (%)'], 105);
  assert.equal(r.after['Movement speed (%)'], undefined);
  const html = comparisonResult(r);
  for (const text of [
    '+23.0% DPS',
    '&lt;Attack&gt;',
    'level 42',
    '46 Str',
    'Cold resistance drops',
    '1 added',
    'modifiers',
    'defences',
    '—'
  ])
    assert.ok(html.includes(text), text);
  assert.ok(!html.includes('<Attack>'));
  for (const error of ['item', 'skill', 'gem']) assert.throws(() => summary({ error }, {}, 1));
});

test('comparison fails closed before opening files if the library changed or there is no engine', async () => {
  const compare = calculator({ install: '' });
  const db = { read: () => ({ version: 1, builds: [{ id: 'a', character: {} }] }) };
  const call = data => compare(db, data, new AbortController().signal);
  await assert.rejects(call({ version: 0 }), /changed/);
  await assert.rejects(call({ version: 1, id: 'x' }), /imported/);
  await assert.rejects(call({ version: 1, id: 'a' }), /Install PoB2/);
});
