// PoE2 1.0. Emit only an allowlisted subset of GGG's filter language.
// https://www.pathofexile.com/item-filter/about
// https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2 (PoE2 class spellings)
// https://poe2db.tw/us/Two_Hand_Swords and https://poe2db.tw/us/Amulets
// https://mobalytics.gg/poe-2/builds/fervor-eviscerate-bleed-duelist-build
import { filterOptions, filterProfile } from './filter-profile.mjs';

export { filterOptions };

const families = {
  swords: ['Two Hand Swords', 'One Hand Swords'],
  maces: ['Two Hand Maces', 'One Hand Maces'],
  bows: ['Bows', 'Quivers'],
  crossbows: ['Crossbows'],
  spears: ['Spears'],
  quarterstaves: ['Quarterstaves'],
  caster: ['Wands', 'Staves', 'Sceptres', 'Foci'],
  general: []
};

const swordBases = [
  [1, 'Corroded Longsword'],
  [5, 'Bastard Sword'],
  [9, 'Vampiric Longsword'],
  [16, 'Rippled Longsword'],
  [23, 'Ritual Sword'],
  [27, 'Arced Blade'],
  [33, 'Flourished Longsword'],
  [37, 'Saw Blade'],
  [45, 'Arming Longsword'],
  [47, 'Chieftain Sword'],
  [51, 'Claymore'],
  [54, 'Twilight Longsword'],
  [56, 'Montante'],
  [58, 'Regalia Longsword'],
  [61, 'Dread Longsword'],
  [67, 'Hungering Longsword'],
  [71, 'Flamberge']
];
const endgameSwords = ['Flamberge', 'Holy Longsword', 'Khanda', 'Greatsword', 'Balanced Longsword'];

// Use borders and icons for most tiers so the native rarity text colour survives.
const styles = {
  target: [45, '255 97 140', '0 Pink Star', 'Pink', '6 105'],
  exceptional: [45, '255 245 207', '0 White Star', 'White', '6 120'],
  unique: [43, '235 151 83', '1 Orange Diamond', 'Orange Temp'],
  weapon: [44, '255 121 92', '1 Red Triangle', 'Red Temp'],
  base: [40, '250 151 108'],
  swap: [38, '176 164 251'],
  attribute: [40, '117 224 239', '2 Cyan Circle'],
  gear: [37, '108 186 207'],
  material: [41, '249 213 111', '2 Yellow Diamond'],
  utility: [38, '217 192 125'],
  gem: [41, '93 235 182', '2 Green Hexagon'],
  waystone: [40, '163 190 255', '2 Blue Square']
};
function rule(description, conditions, style) {
  const [size, border, icon, effect, sound] = styles[style];
  const lines = [
    ...conditions,
    'SetFontSize ' + size,
    'SetBorderColor ' + border,
    'SetBackgroundColor 16 21 28 245'
  ];
  if (icon) lines.push('MinimapIcon ' + icon);
  if (effect) lines.push('PlayEffect ' + effect);
  if (sound) lines.push('PlayAlertSound ' + sound);
  return '# ' + description + '\nShow\n' + lines.map(line => '    ' + line).join('\n');
}
const quoted = list => list.map(s => '"' + s + '"').join(' ');
const classes = (...names) => 'Class == ' + quoted(names);
const bases = (...names) => 'BaseType == ' + quoted(names);
const contains = (...names) => 'BaseType ' + quoted(names);

/**
 * Build a Show-only PoE2 filter in memory, preserving first-match priority.
 * @returns {object} Suggested filename, file text, effective options and preview notes.
 */
export function generateFilter(build, options = {}) {
  const { requested, focus, stage, level, campaign, swords, eviscerate, giant, bleed } = filterProfile(
    build,
    options
  );
  const priorities = [],
    warnings = [];
  const blocks = [
    '# Buildsmith | Path of Exile 2 | ' +
      filterOptions.focus[focus] +
      ' | ' +
      filterOptions.stage[stage] +
      (level ? ' | Level ' + level : '') +
      '\n# All drops stay visible. Borders highlight candidates, not guaranteed upgrades.' +
      '\n# Rebuild after changing skills, level or equipment.'
  ];
  const add = (...args) => blocks.push(rule(...args));
  if (!level) warnings.push('Add a character level for more precise campaign base suggestions.');
  if (focus === 'general' && requested === 'auto')
    warnings.push('No weapon family was recognized. Choose one to add weapon highlights.');
  if (eviscerate) {
    add('Greentusk candidate for the Engage swap', ['Rarity Unique', bases('Sanctuary Sword')], 'target');
    priorities.push('Pink star — check a unique Sanctuary Sword for Greentusk, a possible Engage swap.');
  }
  add('Other uniques', ['Rarity Unique'], 'unique');
  add(
    'Exceptional currency',
    [bases('Mirror of Kalandra', 'Divine Orb', "Perfect Jeweller's Orb")],
    'exceptional'
  );
  if (eviscerate && campaign) {
    add('Eviscerate gemcutting milestone', [contains('Uncut Skill Gem'), 'GemLevel >= 11'], 'target');
    priorities.push('Pink star — save an uncut skill gem of level 11 or higher for Eviscerate.');
  }
  add('Gem upgrades', [contains('Uncut Skill Gem', 'Uncut Spirit Gem', 'Uncut Support Gem')], 'gem');
  if (bleed) {
    add(
      'Physical weapon crafting',
      [contains('Essence of Abrasion', 'Iron Rune', "Blacksmith's Whetstone")],
      'material'
    );
    priorities.push(
      'Gold diamond — pick up Abrasion essences, Iron Runes and whetstones for physical weapons.'
    );
  }
  add(
    'Crafting and sockets',
    [
      contains('Exalted Orb', 'Chaos Orb', 'Orb of Alchemy', 'Regal Orb', "Artificer's Orb", "Jeweller's Orb")
    ],
    'material'
  );
  add('Other stackable currency', [classes('Stackable Currency')], 'utility');
  if (!campaign) add('Waystones', [classes('Waystones')], 'waystone');

  if (swords) {
    const targets = campaign
      ? level
        ? swordBases.filter(([req]) => req >= level - 8 && req <= level + 6).map(([, name]) => name)
        : []
      : endgameSwords;
    if (targets.length) {
      add('Two-handed sword bases to compare', [classes('Two Hand Swords'), bases(...targets)], 'weapon');
      priorities.unshift(
        'Red triangle — compare physical damage on ' + targets.join(', ') + ' and all rare two-handed swords.'
      );
    } else priorities.unshift('Red triangle — compare rare two-handed swords for physical damage.');
    add('Rare two-handed swords', [classes('Two Hand Swords'), 'Rarity Rare'], 'weapon');
    add('Other two-handed sword candidates', [classes('Two Hand Swords')], 'base');
    add(
      'Parry and alternate weapon set',
      [classes('One Hand Swords'), ...(campaign ? [] : ['Rarity Rare'])],
      'swap'
    );
    priorities.push(
      'Lavender border — inspect ' + (campaign ? '' : 'rare ') + 'one-handed swords for Parry.'
    );
  } else if (families[focus].length) {
    const group = classes(...families[focus]);
    add('Rare weapons and matching off-hands', [group, 'Rarity Rare'], 'weapon');
    if (campaign) add('Leveling weapon bases', [group], 'base');
    priorities.unshift(
      'Red triangle — rare equipment in the ' + filterOptions.focus[focus].toLowerCase() + ' group.'
    );
  }

  if (giant) {
    add(
      'Strength and Dexterity implicits',
      [bases('Amber Amulet', 'Jade Amulet', 'Stellar Amulet')],
      'attribute'
    );
    priorities.push('Cyan circle — check Amber, Jade and Stellar amulets for Giant’s Blood attributes.');
  }
  add(
    'Jewellery and belts',
    [classes('Rings', 'Amulets', 'Belts'), ...(campaign ? [] : ['Rarity Rare'])],
    'gear'
  );
  add(
    'Boots to inspect for movement speed',
    [classes('Boots'), ...(campaign ? ['Rarity >= Magic'] : ['Rarity Rare'])],
    'gear'
  );
  add(
    'Life and resistance candidates',
    [classes('Gloves', 'Body Armours', 'Helmets'), 'Rarity Rare'],
    'gear'
  );
  priorities.push(
    'Blue border — inspect jewellery, belts and armour for life and resistances. Check boots for movement speed.'
  );
  warnings.push(
    'This filter highlights bases and rarity. Check hidden modifiers, damage and equip requirements after identification.'
  );
  blocks.push('# All other drops keep their normal appearance.\nShow');
  const filename =
    'Buildsmith-PoE2-' +
    (eviscerate ? 'Eviscerate' : focus) +
    '-' +
    stage +
    (level ? '-L' + level : '') +
    '.filter';
  return { filename, content: blocks.join('\n\n') + '\n', priorities, warnings, focus, stage };
}
