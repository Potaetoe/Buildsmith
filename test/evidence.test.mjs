import test from 'node:test';
import assert from 'node:assert/strict';
import { recentEvidence, remember } from '../lib/discoveries.mjs';
import { budgetJob } from '../lib/search-budget.mjs';
import { guidedChecks, discoveries } from '../public/reports.js';

const time = Date.parse('2026-11-01T04:00:00Z');
const source = {
  link: 'https://poe2db.tw/us/Skill',
  summary: 'One mechanic',
  evidence: 'observed',
  status: 'discovery'
};
function fixture() {
  const b = {
    game: 'Path of Exile 2',
    level: 35,
    character: { date: 'snapshot' },
    treePlan: { date: 'plan' },
    news: {
      mode: 'impact',
      date: new Date(time).toISOString(),
      answer: 'Keep playing.',
      ideas: [],
      sources: [
        source,
        source,
        ...[
          { cached: true },
          { status: 'theory' },
          { supersededBy: 'update' },
          { evidence: 'cited' },
          { status: 'upcoming' }
        ].map((fields, i) => ({ ...source, link: source.link + i, ...fields }))
      ]
    }
  };
  remember(b, 'news');
  return b;
}

test('only recent observed source notes for this setup survive a round trip', () => {
  const b = JSON.parse(JSON.stringify(fixture()));
  assert.equal(recentEvidence(b, time + 86399999).length, 1);
  assert.deepEqual(recentEvidence(b, time + 86400000), []);
  assert.deepEqual(recentEvidence(b, time - 1), []);
  for (const change of [
    { level: 36 },
    { goal: 'new' },
    { rotation: 'new' },
    { patch: 'new' },
    { character: { date: 'other' } },
    { treePlan: { date: 'other' } }
  ]) {
    assert.deepEqual(recentEvidence({ ...b, ...change }, time), []);
  }
  b.discoveries[0].superseded = true;
  assert.deepEqual(recentEvidence(b, time), []);
});

test('source corrections remove notes even when other pages in the report survive', () => {
  const b = fixture();
  b.news = {
    ...b.news,
    date: new Date(time + 1).toISOString(),
    sources: [{ ...source, status: 'live', supersededBy: 'new' }]
  };
  remember(b, 'news');
  assert.equal(b.discoveries.at(-1).superseded, false);
  assert.deepEqual(recentEvidence(b, time + 1), []);
});

test('the three visible limits match enforcement and the answer precedes another request', () => {
  const b = fixture();
  const cards = guidedChecks(b).split('<small>').slice(1);
  ['impact', 'techniques', 'review'].forEach((mode, i) => {
    assert.ok(cards[i].startsWith('Up to ' + budgetJob({ system: '' }, mode).limit + ' searches'));
  });
  const html = discoveries(b);
  assert.ok(
    html.includes('Keep playing.') && html.indexOf('Keep playing.') < html.indexOf('Run another check')
  );
});
