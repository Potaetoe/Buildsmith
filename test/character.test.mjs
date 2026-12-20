import test from 'node:test';
import assert from 'node:assert/strict';
import { characterSummary, normalizeCharacter } from '../lib/character.mjs';

// Synthetic responses only. Neither a game account nor network access is needed.
const hero = { id: 'ab'.repeat(32), name: 'Blade_α', class: 'Man at Arms', level: 22, realm: 'pc' };
const prop = (name, value) => ({ name, values: [[value, 0]] });

test('roster projection uses the requested game and only list fields', () => {
  const summary = characterSummary('poe2', { ...hero, current: true, equipment: [{}], league: 'Hardcore' });
  assert.deepEqual(summary, {
    id: hero.id,
    name: hero.name,
    className: hero.class,
    level: '22',
    league: 'Hardcore',
    realm: 'poe2',
    game: 'Path of Exile 2',
    current: true
  });
  for (const realm of ['pc', 'xbox', 'sony']) {
    const c = characterSummary(realm, { ...hero, realm, level: 100 });
    assert.equal(c.game, 'Path of Exile');
    assert.equal(c.league, '');
    assert.equal(c.current, false);
    assert.equal(c.level, '100');
  }
});

test('PoE2 selects gear stats, skill groups and only allocated passive overrides', () => {
  const weapon = {
    inventoryId: 'Weapon',
    name: 'Test Edge',
    typeLine: 'Greatsword',
    rarity: 'Rare',
    ilvl: 18,
    properties: [prop('Physical Damage', '30-57')],
    requirements: [prop('Str', '34')],
    implicitMods: [{ description: '+12 Strength' }],
    explicitMods: [{ description: '20% increased Physical Damage', flags: { fractured: true } }, '+4 Life'],
    runeMods: ['+8% Fire Resistance'],
    bondedMods: ['+4 Armour'],
    socketedItems: [{ typeLine: 'Iron Rune' }],
    grantedSkills: [{ ...prop('Level {0} Parry', '5'), displayMode: 3 }]
  };
  const c = {
    ...hero,
    realm: 'poe2',
    metadata: { version: '1.0.0b' },
    equipment: [weapon],
    jewels: [{ baseType: 'Ruby', explicitMods: ['+3% Attack Speed'] }],
    skills: [
      {
        gemSkill: 'Perforate',
        properties: [prop('Level', '7')],
        weaponRequirements: [prop('Weapon', 'Sword')],
        socketedItems: [
          { typeLine: 'Brutality', support: true },
          { baseType: 'Bleed', support: true }
        ]
      },
      { typeLine: 'Bloodied Blade' }
    ],
    passives: {
      hashes: [10, 20, 10],
      specialisations: { set1: [20], set2: [30], set3: [] },
      skill_overrides: { 20: { name: 'Test Notable', stats: ['+10 Strength'] }, 40: { name: 'Unallocated' } },
      quest_stats: ['+10% Lightning Resistance']
    }
  };
  const before = structuredClone(c);
  const snapshot = normalizeCharacter('poe2', c);
  assert.deepEqual(c, before);
  assert.deepEqual(snapshot.counts, { equipment: 1, skills: 2, passives: 3 });
  const f = snapshot.fields;
  assert.equal(f.patch, '1.0.0b');
  for (const stat of [
    'Weapon - Test Edge / Greatsword',
    'Rare',
    'Physical Damage 30-57',
    'Str 34',
    '+12 Strength',
    'fractured 20% increased Physical Damage',
    '+4 Life',
    '+8% Fire Resistance',
    '+4 Armour',
    'Level 5 Parry',
    'Tree jewel - Ruby',
    '+3% Attack Speed'
  ])
    assert.ok(f.gear.includes(stat), stat);
  assert.equal(f.skills, 'Perforate (Level 7) + Brutality + Bleed [requires Weapon Sword]\nBloodied Blade');
  assert.doesNotMatch(f.skills, /Rune/);
  assert.match(f.passives, /Test Notable.*\+10 Strength/);
  assert.match(f.passives, /set2 30/);
  assert.match(f.passives, /\+10% Lightning Resistance/);
  assert.doesNotMatch(f.passives, /Unallocated/);
  assert.ok(snapshot.warnings.some(w => w.includes('IDs')));
});

test('PoE1 keeps socket groups local to each item and excludes abyss jewels', () => {
  const c = {
    ...hero,
    class: 'Slayer',
    equipment: [
      {
        inventoryId: 'BodyArmour',
        typeLine: 'Plate',
        sockets: [{ group: 1 }, { group: 0 }, { group: 1 }, { group: 0, attr: 'A' }],
        socketedItems: [
          { typeLine: 'Brutality Support', socket: 0, support: true },
          { typeLine: 'Dash', socket: 1 },
          { typeLine: 'Cyclone', socket: 2 },
          { typeLine: 'Abyss Jewel', socket: 3 }
        ]
      },
      {
        inventoryId: 'Gloves',
        typeLine: 'Mitts',
        sockets: [{ group: 1 }],
        socketedItems: [{ typeLine: 'Grace', socket: 0 }]
      }
    ],
    passives: {
      hashes: [1],
      hashes_ex: [2],
      mastery_effects: { 1: 99 },
      alternate_ascendancy: 'Test Bloodline',
      jewel_data: { 0: { subgraph: { nodes: { 2: { name: 'Cluster Node' }, 3: { name: 'Unallocated' } } } } }
    }
  };
  const { fields, counts } = normalizeCharacter('pc', c);
  assert.deepEqual(counts, { equipment: 2, skills: 3, passives: 2 });
  assert.equal(fields.skills, 'BodyArmour - Cyclone + Brutality Support\nBodyArmour - Dash\nGloves - Grace');
  assert.match(fields.passives, /Mastery 1 effect 99/);
  assert.match(fields.passives, /Cluster Node/);
  assert.match(fields.passives, /Test Bloodline/);
  assert.doesNotMatch(fields.passives, /Unallocated/);
});

test('PoE2 uses displayed names, excludes icon URLs and preserves supports on item skills', () => {
  const icon = 'https://example.invalid/skill.png';
  const { fields, counts } = normalizeCharacter('poe2', {
    ...hero,
    skills: [
      { gemSkill: icon, typeLine: 'Perforate' },
      {
        gemSkill: icon,
        gemTabs: [{ pages: [{ skillName: 'Double Strike' }] }]
      }
    ],
    equipment: [
      {
        typeLine: 'Wand',
        grantedSkills: [prop('Grants Skill', 'Level 7 Power Siphon')],
        explicitMods: ['+10% [Critical|Critical Hit] Chance'],
        socketedItems: [
          { typeLine: 'Rune' },
          {
            typeLine: 'Power Siphon',
            frameTypeId: 'Gem',
            gemSkill: icon,
            socketedItems: [{ typeLine: 'Test Support', support: true }]
          }
        ]
      }
    ]
  });
  assert.equal(counts.skills, 2);
  assert.equal(fields.skills, 'Perforate\nDouble Strike');
  assert.match(fields.gear, /Power Siphon \+ Test Support/);
  assert.match(fields.gear, /Critical Hit Chance/);
  assert.doesNotMatch(fields.gear, /Grants Grants|Rune|https/);
});

test('missing collections do not erase a build, explicit empty collections can clear it', () => {
  for (const realm of ['poe2', 'pc']) {
    const missing = normalizeCharacter(realm, { ...hero, equipment: null, passives: {} });
    assert.deepEqual(missing.fields, { className: hero.class, level: '22' });
    assert.deepEqual(missing.counts, { equipment: null, skills: null, passives: null });
    assert.equal(missing.warnings.length, 3);
    const empty = normalizeCharacter(realm, { ...hero, equipment: [], skills: [], passives: { hashes: [] } });
    assert.deepEqual(empty.fields, {
      className: hero.class,
      level: '22',
      gear: '',
      skills: '',
      passives: ''
    });
    assert.deepEqual(empty.counts, { equipment: 0, skills: 0, passives: 0 });
    assert.deepEqual(empty.warnings, []);
  }
});

test('discard identifiers, player notes, inventory and unrecognized data before review', () => {
  const secret = 'PRIVATE_MARKER';
  const item = {
    typeLine: 'Ring',
    note: secret,
    forum_note: secret,
    flavourTextNote: secret,
    id: secret,
    icon: secret,
    extended: { text: secret },
    explicitMods: [{ note: secret }],
    properties: [prop('Quality', { value: secret })]
  };
  const result = normalizeCharacter('poe2', {
    ...hero,
    league: 'Test League',
    account: { name: secret },
    notes: secret,
    equipment: [item],
    inventory: [{ typeLine: secret }],
    skills: [{ gemSkill: 'Parry', descrText: secret }],
    passives: { hashes: [5], skill_overrides: { 5: { name: 'Test', flavourText: [secret] } } }
  });
  assert.ok(!JSON.stringify(result).includes(secret));
  for (const key of ['id', 'name', 'league']) assert.ok(!JSON.stringify(result.fields).includes(result[key]));
  assert.doesNotMatch(JSON.stringify(result.fields), /\[object Object\]/);
});

test('reject invalid realms, identity data, game mismatches and corrupt collections', () => {
  assert.throws(() => normalizeCharacter('invalid', hero), /realm/);
  assert.throws(() => characterSummary('pc', { ...hero, realm: 'poe2' }), /realm/);
  assert.throws(() => characterSummary('poe2', { ...hero, realm: 'xbox' }), /realm/);
  for (const bad of [
    null,
    {},
    { id: '' },
    { name: '..' },
    { name: 'abc/def' },
    { class: [] },
    { level: 0 },
    { level: 101 },
    { level: '4.5' },
    { level: [22] },
    { skills: [null] },
    { equipment: {} },
    { passives: { hashes: [null] } }
  ]) {
    assert.throws(
      () => normalizeCharacter('poe2', bad && Object.keys(bad).length ? { ...hero, ...bad } : bad),
      /Invalid/
    );
  }
});

test('enforce Buildsmith limits with warnings and valid Unicode', () => {
  const long = 'A' + '👾'.repeat(7000);
  const { fields, warnings } = normalizeCharacter('poe2', {
    ...hero,
    metadata: { version: long },
    equipment: [{ typeLine: 'Ring', explicitMods: [long] }],
    skills: [{ typeLine: long }],
    passives: { hashes: [], quest_stats: [long] }
  });
  for (const key of ['gear', 'skills', 'passives', 'patch']) {
    assert.ok(fields[key].length <= (key === 'patch' ? 80 : 12000));
    assert.ok(fields[key].isWellFormed());
    assert.ok(warnings.some(w => w.includes(key)));
  }
});
