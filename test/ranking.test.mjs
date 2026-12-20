import assert from 'node:assert/strict';
import test from 'node:test';
import { rankTrials, rerank } from '../lib/ranking.mjs';
import { reviewTrials } from '../lib/research.mjs';
import { prepareProof } from '../lib/recommendations.mjs';
import { rememberFuture } from '../lib/future-techniques.mjs';

const base = { 'Skill DPS': 100, 'Effective hit pool': 900, 'Lightning resist (%)': -10, Life: 800 };
function trial(label, delta = {}, other = {}) {
  return {
    label,
    skill: 'Attack',
    observed: true,
    before: base,
    after: { ...base, ...delta },
    warnings: [],
    ...other
  };
}
test('balance, defence and damage settings sort independent gains and keep unsafe cases unranked', () => {
  for (const [priority, order] of [
    ['balanced', 'RDA'],
    ['defence', 'RAD'],
    ['damage', 'DAR']
  ]) {
    const tests = [
      trial('D', { 'Skill DPS': 120 }),
      trial('A', { 'Effective hit pool': 990 }),
      trial('R', { 'Lightning resist (%)': 5, 'Effective hit pool': 940 }),
      trial('X', { 'Skill DPS': 400 }, { future: true }),
      trial('Y', { 'Skill DPS': 310, Life: 750 }),
      trial('Z', { 'Skill DPS': 500 }, { skill: 'Other' }),
      trial('W', { 'Skill DPS': 620 }, { warnings: ['Requires level 60'] }),
      trial('Q', { 'Skill DPS': 700 }, { observed: false })
    ];
    const r = rankTrials({ tests, skill: 'Attack' }, priority);
    assert.equal(
      r.tests
        .filter(t => t.rank)
        .map(t => t.label)
        .join(''),
      order
    );
  }
});
test('only validated citations can supply a candidate, even when the source list was filtered', () => {
  const source = { link: 'https://guide.com/build', stage: 'now', evidence: 'observed' };
  const c = { sourceIndex: 1, advice: 'Try life', tradeoff: 'Lose damage', simulation: { kind: 'modifier' } };
  const reply = {
    sources: [{ link: 'https://other.com/page' }, source],
    candidates: [{ ...c, sourceIndex: 0 }, c, { ...c, sourceIndex: -1 }]
  };
  assert.deepEqual(
    reviewTrials(reply, [source]).map(t => t.link),
    [source.link]
  );
});
test('an invalid option cannot displace a working one or expose local instructions', async () => {
  const menu = {
    main: 1,
    slots: ['Boots'],
    skills: [
      { name: 'Attack', id: 1, enabled: true, gems: [{ id: 1, name: 'Attack', enabled: true, level: 4 }] }
    ]
  };
  const compare = async (db, data, signal, c) => {
    if (!c) return menu;
    if (c.skill?.level === 7) throw new Error('secret');
    const { before, after, skill, warnings } = trial(
      'Attack',
      c.mod ? { 'Lightning resist (%)': 10 } : c.skill ? { 'Skill DPS': 120 } : {}
    );
    return { before, after, skill, warnings };
  };
  const p = await prepareProof(compare, {}, {}, new AbortController().signal, {});
  const report = {
    candidates: [
      {
        simulation: { kind: 'level', skill: 'Attack', gem: 'Attack', amount: 7 },
        advice: 'Attack 7',
        observed: true
      },
      {
        simulation: { kind: 'level', skill: 'Attack', gem: 'Attack', amount: 5 },
        advice: 'Attack 5',
        observed: true
      },
      {
        simulation: { kind: 'modifier', slot: 'Boots', stat: 'lightning', amount: 20 },
        advice: 'Boots +20 lightning',
        observed: true
      }
    ]
  };
  const proof = await p.verify(report, 'review');
  assert.equal(proof.tests.length, 2);
  assert.equal(proof.tests[0].rank, 1);
  assert.equal(report.answer, 'Boots +20 lightning');
  assert.doesNotMatch(JSON.stringify([proof, report]), /secret|simulation/);
});
test('multiple future ideas from one request can be removed independently', () => {
  const build = {};
  const report = {
    date: '2026-12-19T10:00:00.000Z',
    mode: 'techniques',
    sources: [{ status: 'discovery', evidence: 'observed', link: 'https://guide.com/build' }],
    ideas: ['A', 'B'].map(title => ({
      title,
      change: title,
      sourceIds: [0],
      origin: 'player',
      applicability: 'later',
      minLevel: 50
    }))
  };
  rememberFuture(build, report);
  assert.equal(new Set(build.futureTechniques.map(item => item.date)).size, 2);
});

test('switching priority reorders existing recommendations without changing their numbers', () => {
  const report = {
    origin: 'live',
    pob: {
      skill: 'Attack',
      ranking: 'balanced',
      originalAnswer: 'Baseline',
      tests: [
        trial('A', { 'Skill DPS': 120 }, { advice: 'More damage' }),
        trial('B', { 'Effective hit pool': 990 }, { advice: 'More defence' })
      ]
    }
  };
  rerank(report, 'defence');
  assert.equal(report.answer, 'More defence');
  rerank(report, 'damage');
  assert.equal(report.answer, 'More damage');
  assert.equal(report.pob.tests[0].after['Skill DPS'], 120);
});
