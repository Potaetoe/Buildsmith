import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { calcSource } from '../lib/calc-source.mjs';
import { scan } from '../lib/roster.mjs';
import { parseSavedCharacter } from '../lib/importer.mjs';
import { enrichTree } from '../lib/pobtree.mjs';

const xml = `<PathOfBuilding2><Build className="Duelist" level="35"/>
<Items><Item id="1">Rarity: RARE
Sample Step
Iron Greaves
Item Level: 22
Implicits: 0
+15 to maximum Life</Item><Slot name="Boots" itemId="1"/></Items>
<Skills><Skill><Gem nameSpec="Attack" level="8"/><Gem nameSpec="Support" level="1"/></Skill></Skills>
<Tree><Spec treeVersion="1_0" nodes="10,11,12"/></Tree></PathOfBuilding2>`;

async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(), 'buildsmith-compare-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const folders = { poe2: [home] };
  await mkdir(join(home, 'TreeData', '1_0'), { recursive: true });
  await writeFile(
    join(home, 'TreeData', '1_0', 'tree.lua'),
    'return {nodes={[10]={classesStart={}},[11]={isAscendancyStart=true},[12]={},[13]={}}}'
  );
  await writeFile(join(home, 'Fixture.xml'), xml);
  const { summary } = Array.from((await scan(folders, 'poe2')).entries.values())[0];
  const saved = parseSavedCharacter({ game: summary.game, text: xml });
  const c = await enrichTree({ ...summary, ...saved }, home);
  return { c, home, read: (character = c) => calcSource({ character }, folders, home) };
}

test('calculation reads only the current, linked XML by opaque key', async t => {
  const { c, read } = await fixture(t);
  assert.deepEqual(await read(), { xml, source: 'Fixture' });
  for (const change of [
    { source: 'file' },
    { key: '../Fixture.xml' },
    { modified: 'yesterday' },
    { fields: { ...c.fields, level: '34' } }
  ]) {
    await assert.rejects(read({ ...c, ...change }), { status: 409 });
  }
});

test('game import validates saved items, linked skills and nodes, excluding quest flags and class roots', async t => {
  const { c, home, read } = await fixture(t);
  c.fromGame = true;
  c.fields.gear = 'Boots - Sample Step / Iron Greaves (Rare, ilvl 22) | Boots | +15 to maximum Life';
  c.fields.skills = 'Attack (Level 8) + Support';
  c.tree.ids = [12, 999];
  assert.equal((await read()).xml, xml);
  for (const change of [
    { level: '36' },
    { className: 'Monk' },
    { skills: 'Attack (Level 8)' },
    { skills: 'Attack (Level 9) + Support' },
    { gear: c.fields.gear.replace('+15', '+12') },
    { gear: c.fields.gear.replace('Sample', 'Another') }
  ]) {
    await assert.rejects(read({ ...c, fields: { ...c.fields, ...change } }), { status: 409 });
  }
  await assert.rejects(read({ ...c, tree: { ...c.tree, ids: [13, 999] } }), { status: 409 });
  await writeFile(join(home, 'Second.xml'), xml);
  await assert.rejects(read(), /No single matching/);
});
