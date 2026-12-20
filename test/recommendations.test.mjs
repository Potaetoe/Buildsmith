import { rotationLabel, duplicateTechnique } from '../lib/novelty.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareProof, proposal, withSimulation } from '../lib/recommendations.mjs';
import { measurement } from '../public/reports.js';

const menu = {
  source: 'PRIVATE',
  main: 2,
  slots: ['Boots'],
  skills: [
    {
      id: 2,
      enabled: true,
      name: 'Attack',
      gems: [
        { id: 1, name: 'Attack', level: 3, enabled: true },
        { id: 2, name: 'Old', level: 1, enabled: true }
      ]
    }
  ]
};
const signal = new AbortController().signal;
const build = { character: { date: 'snapshot' }, treePlan: { version: '1_0', base: [2], ids: [2, 3] } };
const graph = {
  version: '1.0',
  start: [1],
  allocated: [2],
  edges: [
    [1, 2],
    [2, 3],
    [2, 4]
  ],
  nodes: [
    { id: 1 },
    { id: 2 },
    { id: 3, name: 'Damage', stats: [], eligible: true },
    { id: 4, name: 'Speed', stats: [], eligible: true }
  ]
};
const simulation = { kind: 'support', skill: 'Attack', gem: 'New', replace: 'Old' };
const mock = async (db, input, signal, change) => {
  if (!change) return menu;
  const damage = change.plan ? change.target.length * 10 : change.support ? 12 : 10;
  return {
    skill: 'Attack',
    before: { 'Skill DPS': 10, Life: 500 },
    after: { 'Skill DPS': damage, Life: 500 },
    warnings: []
  };
};
const start = (compare = mock) => prepareProof(compare, {}, { version: 1 }, signal, build, graph);
test('research gets measured stats, never a source path or runnable command', async () => {
  const { guide } = await start();
  const job = { schema: { properties: {}, required: [] }, prompt: '{}', system: '' };
  const next = withSimulation(job, guide);
  assert.equal(JSON.parse(next.prompt).pob.stats.Life, 500);
  assert.doesNotMatch(next.prompt, /PRIVATE/);
  assert.equal(next.schema.properties.candidates.items.properties.simulation.additionalProperties, false);
  assert.deepEqual(job.schema.required, []);
  assert.equal(withSimulation(job), job);
});
test('model changes are bound to the text, installed group and server-defined modifier', () => {
  const gear = { kind: 'modifier', slot: 'Boots', stat: 'life', amount: 20 };
  assert.equal(proposal(menu, gear, 'Boots +20 life').changes.mod.line, '+20 to maximum Life');
  assert.throws(() => proposal(menu, gear, 'Boots +25 life'));
  assert.throws(() => proposal(menu, gear, 'Boots +120 life'));
  assert.throws(() => proposal(menu, { ...gear, stat: '__proto__' }, 'Boots +20 life'));
  assert.throws(() => proposal(menu, { ...simulation, replace: 'Attack' }, 'Attack New'));
  assert.throws(() => proposal(menu, { ...simulation, kind: 'disable', gem: 'Attack' }, 'Attack'));
  assert.deepEqual(
    proposal(menu, { kind: 'level', skill: 'Attack', gem: 'Attack', amount: 4 }, 'Attack to level 4').changes
      .skill,
    { group: 2, gem: 1, enabled: true, level: 4 }
  );
});
test('measure only the accepted change and compare passive additions against the saved plan', async () => {
  const { verify } = await start();
  const report = {
    answer: 'Replace Old with New on Attack',
    simulation,
    treePicks: [{ id: 4, reason: 'Speed' }]
  };
  const proof = await verify(report, 'review');
  assert.equal(report.simulation, undefined);
  assert.equal(proof.tests[0].after['Skill DPS'], 12);
  assert.equal(proof.tests[1].before['Skill DPS'], 20);
  assert.equal(proof.tests[1].after['Skill DPS'], 30);
  assert.deepEqual(build.treePlan.ids, [2, 3]);
  assert.match(measurement(proof), /20 → 30/);
});
test('no usable change, failed simulation or future idea cannot be counted as measured', async () => {
  const { verify } = await start();
  for (const r of [
    {},
    { ideas: [{ applicability: 'later' }] },
    { ideas: [{ applicability: 'now' }], answer: 'Another idea' }
  ]) {
    const proof = await verify({ ...r, simulation }, 'techniques');
    assert.equal(proof.tests.length, 0);
    assert.match(measurement(proof), /Current build only/);
  }
  const missing = await start(async () => {
    throw new Error('PRIVATE');
  });
  const proof = await missing.verify({});
  assert.equal(proof.blocked, true);
  assert.doesNotMatch(measurement(proof), /PRIVATE/);
  assert.equal((await verify({ treePicks: [{ id: 999, reason: 'Invalid' }] }, 'review')).blocked, true);
});

test('a fallback attack after a repeat instruction is a separate routine', () => {
  const profile = {
    rotation: 'Bosses: Open, Strike, then Dash. Repeat when safe. Use Strike without charges.',
    skills: 'Open\nStrike\nDash'
  };
  const steps = ['Open', 'Dash', 'Strike'];
  assert.equal(rotationLabel(profile, steps), '');
  assert.equal(duplicateTechnique({ steps, change: steps.join(' then ') }, profile), undefined);
  assert.equal(rotationLabel(profile, ['Open', 'Strike', 'Dash']), 'Open → Strike → Dash');
});

test('a future swap measures a named replacement without claiming the support is owned', async () => {
  const { verify } = await start();
  const idea = {
    applicability: 'later',
    change: 'Acquire New and replace Old on Attack.',
    steps: ['Attack'],
    addition: 'New',
    requiredSkills: ['New']
  };
  const proof = await verify({ ideas: [idea] }, 'techniques');
  assert.equal(proof.tests[0].label, 'Attack · Old → New');
  assert.match(proof.note, /still need New/);
  const incomplete = await verify({ ideas: [{ ...idea, change: 'Try New on Attack.' }] }, 'techniques');
  assert.equal(incomplete.tests.length, 0);
});

test('a named active skill is checked for cost without simulating a boss rotation', async () => {
  const { verify } = await start(async (...args) => {
    const value = await mock(...args);
    if (args[3]?.active) {
      assert.deepEqual(args[3].active, { name: 'New', level: 7 });
      value.activeCost = 35;
    }
    return value;
  });
  const idea = {
    applicability: 'now',
    change: 'Acquire level 7 New on a free slot.',
    steps: ['New'],
    addition: 'New'
  };
  const p = await verify({ ideas: [idea] }, 'techniques');
  assert.match(p.tests[0].reason, /35 mana/);
  assert.equal(p.tests[0].rank, undefined);
});
test('future support uses its own name even when another idea comes first', async () => {
  const { verify } = await start();
  const lead = { applicability: 'now', change: 'Try timing.', addition: 'Different' };
  const other = {
    applicability: 'later',
    change: 'Replace Old with New on level 3 Attack.',
    steps: ['Attack'],
    addition: 'New',
    requiredSkills: ['New']
  };
  const p = await verify({ ideas: [lead, other] }, 'techniques');
  assert.equal(p.tests[0].label, 'Attack · Old → New');
  assert.doesNotMatch(p.note || '', /Different/);
});
