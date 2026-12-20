import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { enrichTree } from '../lib/pobtree.mjs';
import { normalizeCharacter } from '../lib/character.mjs';

// Small invented tables and IDs. No installed client, game files or character needed.
const synthetic =
  'return {' +
  'classes={ [7]={name="Artisan", ascendancies={ [1]={name="Smith",internalId="Artisan1"} }} },' +
  'nodes={' +
  '[2]={skill=2,name="Stone",isKeystone=true,stats={[1]="Extra life\\nwhen still"}},' +
  '[3]={skill=3,name="Unmodified"},' +
  '[4]={skill=4,name="Default",isSwitchable=true,options={Artisan={name="Forge",stats={[1]="Faster"}}}},' +
  '[5]={skill=5,name="Default",isSwitchable=true,options={["Smith"]={name="Anvil"}}},' +
  '[6]={skill=18,name="Mismatched key"},' +
  '[8]={skill=8,name="Unallocated"}' +
  '},tree="Default"}';

async function install(t, data = synthetic) {
  const root = await mkdtemp(join(tmpdir(), 'buildsmith-pob2-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const tree = join(root, 'TreeData', '0_9');
  await mkdir(tree, { recursive: true });
  await writeFile(join(tree, 'tree.lua'), data);
  return root;
}
function character(version = '0.9.2b') {
  return normalizeCharacter('poe2', {
    id: 'fixture',
    name: 'Example',
    class: 'Artisan1',
    level: 7,
    metadata: { version },
    equipment: [],
    skills: [],
    passives: {
      hashes: [2, 3, 4],
      specialisations: { set1: [4, 5] },
      skill_overrides: { 3: { name: 'Override', stats: ['+15 power'] } },
      quest_stats: ['8% faster']
    }
  });
}

test('match a GGG patch to PoB2, preserve overrides and select class-specific nodes', async t => {
  const original = character(),
    before = structuredClone(original);
  const result = await enrichTree(original, await install(t));
  assert.deepEqual(original, before);
  assert.notEqual(result.fields, original.fields);
  assert.equal(result.fields.className, 'Artisan / Smith');
  assert.equal(result.fields.patch, '0.9.2b');
  assert.equal(result.counts.passives, 4);
  assert.deepEqual(result.warnings, []);
  assert.match(result.fields.passives, /PoB2 tree 0\.9/);
  for (const text of [
    'Stone (keystone) | Extra life when still',
    'Override | +15 power',
    'Forge | Faster',
    'Anvil',
    'Quest - 8% faster',
    'Weapon set1 4, 5'
  ]) {
    assert.ok(result.fields.passives.includes(text), text);
  }
  assert.doesNotMatch(result.fields.passives, /Unmodified|Unallocated|Default/);
});

test('a suffixed Ascendancy ID resolves to its own branch and name', async t => {
  const input = character();
  input.fields.className = 'Artisan1b';
  const root = await install(t, synthetic.replace('internalId="Artisan1"', 'internalId="Artisan1b"'));
  const result = await enrichTree(input, root);
  assert.equal(result.fields.className, 'Artisan / Smith');
  assert.equal(result.tree.ascendancy, 'Artisan1b');
});

test('use the selected XML tree version even without a game patch', async t => {
  const source = {
    fields: {
      className: 'Artisan / Smith',
      passives: '2 listed passive node IDs (tree 0_9) - 2, 5\nWeapon set 1 only - 2'
    },
    warnings: [
      'Passive IDs need the matching tree version. Verify node names in Path of Building.',
      'Keep this.'
    ]
  };
  const result = await enrichTree(source, await install(t));
  assert.deepEqual(result.warnings, ['Keep this.']);
  assert.match(result.fields.passives, /Stone \(keystone\)/);
  assert.match(result.fields.passives, /Anvil/);
  assert.equal(result.fields.patch, undefined);
});

test('unmatched or inconsistent IDs remain visible without inventing node names', async t => {
  const source = character();
  source.fields.passives = '4 distinct passive node IDs\nNodes 2, 3, 6, 99';
  source.fields.className = 'Missing7';
  const result = await enrichTree(source, await install(t));
  assert.equal(result.fields.className, 'Missing7');
  assert.match(result.fields.passives, /Nodes 2, 3, 6, 99/);
  assert.doesNotMatch(result.fields.passives, /Mismatched key/);
  assert.ok(result.warnings.some(w => w.includes('2 of 4')));
  assert.ok(result.warnings.some(w => w.includes('ascendancy')));
});

test('never guess a nearby tree, accept paths as versions or process another game', async t => {
  const root = await install(t);
  for (const source of [
    character('1.1.0'),
    character(''),
    character('../0_9'),
    { fields: { patch: '0.8.0', passives: '1 listed passive node ID (tree 0_9) - 2' } }
  ]) {
    const result = await enrichTree(source, root);
    assert.deepEqual(result.fields, source.fields);
    assert.ok(result.warnings.length > (source.warnings?.length ?? 0));
  }
  const poe1 = { ...character(), game: 'Path of Exile', realm: 'pc' };
  assert.deepEqual(await enrichTree(poe1, root), poe1);
  const missing = await enrichTree(character(), undefined);
  assert.equal(missing.fields.className, 'Artisan1');
  assert.ok(missing.warnings.some(w => w.includes('unavailable')));
});

test('reject unsupported static data or executable Lua and preserve the snapshot', async t => {
  for (const invalid of [
    synthetic + '\nreturn 1234',
    synthetic.replace('tree="Default"', 'tree="Atlas"'),
    synthetic.replace('"Forge"', 'function() return "Forge" end'),
    'return {nodes={'
  ]) {
    const source = character();
    const result = await enrichTree(source, await install(t, invalid));
    assert.deepEqual(result.fields, source.fields);
    assert.ok(result.warnings.some(w => w.includes('unsupported')));
  }
});

test('keep names and omit long descriptions when the review limit is reached', async t => {
  const root = await install(t, synthetic.replace('Faster', 'x'.repeat(13000)));
  const result = await enrichTree(character(), root);
  assert.ok(result.fields.passives.length <= 12000);
  assert.match(result.fields.passives, /Forge/);
  assert.ok(result.warnings.some(w => w.includes('omitted')));
});
