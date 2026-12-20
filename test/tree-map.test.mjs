import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { characterTree, enrichTree, localTree } from '../lib/pobtree.mjs';
import { treeAsset, treeMap } from '../lib/tree-map.mjs';

// Deliberately small, invented PoB data. No game installation or player data.
function lua(value) {
  if (typeof value !== 'object') return JSON.stringify(value);
  return (
    '{' +
    Object.entries(value)
      .map(([key, v]) => '[' + JSON.stringify(key) + ']=' + lua(v))
      .join(',') +
    '}'
  );
}
function node(skill, group, fields = {}) {
  return {
    skill,
    group,
    orbit: 0,
    orbitIndex: 0,
    name: 'Passive ' + skill,
    icon: 'blank',
    connections: {},
    ...fields
  };
}
const sprite = { x: 5, y: 1, w: 33, h: 33 };
function fakeTree() {
  return {
    tree: 'Default',
    classes: { 1: { name: 'Artisan', ascendancies: { 1: { name: 'Smith', internalId: 'Artisan1' } } } },
    constants: {
      orbitRadii: { 1: 0, 2: 5 },
      orbitAnglesByOrbit: { 1: { 1: 0 }, 2: { 1: 0, 2: Math.PI / 2 } }
    },
    groups: {
      1: { x: 0, y: 0 },
      2: { x: 8, y: 0 },
      3: { x: 8, y: 8 },
      4: { x: 20, y: 20 },
      5: { x: 21, y: 21 },
      6: { x: 25, y: 25 }
    },
    nodes: {
      1: node(1, 1, {
        classesStart: { 1: 'Artisan' },
        connections: { 1: { id: 2, orbit: 1 }, 2: { id: 6, orbit: 0 } }
      }),
      2: node(2, 2, {
        isSwitchable: true,
        options: { Artisan: { name: 'Hammer', stats: { 1: '10% more power' } } },
        connections: { 1: { id: 3, orbit: -1 }, 2: { id: 1, orbit: -1 }, 3: { id: 2, orbit: 0 } }
      }),
      3: node(3, 3, {
        isAttribute: true,
        options: {
          1: { name: 'Strength', icon: 'red', stats: { 1: '+5 Strength' } },
          2: { name: 'Dexterity', icon: 'green', stats: { 1: '+5 Dexterity' } }
        },
        connections: { 1: { id: 4, orbit: 0 } }
      }),
      4: node(4, 4, {
        orbit: 1,
        orbitIndex: 0,
        isJewelSocket: true,
        connections: { 1: { id: 5, orbit: 0 } }
      }),
      5: node(5, 4, { orbit: 1, orbitIndex: 1, isKeystone: true }),
      6: node(6, 5, {
        ascendancyName: 'Smith',
        isAscendancyStart: true,
        connections: { 1: { id: 7, orbit: 0 } }
      }),
      7: node(7, 6, {
        ascendancyName: 'Smith',
        name: 'Workshop',
        isNotable: true,
        isMultipleChoiceVariant: true,
        options: { 1: { effectId: 121, name: 'Forge', stats: { 1: 'Makes sparks' } } }
      }),
      8: node(8, 1, { ascendancyName: 'Other', isAscendancyStart: true }),
      9: node(9, 2, {
        isOnlyImage: true,
        activeEffectImage: 'pattern',
        connections: { 1: { id: 3, orbit: 0 } }
      }),
      10: node(10, 3, { unlockConstraint: { nodes: { 1: 500 } } })
    },
    spriteCoords: {
      'skills.webp': { blank: sprite, green: sprite, red: sprite },
      'mastery-effect-active.webp': { pattern: sprite },
      'frame.webp': { edge: sprite, selected: sprite },
      'secret.webp': { private: sprite }
    },
    nodeOverlay: { Normal: { alloc: 'selected', unalloc: 'edge' } }
  };
}
async function fixture(t) {
  const install = await mkdtemp(join(tmpdir(), 'buildsmith-map-'));
  t.after(() => rm(install, { recursive: true, force: true }));
  const folder = join(install, 'TreeData', '0_8');
  await mkdir(folder, { recursive: true });
  const write = (name, bytes) => writeFile(join(folder, name), bytes);
  const schema = fakeTree();
  await write('tree.lua', 'return ' + lua(schema));
  return { install, write, schema };
}
function character() {
  return {
    realm: 'poe2',
    game: 'Path of Exile 2',
    fields: {
      className: 'Artisan1',
      patch: '0.8.0b',
      passives:
        '3 - Dexterity | +5 Dexterity\n7 - Forge | Makes sparks\n82 - Medallion | Bonus\nNodes 2, 3, 7, 82, 99\nWeapon set2 4'
    }
  };
}

test('legacy GGG and XML snapshots retain IDs, source versions, attributes, weapon sets and variant choices', async t => {
  const { install } = await fixture(t);
  const input = character();
  const ggg = await enrichTree(input, install);
  assert.deepEqual(ggg.tree.ids, [2, 3, 7, 82, 99, 4]);
  assert.deepEqual(ggg.tree.attributes, { 3: 'Dexterity' });
  assert.deepEqual(ggg.tree.effects, { 7: 121 });
  assert.equal(ggg.tree.ascendancy, 'Artisan1');
  assert.equal(ggg.tree.version, '0_8');
  assert.deepEqual(ggg.tree.weaponSets[2], [4]);
  assert.deepEqual(characterTree(ggg).choices, { 7: 'Forge', 82: 'Medallion' });
  const xml = await enrichTree(
    {
      fields: {
        className: 'Artisan / Smith',
        passives:
          '6 listed passive node IDs (tree 0_8) - 1, 2, 3, 4, 6, 7\nWeapon set 2 only - 4\nVariant 7 effect 121\n3 - Dexterity'
      }
    },
    install
  );
  assert.deepEqual(xml.tree.effects, ggg.tree.effects);
  assert.deepEqual(xml.tree.weaponSets, ggg.tree.weaponSets);
  assert.deepEqual(xml.tree.attributes, ggg.tree.attributes);
  assert.equal(xml.tree.choices[7], 'Forge');
  const fromXML = await treeMap({ character: xml }, install);
  const fromGame = await treeMap({ character: ggg }, install);
  assert.deepEqual(fromXML.allocated, [2, 3, 4, 7]);
  assert.deepEqual(new Set(fromGame.allocated), new Set(fromXML.allocated));
  assert.deepEqual(fromGame.unknown, [99]);
  assert.deepEqual(fromGame.offTree, [82, 99]);
  assert.deepEqual(fromGame.start, [1, 6]);
  assert.match(fromGame.warnings.join(' '), /Medallion/);
  assert.equal(fromGame.className, 'Artisan / Smith');
});

test('uses orbit tables and signed connector curvature without inventing links or duplicate arcs', async t => {
  const { install } = await fixture(t);
  const graph = await treeMap({ character: character() }, install);
  const get = id => graph.nodes.find(n => n.id === id);
  assert.deepEqual([get(4).x, get(4).y, get(5).x, get(5).y], [20, 15, 25, 20]);
  assert.deepEqual(graph.edges, [
    [1, 2, 4, -3],
    [2, 3, 5, 4],
    [3, 4],
    [4, 5, 20, 20],
    [6, 7]
  ]);
  assert.equal(get(1).eligible, false);
  assert.equal(get(2).name, 'Hammer');
  assert.deepEqual(get(2).stats, ['10% more power']);
  assert.equal(get(3).name, 'Dexterity');
  assert.deepEqual(
    get(3).options.map(o => o.name),
    ['Strength', 'Dexterity']
  );
  assert.equal(get(4).type, 'jewel');
  assert.equal(get(5).type, 'keystone');
  assert.equal(get(6).type, 'ascendancyStart');
  assert.equal(get(7).name, 'Forge');
  assert.equal(get(8), undefined);
  assert.equal(get(9).type, 'mastery');
  assert.equal(get(9).eligible, false);
  assert.equal(get(10), undefined);
  assert.equal(get(3).icon.file, 'skills.webp');
  assert.equal(get(3).frame.active.file, 'frame.webp');
  assert.equal(graph.assets['frame.webp'], '/api/tree-asset/0_8/frame.webp');
  assert.equal(graph.assets['secret.webp'], undefined);
  const graph2 = await treeMap({ className: 'Artisan', patch: '0.8' }, install);
  assert.deepEqual(graph2.start, [1]);
  assert.deepEqual(graph2.allocated, []);
  assert.equal(graph2.nodes.find(n => n.id === 3).name, 'Passive 3');
});

test('Ascendancy roots, free grants and choices keep distinct allocation rules', async t => {
  const { install, schema, write } = await fixture(t);
  const asc = { ascendancyName: 'Smith' };
  schema.nodes[6].connections[2] = { id: 11 };
  Object.assign(schema.nodes, {
    11: node(11, 5, { ...asc, isMultipleChoice: true, connections: { 1: { id: 12 } } }),
    12: node(12, 5, { ...asc, isMultipleChoiceOption: true }),
    13: node(13, 5, { ...asc, isMultipleChoiceOption: true, connections: { 1: { id: 11 } } }),
    14: node(14, 5, { ...asc, isMultipleChoiceOption: true }),
    15: node(15, 5, { ...asc, isFreeAllocate: true }),
    16: node(16, 5, { classesStart: { 1: 'Other' } })
  });
  await write('tree.lua', 'return ' + lua(schema));
  const graph = await treeMap(
    { className: 'Artisan1', patch: '0.8', passives: 'Nodes 1, 6, 11, 12, 14, 15, 16' },
    install
  );
  const get = id => graph.nodes.find(n => n.id === id);
  assert.deepEqual(graph.start, [1, 6]);
  assert.deepEqual(graph.allocated, [11, 12, 14, 15]);
  assert.equal(get(11).ascendancy, 'Smith');
  assert.equal(get(11).eligible, true);
  for (const id of [12, 13]) {
    assert.equal(get(id).choiceOption, true);
    assert.equal(get(id).choiceGroup, 11);
  }
  assert.equal(get(14).choiceOption, true);
  assert.equal(get(14).eligible, false);
  assert.equal(get(15).free, true);
  assert.equal(get(15).eligible, false);
});

test('only a selected Ascendancy variant can expose its branch for allocation', async t => {
  const { install, schema, write } = await fixture(t);
  const asc = { ascendancyName: 'Smith' };
  schema.nodes[11] = node(11, 5, { ...asc, variantRequirement: { nodeId: 7 } });
  schema.nodes[12] = node(12, 5, { ...asc, variantRequirement: { nodeId: 7, effectId: 121 } });
  schema.nodes[13] = node(13, 5, { ...asc, variantRequirement: { nodeId: 7, effectId: 122 } });
  await write('tree.lua', 'return ' + lua(schema));
  const base = { className: 'Artisan1', patch: '0.8' };
  const initial = await treeMap(base, install);
  assert.equal(initial.nodes.find(n => n.id === 11).eligible, false);
  assert.ok(!initial.nodes.some(n => n.id === 12 || n.id === 13));
  const chosen = await treeMap({ ...base, passives: 'Nodes 7\nVariant 7 effect 121' }, install);
  assert.equal(chosen.nodes.find(n => n.id === 12).eligible, true);
  assert.ok(!chosen.nodes.some(n => n.id === 11 || n.id === 13));
});

test('sprite route rejects traversal, unrelated files, undeclared sheets and non-WebP data', async t => {
  const { install, write } = await fixture(t);
  const bytes = Buffer.from('RIFFxxxxWEBPmock');
  await write('skills.webp', bytes);
  await write('secret.webp', bytes);
  await write('background.webp', bytes);
  await write('frame.webp', 'this is not an image');
  assert.deepEqual(await treeAsset(install, '0_8', 'skills.webp'), bytes);
  assert.deepEqual(await treeAsset(install, '0.8', 'skills.webp'), bytes);
  for (const file of [
    'secret.webp',
    'background.webp',
    'frame.webp',
    'tree.lua',
    '../0_8/skills.webp',
    '..\\0_8\\skills.webp',
    '/skills.webp',
    'settings.xml',
    null
  ]) {
    await assert.rejects(treeAsset(install, '0_8', file), { status: 404 });
  }
  await assert.rejects(treeAsset(install, '../0_8', 'skills.webp'), { status: 404 });
  assert.equal(await localTree(install, '../0_8'), undefined);
});

test('the installed cache is invalidated on update and never substituted across versions', async t => {
  const { install, write, schema } = await fixture(t);
  assert.equal((await localTree(install, '0_8')).nodes[1].name, 'Passive 1');
  schema.nodes[1].name = 'New version marker';
  await write('tree.lua', 'return ' + lua(schema));
  assert.equal((await localTree(install, '0_8')).nodes[1].name, 'New version marker');
  await assert.rejects(treeMap({ className: 'Artisan', patch: '1.0' }, install), { status: 404 });
  await assert.rejects(treeMap({ game: 'Path of Exile', patch: '0.8' }, install), { status: 404 });
  await assert.rejects(treeMap({ game: 'Path of Exile 2', patch: '../0_8' }, install), { status: 404 });
  await write('tree.lua', 'return {} doSomething()');
  await assert.rejects(treeMap({ character: character() }, install), { status: 404 });
});
