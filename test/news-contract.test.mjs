import test from 'node:test';
import assert from 'node:assert/strict';
import { newsJob, newsProfile } from '../lib/news-job.mjs';
import { reportFrom } from '../lib/news-report.mjs';
import { focusedSchema, game } from '../lib/news-schema.mjs';

test('search passes anonymous choice groups while preserving order and keeping local metadata private', () => {
  const profile = newsProfile({
    game,
    level: '35',
    passives: 'Weapon set2 792004\nNodes 792005\n792006 - Bleeding',
    gear: 'Jewel at node 792007',
    notes: 'PRIVATE'
  });
  const candidates = [792010, 792010, 792011, undefined].map((choiceGroup, index) => ({
    id: 792001 + index,
    choiceGroup,
    name: 'Choice ' + index,
    stats: ['Bonus'],
    notes: 'PRIVATE'
  }));
  const before = structuredClone(candidates);
  const { prompt } = newsJob({ mode: 'techniques', profile, candidates });
  assert.doesNotMatch(prompt, /7920\d+|PRIVATE/);
  const { nearbyPassives, build } = JSON.parse(prompt);
  assert.equal(build.passives, 'Bleeding');
  assert.deepEqual(
    nearbyPassives.map(node => node.index),
    [0, 1, 2, 3]
  );
  assert.ok(nearbyPassives[0].choiceGroup);
  assert.equal(nearbyPassives[0].choiceGroup, nearbyPassives[1].choiceGroup);
  assert.notEqual(nearbyPassives[0].choiceGroup, nearbyPassives[2].choiceGroup);
  assert.ok(!Object.hasOwn(nearbyPassives[3], 'choiceGroup'));
  assert.deepEqual(candidates, before);
});

test('an omitted citation cannot resolve to an official page retained from a previous search', () => {
  const profile = { game, patch: '1.0' };
  const date = '2026-12-19T12:00:00Z';
  const link = 'https://poe2db.tw/us/Perforate';
  const player = {
    ...profile,
    status: 'discovery',
    title: 'Test',
    author: 'Player',
    published: '2026-12-01',
    link
  };
  const prior = {
    league: 'Fixture league',
    sources: [
      {
        ...player,
        author: 'Grinding Gear Games',
        status: 'live',
        evidence: 'observed',
        link: 'https://pathofexile2.com/community/post/100',
        summary: 'Old fixture change'
      }
    ]
  };
  const trace = {
    result: {
      ...profile,
      league: prior.league,
      sources: [player, null],
      verdict: 'affected',
      answerIds: [1]
    },
    urls: new Set([link]),
    searches: 1
  };
  const report = reportFrom(
    trace,
    profile,
    date,
    prior,
    { mode: 'impact' },
    { available: false, changes: [] }
  );
  assert.equal(report.sources[1].cached, true);
  assert.equal(report.verdict, 'uncertain');
  assert.deepEqual(report.answerIds, []);
  assert.equal(prior.sources[0].cached, undefined);
});

test('each news schema requires every declared field and excludes unrelated mode-specific properties', () => {
  function check(schema) {
    if (schema.type === 'array') return check(schema.items);
    if (schema.type !== 'object') return;
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(schema.required, Object.keys(schema.properties));
    for (const child of Object.values(schema.properties)) check(child);
  }
  for (const mode of ['overview', 'impact', 'techniques']) {
    const schema = focusedSchema(mode);
    check(schema);
    const fields = schema.properties;
    assert.equal('answerIds' in fields, mode !== 'overview');
    assert.equal('difference' in fields.ideas.items.properties, mode !== 'overview');
    assert.equal('minStrength' in fields.ideas.items.properties, mode === 'techniques');
    assert.equal('alreadyUsed' in fields, mode === 'techniques');
  }
});
