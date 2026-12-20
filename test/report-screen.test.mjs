import test from 'node:test';
import assert from 'node:assert/strict';
import { discoveries, measurement, proposal } from '../public/reports.js';

const game = 'Path of Exile 2';

function trial() {
  return {
    label: 'Boots',
    skill: 'Strike',
    rank: 1,
    target: { slot: 'Boots' },
    before: { Life: 90 },
    after: { Life: 100 },
    warnings: []
  };
}

function character() {
  return {
    game,
    character: { date: 'today', fields: {} },
    research: {
      origin: 'live',
      date: '2026-04-01',
      snapshot: 'today',
      answer: 'Replace the boots.',
      pob: { tests: [trial()], costs: [{ name: 'Strike', mana: 3 }] }
    }
  };
}

test('included research leaves the quick check and live questions immediately visible', () => {
  const build = { game, research: { origin: 'starter', date: '2026-01-01', answer: 'An example.' } };
  const html = discoveries(build);
  assert.match(html, /<h2>Review<\/h2>[\s\S]*Quick check[\s\S]*What changed\?[\s\S]*An example\./);
  assert.match(html, /What am I missing\?/);
  assert.doesNotMatch(html, /Run another check|data-act="review-character"/);
  const offline = discoveries(build, { preferences: { cloud: false } });
  assert.match(offline, /Quick check[\s\S]*Live checks are off[\s\S]*An example\./);
  assert.doesNotMatch(offline, /data-act="(?:explore-news|research|review-character)"/);
});

test('a read-only archive cannot inherit a live gear target, plan action or rotation panel', () => {
  const build = character();
  build.savedChecks = { impact: { date: '2026-03-01', answer: 'Older answer', sources: [] } };
  const plan = '<button data-act="apply-picks">Apply</button>';
  const latest = discoveries(build, { plan });
  assert.match(latest, /data-act="target-item"/);
  assert.match(latest, /data-rotation="review"/);
  assert.match(latest, /data-act="apply-picks"/);
  const archived = discoveries(build, { savedMode: 'impact', plan });
  assert.match(archived, /Latest result[\s\S]*Read only[\s\S]*Older answer/);
  assert.doesNotMatch(
    archived,
    /Replace the boots|target-item|apply-picks|data-rotation|review-character|explore-news/
  );
});

test('the last saved check still has a return action after a broader search', () => {
  const build = {
    game,
    news: { mode: 'overview', date: '2026-04-01', answer: 'League news' },
    savedChecks: { techniques: { mode: 'techniques', date: '2026-03-01', answer: 'Earlier technique' } }
  };
  const archived = discoveries(build, { savedMode: 'techniques' });
  assert.match(archived, /data-act="saved-check" data-value=""[^>]*>.*Latest result/);
  assert.match(archived, /Earlier technique/);
  assert.doesNotMatch(archived, /League news/);
  assert.match(discoveries(build, { savedMode: '' }), /League news/);
});

test('a running request exposes one stop control and a failed request restores the saved answer', () => {
  const build = character();
  const pending = discoveries(build, { busy: true, requestMode: 'news', newsMode: 'techniques' });
  assert.equal(pending.match(/data-act="stop"/g)?.length, 1);
  assert.match(pending, /id="news-elapsed"/);
  assert.doesNotMatch(pending, /target-item|review-character|explore-news/);
  const failed = discoveries(build, {
    lastError: 'Failed <request>',
    lastMode: 'research',
    lastCharacterReview: true
  });
  assert.match(failed, /Failed &lt;request&gt;[\s\S]*Retry review[\s\S]*Replace the boots/);
  assert.doesNotMatch(failed, /<request>/);
});

test('a stale import removes live comparison controls and preserves the measured numbers', () => {
  const build = character();
  build.character.date = 'new';
  const html = discoveries(build);
  assert.match(html, /Your build has changed/);
  assert.match(html, /Life 90 → 100/);
  assert.doesNotMatch(html, /target-item|data-rotation/);
});

test('partial older measurements and field previews do not leak raw markup or missing stats', () => {
  const html = measurement({ stats: { 'Skill DPS': 0 }, tests: [trial()] });
  assert.match(html, /0 DPS/);
  assert.doesNotMatch(html, /undefined life|NaN|target-item/);
  const message = {
    id: 'x" onclick="bad',
    status: 'pending',
    changes: { skills: '<sample>', 'bad" key': 'not editable' }
  };
  const preview = proposal(message, {});
  assert.match(preview, /&lt;sample&gt;/);
  assert.doesNotMatch(preview, /" onclick="|<sample>|not editable/);
});
