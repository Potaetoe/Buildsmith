import test from 'node:test';
import assert from 'node:assert/strict';
import { generateFilter, filterOptions } from '../lib/filter.mjs';

const duelist = {
  name: 'Bleed Duelist',
  className: 'Man at Arms',
  game: 'Path of Exile 2',
  patch: '1.0',
  level: '22',
  goal: 'Endgame Eviscerate with Giant’s Blood and dual wielded two-handers.',
  skills: 'Parry\nBloodied Blade\nPerforate',
  gear: 'Two-handed weapon and dual wield'
};
const order = ['Normal', 'Magic', 'Rare', 'Unique'];
const colours = '(?:Red|Green|Blue|Brown|White|Yellow|Cyan|Grey|Orange|Pink|Purple)';
const icon = new RegExp('^MinimapIcon [012] ' + colours + ' (Circle|Hexagon|Diamond|Square|Triangle|Star)$');
const effect = new RegExp('^PlayEffect ' + colours + '(?: Temp)?$');

// Small independent interpreter for the subset emitted here. It checks structure,
// action ranges, conjunctions, exact vs partial matches and first-match priority.
// The game client remains the final authority on valid names and rendering.
function parse(content) {
  assert.match(content, /^[\x20-\x7e\n]+$/);
  const blocks = [];
  for (const line of content.trimEnd().split('\n')) {
    if (!line || line.startsWith('#')) continue;
    if (line === 'Show') {
      blocks.push({ conditions: [], actions: [] });
      continue;
    }
    assert.match(line, /^    [A-Z]/);
    const b = blocks.at(-1),
      code = line.trim();
    if (/^(?:Class|BaseType)(?: ==)?(?: "[A-Za-z ']+")+$/.test(code)) {
      assert.equal(b.actions.length, 0);
      const key = code.split(' ')[0],
        exact = code.includes(' == ');
      const names = Array.from(code.matchAll(/"([^"]+)"/g), m => m[1]);
      b.conditions.push(item => names.some(n => (exact ? item[key] === n : item[key]?.includes(n))));
    } else if (/^Rarity (?:>= )?(?:Unique|Rare|Magic|Normal)$/.test(code)) {
      assert.equal(b.actions.length, 0);
      const rarity = code.split(' ').at(-1);
      b.conditions.push(item =>
        code.includes('>=') ? order.indexOf(item.Rarity) >= order.indexOf(rarity) : item.Rarity === rarity
      );
    } else if (/^GemLevel >= \d+$/.test(code)) {
      assert.equal(b.actions.length, 0);
      b.conditions.push(item => item.GemLevel >= Number(code.split(' ').at(-1)));
    } else {
      if (/^Set(?:Border|Background)Color(?: \d+){3,4}$/.test(code)) {
        const channels = code.split(' ').slice(1).map(Number);
        assert.ok(channels.every(n => n <= 255));
        if (channels.length === 4) assert.ok(channels[3] >= 200);
      } else if (/^SetFontSize \d+$/.test(code)) {
        const size = Number(code.split(' ')[1]);
        assert.ok(size >= 32 && size <= 45);
      } else if (/^PlayAlertSound \d+ \d+$/.test(code)) {
        const [, id, volume] = code.split(' ').map(Number);
        assert.ok(id >= 1 && id <= 16 && volume <= 300);
      } else assert.ok(icon.test(code) || effect.test(code), 'Unknown directive ' + code);
      b.actions.push(code);
    }
  }
  assert.deepEqual(blocks.at(-1), { conditions: [], actions: [] });
  for (const b of blocks.slice(0, -1)) assert.ok(b.conditions.length && b.actions.length);
  return item => blocks.find(b => b.conditions.every(c => c(item))).actions.join('\n');
}

test('sword campaign targets current and upcoming bases, with uniques taking precedence', () => {
  const f = generateFilter(duelist),
    match = parse(f.content);
  assert.equal(f.stage, 'campaign');
  assert.equal(f.focus, 'swords');
  assert.match(f.filename, /Eviscerate-campaign-L22\.filter$/);
  for (const base of ['Rippled Longsword', 'Ritual Sword', 'Arced Blade']) {
    assert.match(match({ Class: 'Two Hand Swords', Rarity: 'Normal', BaseType: base }), /Red Triangle/);
  }
  assert.match(
    match({ Class: 'Two Hand Swords', Rarity: 'Rare', BaseType: 'Bastard Sword' }),
    /Red Triangle/
  );
  assert.match(
    match({ Class: 'Two Hand Swords', Rarity: 'Unique', BaseType: 'Arced Blade' }),
    /Orange Diamond/
  );
  assert.match(
    match({ Class: 'One Hand Swords', Rarity: 'Unique', BaseType: 'Sanctuary Sword' }),
    /Pink Star/
  );
  assert.match(
    match({ Class: 'One Hand Swords', Rarity: 'Normal', BaseType: 'Sanctuary Sword' }),
    /SetFontSize 38/
  );
  assert.match(
    match({ Class: 'One Hand Swords', Rarity: 'Unique', BaseType: 'Other Sanctuary Sword' }),
    /Orange Diamond/
  );
  assert.equal(match({ Class: 'Wands', Rarity: 'Normal' }), '');
  assert.equal(match({ Class: 'Quest Items' }), '');
});

test('bleed crafting, attribute jewellery and the Eviscerate gem milestone are highlighted', () => {
  const match = parse(generateFilter(duelist).content);
  for (const BaseType of ['Amber Amulet', 'Jade Amulet', 'Stellar Amulet']) {
    assert.match(match({ Class: 'Amulets', BaseType }), /Cyan Circle/);
  }
  for (const BaseType of ['Lesser Essence of Abrasion', 'Iron Rune', "Blacksmith's Whetstone"]) {
    assert.match(match({ Class: 'Stackable Currency', BaseType }), /Yellow Diamond/);
  }
  assert.match(match({ Class: 'Stackable Currency', BaseType: 'Divine Orb' }), /White Star/);
  assert.match(match({ BaseType: 'Uncut Skill Gem', GemLevel: 11 }), /Pink Star/);
  assert.match(match({ BaseType: 'Uncut Skill Gem', GemLevel: 10 }), /Green Hexagon/);
  assert.match(match({ BaseType: 'Uncut Spirit Gem', GemLevel: 11 }), /Green Hexagon/);
  assert.match(match({ Class: 'Boots', Rarity: 'Magic' }), /SetBorderColor/);
});

test('stage, level and skills change the targets, with explicit overrides and neutral fallback', () => {
  const late = generateFilter({ ...duelist, level: '80' });
  assert.equal(late.stage, 'endgame');
  assert.match(late.content, /Holy Longsword/);
  assert.doesNotMatch(late.content, /Ritual Sword|GemLevel/);
  assert.match(parse(late.content)({ Class: 'Waystones' }), /Blue Square/);
  const later = generateFilter({ ...duelist, level: '45' });
  assert.match(later.content, /Arming Longsword/);
  assert.doesNotMatch(later.content, /Ritual Sword/);
  const crossbow = generateFilter({ ...duelist, skills: 'Galvanic Shards' });
  assert.equal(crossbow.focus, 'crossbows');
  assert.doesNotMatch(crossbow.content, /Sword|Greentusk|Eviscerate|Jade Amulet/);
  const override = generateFilter(duelist, { stage: 'endgame', focus: 'bows' });
  assert.equal(override.stage, 'endgame');
  assert.match(parse(override.content)({ Class: 'Quivers', Rarity: 'Rare' }), /Red Triangle/);
  const fallback = generateFilter({ game: 'PoE2' });
  assert.equal(fallback.focus, 'general');
  assert.ok(fallback.warnings.length);
  assert.equal(generateFilter({ game: 'PoE 2', goal: "Eviscerate with Giant's Blood" }).focus, 'swords');
});

test('every preset only uses Show rules and keeps unexpected drops visible', () => {
  for (const focus of Object.keys(filterOptions.focus))
    for (const stage of Object.keys(filterOptions.stage)) {
      const f = generateFilter(duelist, { focus, stage });
      assert.deepEqual(f, generateFilter(duelist, { focus, stage }));
      assert.equal(parse(f.content)({ Class: 'New League Items', Rarity: 'Magic' }), '');
    }
});

test('foreign games and option injection fail closed, free text cannot appear as instructions or path', () => {
  for (const game of ['World of Warcraft', 'Path of Exile', 'PoE 1', 'PoE 2\nHide', '']) {
    assert.throws(() => generateFilter({ ...duelist, game }), /Path of Exile 2/);
  }
  for (const option of [{ focus: '__proto__' }, { stage: 'auto\nHide' }, { focus: ['swords'] }, null]) {
    assert.throws(() => generateFilter(duelist, option), /filter/);
  }
  assert.throws(() => generateFilter({ ...duelist, level: '22\nHide' }), /level/);
  const value = '../../private\nImport "file.filter"\nHide\nPlayAlertSound 15 300';
  const f = generateFilter({ ...duelist, name: value, skills: value, notes: value, patch: value });
  assert.match(f.filename, /^[a-zA-Z0-9-]+\.filter$/);
  assert.doesNotMatch(f.content, /private|Import|Hide|PlayAlertSound 15/);
  parse(f.content);
});
