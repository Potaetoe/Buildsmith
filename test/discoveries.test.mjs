import test from 'node:test';
import assert from 'node:assert/strict';
import { discoveryContext, remember, restoreDiscoveries } from '../lib/discoveries.mjs';

function fixture() {
  const source = { title: 'Guide', link: 'https://maxroll.gg/poe2/guide?utm_source=ignored' };
  const news = {
    profile: { rotation: 'A' },
    mode: 'techniques',
    date: '2026-01-01',
    answer: 'Test a combo',
    verdict: 'techniques-found',
    ideas: [{ title: 'Combo', change: 'A then B', steps: ['A', 'B'], passiveIds: [222] }],
    sources: [source, { link: 'https://maxroll.gg/guide?token=private' }]
  };
  return {
    news,
    rotation: 'A',
    notes: 'private',
    name: 'private',
    research: {
      origin: 'live',
      snapshot: 'old',
      date: '2025-12-01',
      answer: 'Check boots',
      sourceIds: [],
      actions: ['private']
    }
  };
}

test('migrate available reports once and carry only findings across checks', () => {
  const b = fixture();
  restoreDiscoveries(b);
  remember(b, 'news');
  const saved = JSON.parse(JSON.stringify(b));
  restoreDiscoveries(saved);
  const memory = discoveryContext(saved);
  assert.deepEqual(
    memory.map(r => r.mode),
    ['techniques', 'review']
  );
  assert.equal(memory[0].sources.length, 1);
  assert.doesNotMatch(JSON.stringify(memory), /private|utm_source|passiveIds|actions/);
  assert.equal(memory[0].current, true);
  saved.rotation = 'B then A';
  remember(saved, 'edit');
  assert.equal(saved.discoveries[0].current, false);
  assert.equal(discoveryContext(saved)[0].current, false);
  assert.deepEqual(discoveryContext({}), []);
});

test('weaker checks cannot displace the useful result and each category stays bounded', () => {
  const b = fixture();
  remember(b, 'news');
  for (const mode of ['techniques', 'impact']) {
    for (let n = 10; n < 22; n++) {
      b.news = { mode, date: '2026-02-' + n, answer: 'Unconfirmed ' + n, verdict: 'uncertain' };
      remember(b, 'news');
    }
  }
  assert.equal(b.discoveries.length, 12);
  assert.equal(discoveryContext(b).filter(r => r.ideas.length).length, 1);
  assert.ok(discoveryContext(b).some(r => r.mode === 'impact'));
});

test('retire a finding only on observed supersession and keep its history', () => {
  const b = fixture();
  remember(b, 'news');
  const replacement = { ...b.news.sources[0], status: 'live', supersededBy: 'https://maxroll.gg/poe2/new' };
  b.news = { mode: 'impact', date: '2026-03-04', answer: 'New info', sources: [replacement] };
  remember(b, 'news');
  assert.equal(discoveryContext(b).length, 2);
  replacement.evidence = 'observed';
  b.news.date = '2026-03-05';
  remember(b, 'news');
  assert.equal(b.discoveries.find(r => r.mode === 'techniques').superseded, true);
  assert.deepEqual(
    discoveryContext(b).map(r => r.mode),
    ['impact']
  );
});
