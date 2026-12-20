import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { generateFilter } from '../lib/filter.mjs';
import { gameExports } from '../lib/game-exports.mjs';
import { makePlanner, readPlannerIds } from '../lib/planner.mjs';
import { workspace } from '../lib/workspace.mjs';
import { prepareFixture } from '../test-support/fixture.mjs';

async function setup(t) {
  const fixture = await prepareFixture();
  t.after(fixture.cleanup);
  const db = workspace(fixture.directory);
  const files = gameExports({ ...fixture, db });
  const selection = () => ({ version: db.read().version, id: fixture.id });
  const configure = options => db.act({ ...selection(), op: 'configure', options });
  return { ...fixture, db, files, selection, configure };
}

test('saving a plan writes no game files without opt-in and respects either opt-out', async t => {
  const { gameFolder, files, selection, allocations, configure } = await setup(t);
  async function save(settings) {
    const result = await files.tree('/api/save-tree', { ...selection(), ids: allocations, settings });
    assert.deepEqual(result.files, {});
    assert.deepEqual(result.state.builds[0].treePlan.ids, allocations);
    assert.deepEqual(await readdir(gameFolder), []);
  }
  await save();
  await save({ autoExport: true });
  await configure({ autoExport: false });
  await save({ autoExport: true });
  await configure({ autoExport: true });
  await save({ autoExport: false });
});

test('manual previews and opted-in saves use the selected plan and the same build preferences', async t => {
  const { files, selection, allocations, configure, db } = await setup(t);
  const character = db.read().builds[0].character;
  await configure({ autoExport: true, stage: 'endgame', focus: 'bows', goalGem: false });
  const ids = [...allocations, 14];
  const saved = await files.tree('/api/save-tree', { ...selection(), ids });
  const planner = await files.tree('/api/planner', selection());
  const filter = files.filter('/api/filter', selection());
  assert.equal(await readFile(saved.files.planner.path, 'utf8'), planner.content);
  assert.equal(await readFile(saved.files.filter.path, 'utf8'), filter.content);
  assert.deepEqual(
    planner.plan.passives.map(entry => entry.id),
    ids.map(id => 'fixture' + id)
  );
  assert.doesNotMatch(planner.content, /Eviscerate/);
  assert.equal(filter.focus, 'bows');
  assert.equal(filter.stage, 'endgame');
  const changed = await files.tree('/api/planner', { ...selection(), goal: true });
  assert.match(changed.content, /SkillGemEviscerate/);
  assert.equal(files.filter('/api/filter', { ...selection(), focus: 'auto' }).focus, 'swords');
  assert.deepEqual(db.read().builds[0].character, character);
});

test('inactive planner stages with unavailable passives do not block a complete comparison', async () => {
  const tree = { nodes: { 1: { skill: 1, stringId: 'available' }, 2: { skill: 2, stringId: 'later' } } };
  const text = JSON.stringify({
    name: 'Stages',
    passives: ['available', { id: 'unknown', level_interval: [41, 100] }, { id: 'later', level_interval: 41 }]
  });
  const compare = level => readPlannerIds({ game: 'Path of Exile 2' }, text, { tree, level });
  const early = await compare(35);
  assert.deepEqual(early.ids, [1]);
  assert.equal(early.partial, false);
  const late = await compare(41);
  assert.deepEqual(late.ids, [1, 2]);
  assert.equal(late.partial, true);
  for (const level of [0, 101, 40.5]) await assert.rejects(compare(level), /level/);
});

test('a comparison skips implicit starts and flags IDs outside the character’s visible tree', async () => {
  const tree = {
    nodes: {
      1: { skill: 1, stringId: 'start' },
      2: { skill: 2, stringId: 'active' },
      3: { skill: 3, stringId: 'hidden' }
    }
  };
  const graph = { start: [1], nodes: [{ id: 1 }, { id: 2 }] };
  const text = JSON.stringify({
    name: 'Choices',
    passives: ['start', 'active', { id: 'hidden', weapon_set: 1 }]
  });
  const parsed = await readPlannerIds({ game: 'Path of Exile 2' }, text, { tree, graph });
  assert.deepEqual(parsed.ids, [2]);
  assert.deepEqual(parsed.weaponSets[1], []);
  assert.equal(parsed.partial, true);
  assert.match(parsed.warnings.join(' '), /1 planner node could/);
});

test('the planner keeps swap and primary weapon hints separate and reports an unsupported third set', async t => {
  const { db, pobInstall } = await setup(t);
  const build = db.read().builds[0];
  await writeFile(
    join(pobInstall, 'Data', 'InventorySlots.lua'),
    [
      'return {',
      '  ["Weapon 1"] = { id = "Primary", slot_x = 0 },',
      '  ["Weapon 1 Swap"] = { id = "Alternate", slot_x = 0 },',
      '}'
    ].join('\n')
  );
  build.gear = [
    'Weapon 1 (set 3) — Private third | Physical Damage 70-80',
    'Weapon 1 (set 2, active) — Private swap',
    '  Physical Damage: 20-30',
    'Weapon 1 (set 1) — Private primary | Physical Damage 40-50',
    'Boots — Private boots'
  ].join('\n');
  const result = await makePlanner(build, { install: pobInstall });
  const [swap, primary] = result.plan.inventory_slots;
  assert.equal(swap.inventory_id, 'Alternate');
  assert.match(swap.additional_text, /20–30/);
  assert.equal(primary.inventory_id, 'Primary');
  assert.match(primary.additional_text, /40–50/);
  assert.doesNotMatch(result.content, /Private|70–80/);
  assert.match(result.warnings.join(' '), /weapon set 3/);
  assert.match(result.warnings.join(' '), /inventory mappings/);
});

test('automatic weapon focus follows the selected main skill ahead of alternate sword skills', () => {
  const build = {
    game: 'Path of Exile 2',
    level: 72,
    skills: 'Perforate\nMain - Galvanic Shards (level 12) + Support',
    goal: 'Eviscerate'
  };
  const filter = generateFilter(build);
  assert.equal(filter.focus, 'crossbows');
  assert.equal(filter.stage, 'endgame');
  assert.doesNotMatch(filter.content, /Sword|Greentusk|Eviscerate/);
  assert.equal(generateFilter(build, { focus: 'swords' }).focus, 'swords');
});
