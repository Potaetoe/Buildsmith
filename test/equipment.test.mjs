import test from 'node:test';
import assert from 'node:assert/strict';
import { bindEquipment, compareEquipment, equipment, equipmentRows } from '../public/equipment.js';

const game = 'Path of Exile 2';
const player = {
  game,
  gear: 'Edited gear',
  level: '99',
  character: {
    fields: {
      level: '27',
      className: 'Warrior',
      gear: 'Boots - Test Boots | Armour 40 | +35 to Armour | fractured 10% increased Movement Speed | +20 to maximum Life | Rune +15% to Lightning Resistance | Rune Bonded: +10 to maximum Life\nFlask - Trial Flask\nRing - Sample | +2 to all Attributes\nRing2 - Second | -5% to Chaos Resistance\nTree jewel - Stone'
    }
  }
};
const boots = [
  'Item Class: Boots',
  'Rarity: Rare',
  'New boots',
  'Iron Greaves',
  '--------',
  'Armour: 80 (augmented)',
  '--------',
  'Requirements:',
  'Level: 28',
  '--------',
  'Item Level: 67',
  '--------',
  '+45 to maximum Life',
  '+7% to all Elemental Resistances (implicit)',
  '+8% to Fire Resistance',
  '+10 to maximum Life while moving',
  '15% increased Movement Speed'
].join('\r\n');
const deltas = result => Object.fromEntries(result.stats.map(row => [row.label, row.delta]));

test('live equipment uses the imported setup and actual level, excluding conditional stats and duplicate armour', () => {
  const rows = equipmentRows(player);
  assert.deepEqual(
    rows.map(r => r.slot),
    ['Boots', 'Ring', 'Ring2']
  );
  const result = compareEquipment(rows[0], boots, player.character.fields.level);
  assert.equal(result.locked, true);
  assert.equal(result.required, '28');
  assert.deepEqual(deltas(result), {
    Armour: 40,
    'Movement Speed': 5,
    Life: 25,
    'Lightning resistance': -8,
    'Fire resistance': 15,
    'Cold resistance': 7
  });
  assert.ok(result.other.includes('+10 to maximum Life while moving'));
  assert.ok(result.oldOther.includes('Rune Bonded: +10 to maximum Life'));
});

test('two rings stay independent and single attributes stack with all attributes', () => {
  const [, first, second] = equipmentRows(player);
  const item = 'Item Class: Rings\nRarity: Magic\nRuby Ring\n+4 to all Attributes\n+3 to Intelligence';
  assert.deepEqual(deltas(compareEquipment(first, item, 27)), { Strength: 2, Dexterity: 2, Intelligence: 5 });
  assert.equal(deltas(compareEquipment(second, item, 27))['Chaos resistance'], 5);
});

test('PoB2 weapon sets, casters, minions and ranged attacks compare only the displayed item properties', () => {
  for (const [className, base, original, candidate, expected] of [
    [
      'Sorceress',
      'Wand',
      '23% increased Spell Damage',
      '30% increased Spell Damage\n+2 to Level of all Fire Spell Skills',
      { 'Spell Damage': 7, 'Fire Spell skill levels': 2 }
    ],
    [
      'Witch',
      'Sceptre',
      'Minions deal 10% increased Damage · +12 to Spirit',
      'Minions deal 20% increased Damage\n+18 to Spirit',
      { 'Minion Damage': 10, Spirit: 6 }
    ],
    [
      'Ranger',
      'Bow',
      'Physical Damage: 25-48 · Attacks per Second: 1.20',
      'Physical Damage: 30-50\nAttacks per Second: 1.30',
      { 'Average physical hit (weapon)': 3.5, 'Attacks per second': 0.1 }
    ],
    [
      'Monk',
      'Quarterstaff',
      'Physical Damage: 20-40 · +5 to Accuracy Rating',
      '+12 to Accuracy Rating',
      { 'Average physical hit (weapon)': null, 'Accuracy Rating': 7 }
    ]
  ]) {
    const rows = equipmentRows({
      game,
      className,
      gear:
        'Weapon 1 (set 1, active) — ' +
        base +
        ' [rare]\n  ' +
        original +
        '\nWeapon 1 (set 2) — Swap\nPoB totals (saved configuration) - Life 930\nJewel at node 34 — Jewel'
    });
    assert.equal(rows.length, 2);
    const result = compareEquipment(
      rows[0],
      'Rarity: Rare\nCandidate\n' + base + '\n--------\n' + candidate,
      40
    );
    assert.equal(result.unknownSlot, true);
    assert.deepEqual(deltas(result), expected);
  }
});

test('a sample comparison works offline and cannot become a real character baseline', () => {
  const starter = {
    game,
    research: { origin: 'starter' },
    level: '22',
    gear: 'Weapon set 1 — Two-handed weapon'
  };
  assert.match(equipment(starter), /Try sample boots/);
  const controls = { paste: {}, slot: { value: '0' }, priority: {}, results: {}, clear: {}, example: {} };
  bindEquipment({ querySelector: id => controls[id.slice(6)] }, starter);
  controls.example.onclick();
  assert.match(controls.results.innerHTML, /Storm Step/);
  assert.match(controls.results.innerHTML, /\+12%/);
  assert.deepEqual(equipmentRows({ ...starter, character: { fields: { gear: '' } } }), []);
});

test('wrong slots, multiple items, partial items and unidentified drops cannot imply a safe swap', () => {
  const [row] = equipmentRows(player);
  for (const text of [
    boots + '\nUnidentified',
    boots.replace('Class: Boots', 'Class: Helmets'),
    boots + '\n' + boots,
    'x'.repeat(12001),
    'Rarity: Currency\nOrb',
    '+70 to maximum Life'
  ]) {
    assert.ok(compareEquipment(row, text, 40).error);
  }
  assert.ok(compareEquipment(row, 'Rarity: Magic\nBoots\n+(10-30) to maximum Life', 40).partial);
  assert.ok(compareEquipment({ ...row, name: 'Boots (Rare, unidentified)' }, boots, 40).error);
  assert.match(equipment({ game }), /Import a character/);
});

test('the browser renders item text safely, never sends the paste to preferences, and clears the comparison', () => {
  const build = structuredClone(player);
  const html = equipment({ ...build, character: null, gear: 'Gloves — <img onerror=boom>' });
  assert.doesNotMatch(html, /<img/);
  const controls = { paste: { focus() {} }, slot: { value: '0' }, priority: {}, results: {}, clear: {} };
  const stored = [];
  bindEquipment({ querySelector: id => controls[id.slice(6)] }, build, { gearPriority: 'attributes' }, v =>
    stored.push(v)
  );
  assert.equal(controls.priority.value, 'attributes');
  controls.paste.value = boots.replace('New boots', '<script>test</script>');
  controls.paste.oninput();
  assert.match(controls.results.innerHTML, /Requires level 28/);
  assert.doesNotMatch(controls.results.innerHTML, /<script>/);
  controls.priority.value = 'defence';
  controls.priority.onchange();
  assert.deepEqual(stored, [{ gearPriority: 'defence' }]);
  controls.clear.onclick();
  assert.equal(controls.paste.value, '');
  assert.equal(controls.results.textContent, 'Paste one item to see what you gain and lose.');
  assert.deepEqual(build, player);
});
