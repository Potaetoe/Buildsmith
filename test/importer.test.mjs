import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { parseReference, parseSavedCharacter } from '../lib/importer.mjs';

const poe = 'Path of Exile';
const poe2 = 'Path of Exile 2';
const wow = 'World of Warcraft Classic';
const parse = (text, game = poe2) => parseReference({ game, text });
const pack = xml => deflateSync(xml).toString('base64url');
const saved = (text, game = poe2) => parseSavedCharacter({ game, text });
const example = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
  <Build level="22" ascendClassName='Man at Arms' className="Duelist"/>
  <Notes>&lt;Gem nameSpec="Fake"/&gt;</Notes>
  <Skills activeSkillSet="8">
    <SkillSet id="1"><Skill><Gem nameSpec="Inactive set"/></Skill></SkillSet>
    <SkillSet id="8">
      <Skill enabled="false"><Gem nameSpec="Disabled"/></Skill>
      <Skill><Gem nameSpec="Perforate"/><Gem enabled="false" nameSpec="Hidden"/><Gem nameSpec="A &amp; B"/></Skill>
      <Skill enabled="true"><Gem nameSpec="Bloodied Blade"/></Skill>
    </SkillSet>
  </Skills>
  <Items activeItemSet="2">
    <Item id="1"><![CDATA[Rarity: RARE
Rune Rend
Greatsword
Item Level: 35]]><ModRange id="1" range="0.4"/></Item>
    <Item id="2">Rarity: MAGIC
Hunter&#39;s Boots
Quality: 20%</Item>
    <Item id="3">Rarity: NORMAL
Spare</Item>
    <ItemSet id="1"><Slot name="Weapon 1" itemId="3"/></ItemSet>
    <ItemSet id="2"><Slot name="Weapon 1" itemId="1"/><Slot name="Boots" itemId="2"/><Slot name="Helmet" itemId="0"/></ItemSet>
  </Items>
  <Tree activeSpec="2"><Spec nodes="55"/><Spec nodes="100, 101, 102, 102,"/></Tree>
</PathOfBuilding2>`;

test('XML and compressed PoE 2 exports select the active sets and only enabled gems', () => {
  const result = parse(example);
  assert.equal(result.kind, 'pob');
  assert.deepEqual(result.fields, {
    className: 'Duelist / Man at Arms',
    level: '22',
    skills: 'Perforate + A & B\nBloodied Blade',
    gear: "Weapon 1 — Rune Rend (Greatsword)\nBoots — Hunter's Boots",
    passives: '3 listed passive node IDs (reference only)'
  });
  assert.deepEqual(parse(pack(example)), result);
  assert.deepEqual(parse(deflateSync(example).toString('base64').replace(/.{72}/g, '$&\n')), result);
});

test('PoE 1 direct skill, gem and slot layout uses only facts present', () => {
  const xml =
    '<PathOfBuilding><Build className="Witch" ascendClassName="None"/>' +
    '<Skills><Skill><Gem nameSpec="Arc"/></Skill></Skills>' +
    '<Items><Item id="1">Rarity: NORMAL\nWand</Item><Slot itemId="1" name="Weapon 1"/></Items></PathOfBuilding>';
  assert.deepEqual(parse(pack(xml), poe).fields, {
    className: 'Witch',
    skills: 'Arc',
    gear: 'Weapon 1 — Wand'
  });
  assert.throws(() => parse(xml, poe2), /matching game/);
  assert.throws(() => parse(example, poe), /matching game/);
  assert.throws(() => parse(pack(example), wow), /matching game/);
});

test('an absent active set never imports gear from another set', () => {
  const preview = parse(example.replace('activeItemSet="2"', 'activeItemSet="7"'));
  assert.equal(preview.fields.gear, undefined);
  assert.match(preview.warnings.join(' '), /missing/);
});

test('saved PoE 2 build captures equipped rolls, saved totals, gem details and the selected tree', () => {
  const xml = example
    .replace('<Build level=', '<Build mainSocketGroup="2" level=')
    .replace(
      'className="Duelist"/>',
      `className="Duelist">
      <PlayerStat stat="Life" value="717"/>
      <PlayerStat stat="FireResist" value="-11"/>
      <PlayerStat stat="Secret" value="100"/>
      <PlayerStat stat="Mana" value="Secret"/>
    </Build>
    <Import accountName="Secret" characterName="Secret"/>
    <Notes>Secret</Notes>`
    )
    .replace('nameSpec="Perforate"', 'nameSpec="Perforate" note="Secret" level="8" quality="12"')
    .replace(
      '<Skill enabled="true">',
      '<Skill removed="true"><Gem nameSpec="Secret"/></Skill><Skill set1="false" enabled="true">'
    )
    .replace(
      'Item Level: 35',
      `Unique ID: Secret
Item Level: 35
Note: Secret
Quality: 20
Sockets: S S
Rune: Iron Rune
Implicits: 1
{rune}18% increased Physical Damage
Adds 4 to 7 Physical Damage
{crafted}+17 to Strength
{custom}Secret
Source: Secret`
    )
    .replace(
      '<ItemSet id="2">',
      '<ItemSet id="2" weaponSet="2" title="Secret"><Slot name="Weapon 1 Swap" itemId="4" note="Secret" itemPbURL="Secret"/>'
    )
    .replace(
      '<Item id="3">',
      `<Item id="4">Rarity: NORMAL
Longsword</Item>
    <Item id="5">Rarity: MAGIC
Ruby
Implicits: 0
+4% to Fire Resistance</Item>
    <Item id="3">`
    )
    .replace(
      '102, 102,"/>',
      `102, 102," treeVersion="0_4" title="Secret">
      <WeaponSet2 nodes="102"/>
      <Sockets><Socket nodeId="100" itemId="5"/><Socket nodeId="99" itemId="3"/></Sockets>
    </Spec>`
    );
  const result = saved(xml);
  assert.deepEqual(result, saved(pack(xml)));
  assert.deepEqual(result.counts, { equipment: 3, skills: 2, passives: 3 });
  assert.match(result.warnings.join(' '), /tree version/);
  assert.equal(result.fields.level, '22');
  assert.equal(result.fields.className, 'Duelist / Man at Arms');
  assert.match(result.fields.skills, /Main - Perforate \(level 8, 12% quality\) \+ A & B/);
  assert.match(result.fields.skills, /Bloodied Blade \[off in weapon set 1\]/);
  for (const text of [
    'Life 717',
    'Fire Resist -11%',
    'Weapon 1 (set 2, active)',
    'Longsword',
    'Greatsword',
    'Rune: Iron Rune',
    '18% increased Physical Damage',
    'Adds 4 to 7 Physical Damage',
    '+17 to Strength',
    'Jewel at node 100',
    '+4% to Fire Resistance'
  ]) {
    assert.ok(result.fields.gear.includes(text), text);
  }
  assert.match(
    result.fields.passives,
    /3 listed passive node IDs \(tree 0_4\) - 100, 101, 102\nWeapon set 2 only - 102/
  );
  assert.doesNotMatch(
    JSON.stringify(result),
    /Secret|Spare|Disabled|Hidden|Fake|Inactive set|Unique ID|ModRange/
  );
  assert.doesNotMatch(parse(xml).fields.gear, /Physical Damage/);
  assert.doesNotMatch(parse(xml).fields.skills, /Secret/);
});

test('saved PoE 1 export keeps only selected item variants and identifies unresolved rolls', () => {
  const xml = `<PathOfBuilding><Build className="Witch" ascendClassName="None"/>
    <Skills><Skill><Gem nameSpec="Arc" level="20"/></Skill></Skills>
    <Tree><Spec nodes="1234" masteryEffects="{1234,56},{789,34}"/></Tree>
    <Items useSecondWeaponSet="true">
      <Item id="1" variant="2">Rarity: UNIQUE
Spark
Wand
Version: Legacy
Version: Current
Selected Version: 2
Selected Variant: 2
Implicits: 1
{version:1}10% increased Lightning Damage
{variant:1}11% increased Lightning Damage
{version:2}{variant:2}{tags:damage}20% increased Lightning Damage
{range:0.5}+(20-40) to maximum Mana
Corrupted</Item>
      <Slot itemId="1" name="Weapon 1 Swap"/>
    </Items>
  </PathOfBuilding>`;
  const result = saved(pack(xml), poe);
  assert.deepEqual(result.counts, { equipment: 1, skills: 1, passives: 1 });
  assert.match(result.fields.passives, /Mastery 1234 effect 56/);
  assert.doesNotMatch(result.fields.passives, /789/);
  assert.equal(result.fields.skills, 'Arc (level 20)');
  assert.equal(result.fields.className, 'Witch');
  assert.match(result.fields.gear, /set 2, active/);
  assert.match(result.fields.gear, /20% increased Lightning Damage/);
  assert.match(result.fields.gear, /\+\(20-40\) to maximum Mana.*Corrupted/);
  assert.doesNotMatch(result.fields.gear, /10%|11%|Legacy|variant|tags/);
  assert.match(result.warnings.join(' '), /rolls/);
});

test('missing saved data stays absent and differs from an explicitly empty active selection', () => {
  const absent = saved('<PathOfBuilding2><Build level="22"/></PathOfBuilding2>');
  assert.deepEqual(absent.fields, { level: '22' });
  assert.deepEqual(absent.counts, { equipment: null, skills: null, passives: null });
  const empty = saved(
    '<PathOfBuilding2><Build/><Skills/><Items/><Tree><Spec nodes=""/></Tree></PathOfBuilding2>'
  );
  assert.deepEqual(empty.fields, {});
  assert.deepEqual(empty.counts, { equipment: 0, skills: 0, passives: 0 });
  const broken = saved(
    example.replace('activeItemSet="2"', 'activeItemSet="7"').replace('activeSpec="2"', 'activeSpec="7"')
  );
  assert.equal(broken.fields.gear, undefined);
  assert.equal(broken.fields.passives, undefined);
  assert.deepEqual(broken.counts, { equipment: null, skills: 2, passives: null });
  assert.match(broken.warnings.join(' '), /missing/);
});

test('saved character parser rejects non-PoB sources, mismatches and oversized expansions', () => {
  for (const invalid of [
    'https://example.org',
    'Gear: boots',
    ' ',
    '<!DOCTYPE x>' + example,
    example.slice(0, -5)
  ]) {
    assert.throws(() => saved(invalid), /Invalid|Path of Building/);
  }
  assert.throws(() => saved(pack(example), poe), /matching game/);
  assert.throws(() => saved(pack('a'.repeat(4 * 1024 * 1024 + 1))), /4 MiB/);
  assert.throws(() => saved(example.replace('Duelist', 'x'.repeat(12000))), /12,000/);
  const repeated = example
    .replace('Greatsword', 'x'.repeat(1200))
    .replace('<Slot name="Boots" itemId="2"/>', '<Slot name="Weapon 1" itemId="1"/>'.repeat(400))
    .replace('Perforate', 'x'.repeat(12001))
    .replace('100, 101', '1'.repeat(12001));
  const result = saved(repeated);
  for (const value of Object.values(result.fields)) assert.ok(value.length <= 12000);
  assert.match(result.warnings.join(' '), /12,000/);
  assert.equal(result.fields.skills, 'Bloodied Blade');
  assert.throws(() => parse(repeated), /12,000/);
});

test('reject malformed, external or excessively complex XML and cap decompression', () => {
  for (const invalid of [
    example.slice(0, -3),
    '<!DOCTYPE data>' + example,
    '<PathOfBuilding2/>',
    '<PathOfBuilding2><Build a="1" a="2"/></PathOfBuilding2>',
    '<X>'.repeat(70),
    '<PathOfBuilding2><Build className="&#xFFFFFF;"/></PathOfBuilding2>'
  ]) {
    assert.throws(() => parse(invalid), /Invalid|complex/);
  }
  assert.throws(() => parse(pack(example).slice(0, 48)), /unpack/);
  assert.throws(() => parse(pack('z'.repeat(4 * 1024 * 1024 + 1))), /4 MiB/);
  assert.throws(() => parse('x'.repeat(4 * 1024 * 1024 + 1)), /4 MiB/);
});

test('copy only known labels, preserve repeated lines and skip invalid levels', () => {
  const result = parse(
    'Skills: Leap\nGear: Shield\nSkills: Bash\n__proto__: wrong\nLevel: 10000\nNotes: test: details'
  );
  assert.equal(result.kind, 'template');
  assert.deepEqual(result.fields, { skills: 'Leap\nBash', gear: 'Shield', notes: 'test: details' });
  assert.equal(result.warnings.length, 1);
  assert.throws(() => parse('Skills: ' + 'x'.repeat(12001)), /12,000/);
  assert.throws(() => parse(' '), /Paste/);
});

test('WoW talent codes remain opaque, even as a field inside a template', () => {
  const code = 'CAA' + 'ABz/12+c'.repeat(12);
  for (const g of [wow, 'WoW Retail', 'World of Warcraft Forever']) {
    assert.equal(parse(code, g).kind, 'wow');
    assert.deepEqual(parse(code, g).fields, {});
    assert.deepEqual(parse('Class: Mage\nTalents: ' + code, g).fields, { className: 'Mage' });
  }
});

test('unstructured tips and URLs never masquerade as build fields', () => {
  const note = parse('Keep a second weapon set for testing.');
  assert.equal(note.kind, 'note');
  assert.deepEqual(note.fields, {});
  const link = parse('https://example.org/build?id=123');
  assert.equal(link.kind, 'link');
  assert.deepEqual(link.fields, {});
  assert.equal(link.summary, 'Link to example.org');
});
