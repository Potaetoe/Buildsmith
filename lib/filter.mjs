// PoE2 1.0. Emit only an allowlisted subset of GGG's filter language.
// https://www.pathofexile.com/item-filter/about
// https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2 (PoE2 class spellings)
// https://poe2db.tw/us/Two_Hand_Swords and https://poe2db.tw/us/Amulets
// https://mobalytics.gg/poe-2/builds/fervor-eviscerate-bleed-duelist-build
export const filterOptions = Object.freeze({
  focus: Object.freeze({
    auto: 'From build', swords: 'Swords', maces: 'Maces', bows: 'Bows and quivers',
    crossbows: 'Crossbows', spears: 'Spears', quarterstaves: 'Quarterstaves',
    caster: 'Caster weapons', general: 'General gear'
  }),
  stage: Object.freeze({auto: 'From level', campaign: 'Campaign', endgame: 'Endgame'})
});

const families = {
  swords: ['Two Hand Swords', 'One Hand Swords'], maces: ['Two Hand Maces', 'One Hand Maces'],
  bows: ['Bows', 'Quivers'], crossbows: ['Crossbows'], spears: ['Spears'],
  quarterstaves: ['Quarterstaves'], caster: ['Wands', 'Staves', 'Sceptres', 'Foci'], general: []
};
const detect = [
  ['swords', /\b(?:swords?|longswords?|greatswords?|perforate|bloodied blade|eviscerate|greentusk|khanda|arced blade)\b/i],
  ['crossbows', /\b(?:crossbows?|galvanic shards|fragmentation rounds)\b/i],
  ['bows', /\b(?:bows?|quivers?|lightning arrow|poisonburst arrow)\b/i],
  ['maces', /\b(?:maces?|sunder|boneshatter|hammer of the gods)\b/i],
  ['spears', /\b(?:spears?|lightning spear|spearfield)\b/i],
  ['quarterstaves', /\b(?:quarterstaff|quarterstaves|ice strike|tempest flurry)\b/i],
  ['caster', /\b(?:wands?|staves|staff|sceptres?|scepters?|spark|arc|frostbolt|fireball)\b/i]
];
const swordBases = [
  [1,'Corroded Longsword'],[5,'Bastard Sword'],[9,'Vampiric Longsword'],
  [16,'Rippled Longsword'],[23,'Ritual Sword'],[27,'Arced Blade'],[33,'Flourished Longsword'],
  [37,'Saw Blade'],[45,'Arming Longsword'],[47,'Chieftain Sword'],[51,'Claymore'],
  [54,'Twilight Longsword'],[56,'Montante'],[58,'Regalia Longsword'],[61,'Dread Longsword'],
  [67,'Hungering Longsword'],[71,'Flamberge']
];
const endgameSwords = ['Flamberge','Holy Longsword','Khanda','Greatsword','Balanced Longsword'];
const text = v => typeof v === 'string' ? v.trim() : '';
function choose(options, key) {
  const value = options[key] === undefined ? 'auto' : options[key];
  if (typeof value !== 'string' || !Object.hasOwn(filterOptions[key], value)) {
    throw new Error('Choose a listed filter ' + key + '.');
  }
  return value;
}
function infer(b) {
  // Prefer current skills over future goals. Do not infer from untrusted source notes.
  for (const v of [b.skills, b.gear, b.rotation, b.goal, b.name]) {
    const match = detect.find(([,pattern]) => pattern.test(text(v)));
    if (match) return match[0];
  }
  return /\b(?:master|man) at arms\b/i.test(text(b.className)) ? 'swords' : 'general';
}

// Use borders and icons for most tiers so the native rarity text colour survives.
const styles = {
  target: [45,'255 97 140','0 Pink Star','Pink','6 105'],
  exceptional: [45,'255 245 207','0 White Star','White','6 120'],
  unique: [43,'235 151 83','1 Orange Diamond','Orange Temp'],
  weapon: [44,'255 121 92','1 Red Triangle','Red Temp'],
  base: [40,'250 151 108'],
  swap: [38,'176 164 251'],
  attribute: [40,'117 224 239','2 Cyan Circle'],
  gear: [37,'108 186 207'],
  material: [41,'249 213 111','2 Yellow Diamond'],
  utility: [38,'217 192 125'],
  gem: [41,'93 235 182','2 Green Hexagon'],
  waystone: [40,'163 190 255','2 Blue Square']
};
function rule(description, conditions, style) {
  const [size, border, icon, effect, sound] = styles[style];
  const lines = [...conditions, 'SetFontSize ' + size, 'SetBorderColor ' + border, 'SetBackgroundColor 16 21 28 245'];
  if (icon) lines.push('MinimapIcon ' + icon);
  if (effect) lines.push('PlayEffect ' + effect);
  if (sound) lines.push('PlayAlertSound ' + sound);
  return '# ' + description + '\nShow\n' + lines.map(line => '    ' + line).join('\n');
}
const quoted = list => list.map(s => '"' + s + '"').join(' ');
const classes = (...names) => 'Class == ' + quoted(names);
const bases = (...names) => 'BaseType == ' + quoted(names);
const contains = (...names) => 'BaseType ' + quoted(names);

export function generateFilter(build, options = {}) {
  if (!/^(?:path\s*of\s*exile|poe)\s*(?:2|ii)$/i.test(text(build?.game))) {
    throw new Error('Choose a Path of Exile 2 build to generate this filter.');
  }
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new Error('Invalid filter options.');
  const requested = choose(options,'focus');
  const focus = requested === 'auto' ? infer(build) : requested;
  const raw = text(build.level);
  if (raw && !/^(?:[1-9]\d?|100)$/.test(raw)) throw new Error('Use a PoE2 level from 1 to 100, or clear the level.');
  const level = Number(raw);
  let stage = choose(options,'stage');
  if (stage === 'auto') stage = level >= 65 ? 'endgame' : 'campaign';
  const campaign = stage === 'campaign';
  const fields = [build.skills,build.rotation,build.goal,build.gear,build.passives,build.name].map(text).join(' ');
  const swords = focus === 'swords';
  const eviscerate = swords && /\b(?:eviscerate|greentusk)\b/i.test(fields);
  const giant = swords && /\bgiant['’]?s blood\b/i.test(fields);
  const bleed = swords && /\b(?:bleed(?:ing)?|perforate|bloodied blade|eviscerate)\b/i.test(fields);
  const priorities = [], warnings = [];
  const blocks = [
    '# Buildsmith | Path of Exile 2 | ' + filterOptions.focus[focus] + ' | ' + filterOptions.stage[stage] +
      (level ? ' | Level ' + level : '') +
      '\n# All drops stay visible. Borders highlight candidates, not guaranteed upgrades.' +
      '\n# Rebuild after changing skills, level or equipment.'
  ];
  const add = (...args) => blocks.push(rule(...args));
  if (!level) warnings.push('Add a character level for more precise campaign base suggestions.');
  if (focus === 'general' && requested === 'auto') warnings.push('No weapon family was recognized. Choose one to add weapon highlights.');
  if (eviscerate) {
    add('Greentusk candidate for the Engage swap', ['Rarity Unique', bases('Sanctuary Sword')], 'target');
    priorities.push('Pink star — check a unique Sanctuary Sword for Greentusk, a possible Engage swap.');
  }
  add('Other uniques', ['Rarity Unique'], 'unique');
  add('Exceptional currency', [bases('Mirror of Kalandra','Divine Orb','Perfect Jeweller\'s Orb')], 'exceptional');
  if (eviscerate && campaign) {
    add('Eviscerate gemcutting milestone', [contains('Uncut Skill Gem'),'GemLevel >= 11'], 'target');
    priorities.push('Pink star — save an uncut skill gem of level 11 or higher for Eviscerate.');
  }
  add('Gem upgrades', [contains('Uncut Skill Gem','Uncut Spirit Gem','Uncut Support Gem')], 'gem');
  if (bleed) {
    add('Physical weapon crafting', [contains('Essence of Abrasion','Iron Rune',"Blacksmith's Whetstone")], 'material');
    priorities.push('Gold diamond — pick up Abrasion essences, Iron Runes and whetstones for physical weapons.');
  }
  add('Crafting and sockets', [contains('Exalted Orb','Chaos Orb','Orb of Alchemy','Regal Orb',"Artificer's Orb","Jeweller's Orb")], 'material');
  add('Other stackable currency', [classes('Stackable Currency')], 'utility');
  if (!campaign) add('Waystones', [classes('Waystones')], 'waystone');

  if (swords) {
    const targets = campaign
      ? (level ? swordBases.filter(([req]) => req >= level - 8 && req <= level + 6).map(([,name]) => name) : [])
      : endgameSwords;
    if (targets.length) {
      add('Two-handed sword bases to compare', [classes('Two Hand Swords'), bases(...targets)], 'weapon');
      priorities.unshift('Red triangle — compare physical damage on ' + targets.join(', ') + ' and all rare two-handed swords.');
    } else priorities.unshift('Red triangle — compare rare two-handed swords for physical damage.');
    add('Rare two-handed swords', [classes('Two Hand Swords'),'Rarity Rare'], 'weapon');
    add('Other two-handed sword candidates', [classes('Two Hand Swords')], 'base');
    add('Parry and alternate weapon set', [classes('One Hand Swords'),...(campaign ? [] : ['Rarity Rare'])], 'swap');
    priorities.push('Lavender border — inspect ' + (campaign ? '' : 'rare ') + 'one-handed swords for Parry.');
  } else if (families[focus].length) {
    const group = classes(...families[focus]);
    add('Rare weapons and matching off-hands', [group, 'Rarity Rare'], 'weapon');
    if (campaign) add('Leveling weapon bases', [group], 'base');
    priorities.unshift('Red triangle — rare equipment in the ' + filterOptions.focus[focus].toLowerCase() + ' group.');
  }

  if (giant) {
    add('Strength and Dexterity implicits', [bases('Amber Amulet','Jade Amulet','Stellar Amulet')], 'attribute');
    priorities.push('Cyan circle — check Amber, Jade and Stellar amulets for Giant’s Blood attributes.');
  }
  add('Jewellery and belts', [classes('Rings','Amulets','Belts'),...(campaign ? [] : ['Rarity Rare'])], 'gear');
  add('Boots to inspect for movement speed', [classes('Boots'),...(campaign ? ['Rarity >= Magic'] : ['Rarity Rare'])], 'gear');
  add('Life and resistance candidates', [classes('Gloves','Body Armours','Helmets'),'Rarity Rare'], 'gear');
  priorities.push('Blue border — inspect jewellery, belts and armour for life and resistances. Check boots for movement speed.');
  warnings.push('This filter highlights bases and rarity. Check hidden modifiers, damage and equip requirements after identification.');
  blocks.push('# All other drops keep their normal appearance.\nShow');
  const filename = 'Buildsmith-PoE2-' + (eviscerate ? 'Eviscerate' : focus) + '-' + stage + (level ? '-L' + level : '') + '.filter';
  return { filename, content: blocks.join('\n\n') + '\n', priorities, warnings, focus, stage };
}

