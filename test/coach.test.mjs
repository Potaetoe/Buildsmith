import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { normalizeCharacter } from '../lib/character.mjs';
import { importCharacter } from '../lib/character-import.mjs';
import { generateFilter } from '../lib/filter.mjs';
import { experimentContext, recordExperiment } from '../lib/experiments.mjs';
import { workspace } from '../lib/workspace.mjs';
import { newsJob } from '../lib/news-job.mjs';
import { researchJob } from '../lib/research-job.mjs';
import { coach, localChecks, experimentButton, openExperiment } from '../public/coach.js';

for (const [name, skill, weapon, level, focus] of [
  ['Duelist', 'Perforate', 'Greatsword', 35, 'swords'],
  ['Monk', 'Ice Strike', 'Quarterstaff', 65, 'quarterstaves'],
  ['Mercenary', 'Galvanic Shards', 'Crossbow', 64, 'crossbows'],
  ['Ranger', 'Lightning Arrow', 'Bow', 42, 'bows'],
  ['Sorceress', 'Spark', 'Wand', 89, 'caster'],
  ['Witch', 'Skeletal Warrior', 'Sceptre', 21, 'caster'],
  ['Warrior', 'Boneshatter', 'Mace', 1, 'maces'],
  ['Huntress', 'Lightning Spear', 'Spear', 100, 'spears'],
  ['Unknown class', 'New skill', 'New weapon', 70, 'general']
]) {
  test('local import, rotation and filter · ' + name, () => {
    const c = normalizeCharacter('poe2', {
      id: 'fixture',
      name: 'Synthetic',
      class: name,
      level,
      equipment: [{ inventoryId: 'Weapon', typeLine: weapon }],
      skills: [
        { typeLine: skill, socketedItems: [{ support: true, typeLine: 'Example support' }] },
        { typeLine: 'Second skill' }
      ]
    });
    const b = importCharacter({ ...c, key: 'offline', source: 'file' }, null, { mode: 'new' });
    b.goal = 'Finish the next area';
    b.rotation = 'Packs: ' + skill;
    const filter = generateFilter(b);
    assert.equal(filter.focus, focus);
    assert.equal(filter.stage, level >= 65 ? 'endgame' : 'campaign');
    assert.doesNotMatch(filter.content, /^Hide\b/m);
    const initial = structuredClone(b);
    assert.match(localChecks(b, 'skills')[0].message, /Second skill/);
    assert.doesNotMatch(localChecks(b, 'skills')[0].message, /Example support/);
    assert.match(coach(b, 'gear'), /On this PC/);
    assert.deepEqual(b, initial);
    b.rotation += ' then Second skill';
    assert.match(localChecks(b, 'skills')[0].message, /all listed skill groups/);
  });
}

test('local checks respect imported fields, readiness, stale findings and actual saved totals', () => {
  const b = {
    goal: 'Level',
    skills: 'Edited only',
    rotation: 'Spark',
    character: {
      fields: { skills: 'Main - Spark (level 9) + Arc [off in weapon set 1]', gear: 'Boots — New boots' },
      pobTotals: 'PoB totals (saved configuration) - Life 1000, Lightning Resist -10%, Cold Resist 20%'
    },
    history: [
      {
        reason: 'Refreshed from Path of Building 2',
        changed: ['gear'],
        snapshot: { gear: 'Boots — Old boots' }
      }
    ],
    treePlan: { base: [10, 11], ids: [10, 12] },
    futureTechniques: [
      { title: 'Later', missing: ['Gem'] },
      { title: 'Ready', missing: [] }
    ],
    discoveries: [
      { current: false, ideas: [{ change: 'Stale', applicability: 'now' }] },
      { current: true, superseded: true, ideas: [{ change: 'Retired', applicability: 'now' }] }
    ]
  };
  assert.match(localChecks(b, 'gear')[0].message, /Lightning Resist -10%/);
  assert.match(localChecks(b, 'tips')[0].message, /Ready/);
  const html = coach(b);
  assert.match(html, /1 added, 1 removed/);
  assert.match(html, /Waiting for Gem/);
  assert.match(html, /changed gear lines · Boots/);
  assert.doesNotMatch(html, /Edited only|Stale|Retired|Arc|Cold Resist/);
  assert.match(coach({}), /No skills listed/);
});

test('linked results are server resolved, personal text never enters research and history remains editable', () => {
  const tip = { title: 'Swap', change: 'Try a different support', applicability: 'now' };
  const b = {
    level: '50',
    patch: '1.0',
    news: { ideas: [tip] },
    discoveries: [{ current: true, ideas: [tip] }]
  };
  assert.match(coach(b), /saved:0:0/);
  assert.match(experimentButton(0), /idea:0/);
  recordExperiment(b, {
    ref: 'saved:0:0',
    title: 'PRIVATE',
    notes: 'PRIVATE',
    measure: 'PRIVATE',
    outcome: 'worse'
  });
  assert.doesNotMatch(coach(b), /saved:0:0/);
  const ref = 'edit:' + b.experiments[0].id;
  recordExperiment(b, { ref, outcome: 'better', title: 'PRIVATE', notes: 'PRIVATE' });
  recordExperiment(b, { ref: 'new', title: 'PRIVATE <script>', measure: 'PRIVATE', outcome: 'failed' });
  assert.equal(b.experiments.length, 2);
  assert.deepEqual(experimentContext(b), [
    { title: tip.title, change: tip.change, outcome: 'better', patch: '1.0', level: '50', current: true }
  ]);
  assert.match(coach(b), /&lt;script&gt;/);
  assert.doesNotMatch(coach(b), /<script>/);
  b.level = '51';
  assert.equal(experimentContext(b)[0].current, false);
  assert.throws(() => recordExperiment(b, { ref: 'idea:0', outcome: 'unclear' }));
  assert.throws(() => recordExperiment(b, { ref: 'saved:9:0', outcome: 'better' }));
  assert.throws(() => recordExperiment(b, { ref: 'new', outcome: 'better', title: ' ' }));
  assert.throws(() => openExperiment(b, 'edit:missing', {}));
  recordExperiment(b, { ref, remove: true });
  assert.deepEqual(experimentContext(b), []);
  assert.match(coach(b), /saved:0:0/);
});

test('manual tests survive a restart on the right build, even with Codex disabled', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'buildsmith-local-check-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = workspace(dir, { seed: false }),
    id = db.read().builds[0].id;
  const act = (op, data) => db.act({ id, op, version: db.read().version, ...data });
  await act('configure', { options: { cloud: false, coachFocus: 'gear' } });
  await act('recordExperiment', { ref: 'new', title: 'Timing', outcome: 'same', measure: '45s twice' });
  await act('new', { build: { name: 'Other', game: 'Path of Exile 2' } });
  const state = workspace(dir, { seed: false }).read();
  assert.equal(state.builds[0].experiments, undefined);
  const b = state.builds.find(item => item.id === id);
  assert.equal(b.preferences.coachFocus, 'gear');
  assert.equal(b.experiments[0].measure, '45s twice');
  assert.deepEqual(experimentContext(b), []);
});

test('when enabled, research receives the latest eight outcomes without private test text', () => {
  const build = { game: 'Path of Exile 2', level: '35', news: { ideas: [] }, history: [] };
  for (let i = 0; i < 10; i++) {
    build.news.ideas.push({ title: 'Trial ' + i, change: 'Support ' + i });
    recordExperiment(build, { ref: 'idea:' + i, outcome: 'same', notes: 'PRIVATE' });
  }
  recordExperiment(build, { ref: 'idea:9', outcome: 'failed', measure: 'PRIVATE' });
  recordExperiment(build, { ref: 'new', outcome: 'better', title: 'PRIVATE' });
  build.history.unshift({ id: 'local', changed: ['notes'] });
  const outcomes = experimentContext(build);
  assert.equal(outcomes.length, 8);
  assert.deepEqual(
    outcomes.map(o => o.outcome),
    ['failed', ...Array(7).fill('same')]
  );
  assert.ok(outcomes.every(o => o.current));
  for (const job of [
    newsJob({ mode: 'techniques', profile: {}, candidates: [], outcomes }),
    researchJob({ build, outcomes })
  ]) {
    assert.deepEqual(JSON.parse(job.prompt).outcomes, JSON.parse(JSON.stringify(outcomes)));
    assert.doesNotMatch(job.prompt, /PRIVATE/);
  }
  build.history.unshift({ id: 'new', changed: ['gear'] });
  assert.ok(experimentContext(build).every(o => !o.current));
});
