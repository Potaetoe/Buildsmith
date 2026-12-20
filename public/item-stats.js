const maxPaste = 12000;
export const isSample = build => !build.character && build.research?.origin === 'starter';

/** Read pipe-delimited imports and multi-line items from saved PoB2 XML. */
export function equipmentRows(build) {
  const gear = build.character?.fields?.gear ?? build.gear ?? '';
  const rows = [];
  for (const entry of gear.split(/\r?\n(?=\S)/)) {
    const match = entry.match(/^([^\n]{1,60}?) (?:—|-) ([\s\S]+)$/);
    if (!match || /^(?:PoB totals|Flask|Charm|Jewel|Tree jewel|Weapon set)/i.test(match[1])) continue;
    const [name, ...lines] = match[2].split(/\s+\|\s+|\r?\n\s*| · /);
    rows.push({ slot: match[1], name, lines });
  }
  if (!rows.length && isSample(build)) {
    rows.push({
      slot: 'Boots',
      name: 'Sample boots',
      lines: ['Armour 40', '+15 to maximum Life', '10% increased Movement Speed', '+8% to Fire Resistance']
    });
  }
  return rows;
}

function slotKind(name) {
  const label = name.toLowerCase().replace(/\s/g, '');
  if (/^(?:helmet|helm)/.test(label)) return 'helmet';
  if (/^(?:bodyarmour|chest)/.test(label)) return 'body';
  if (
    /^(?:weapon|offhand|sword|onehand|twohand|axe|mace|staff|staves|dagger|wand|bow|crossbow|shield|quiver|focus|foci|sceptre|spear|quartersta|buckler|flail|claw|talisman)/.test(
      label
    )
  )
    return 'weapon';
  if (/^(?:flask|charm|jewel|currency|gem|map|skillgem|supportgem)/.test(label)) return 'unsupported';
  return label.match(/^(boots|gloves|belt|amulet|ring)/)?.[1];
}

const attributes = ['Strength', 'Dexterity', 'Intelligence'];
const elements = ['Fire', 'Cold', 'Lightning'];
const flags = /^(?:(?:Implicit|Enchant|Rune|Crafted|Fractured|Mutated|Desecrated) )+/i;
const tag = /\s+\((?:augmented|implicit|enchant|rune|crafted|fractured|mutated|desecrated)\)$/i;
const nameOf = s => s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

// Match entire lines only. A conditional or bonded modifier can otherwise look
// like a global bonus. Read local stats from the final displayed item properties.
const statMatchers = [
  {
    pattern: /^([+-]?\d{1,6})% to (Fire|Cold|Lightning|Chaos|all Elemental) Resistances?$/i,
    record([, value, type], add) {
      const types = /^all/i.test(type) ? elements : [nameOf(type)];
      for (const element of types) add(`${element} resistance`, value, 'defence', '%');
    }
  },
  {
    pattern: /^([+-]?\d{1,6}) to (Strength|Dexterity|Intelligence|all Attributes)$/i,
    record([, value, type], add) {
      const types = /^all/i.test(type) ? attributes : [nameOf(type)];
      for (const stat of types) add(stat, value, 'attributes');
    }
  },
  {
    pattern: /^([+-]?\d{1,6}) to (maximum Life|maximum Mana|Spirit|Accuracy Rating)$/i,
    record([, value, type], add) {
      const label = nameOf(type).replace('Maximum ', '');
      const group = label === 'Life' ? 'defence' : label === 'Accuracy Rating' ? 'offence' : 'attributes';
      add(label, value, group);
    }
  },
  {
    pattern: /^(\d{1,5})% (increased|reduced) (Movement Speed|Spell Damage|Minion Damage|Cast Speed)$/i,
    record([, value, direction, type], add) {
      const signed = /^reduced$/i.test(direction) ? -Number(value) : Number(value);
      add(nameOf(type), signed, /^movement/i.test(type) ? 'defence' : 'offence', '%');
    }
  },
  {
    pattern: /^Minions deal (\d{1,5})% increased Damage$/i,
    record([, value], add) {
      add('Minion Damage', value, 'offence', '%');
    }
  },
  {
    pattern: /^\+(\d{1,2}) to (?:the )?Level of all ([a-z ]{1,38}) Skills$/i,
    record([, value, type], add) {
      add(`${nameOf(type)} skill levels`, value, 'offence');
    }
  },
  {
    pattern: /^(Armour|Energy Shield|Evasion(?: Rating)?|Ward):? (\d{1,6})$/i,
    record([, type, value], add) {
      add(nameOf(type).replace(' Rating', ''), value, 'defence', '', true);
    }
  },
  {
    pattern: /^Physical Damage:? (\d{1,6})[-–](\d{1,6})$/i,
    record([, minimum, maximum], add) {
      add('Average physical hit (weapon)', (Number(minimum) + Number(maximum)) / 2, 'offence', '', true);
    }
  },
  {
    pattern: /^Attacks per Second:? (\d{1,3}(?:\.\d{1,3})?)$/i,
    record([, value], add) {
      add('Attacks per second', value, 'offence', '', true);
    }
  }
];

function matchStat(line, add) {
  for (const { pattern, record } of statMatchers) {
    const match = pattern.exec(line);
    if (!match) continue;
    record(match, add);
    return true;
  }
  return false;
}

function readStats(lines) {
  const stats = new Map();
  const other = [];
  function add(label, n, group, unit = '', property = false) {
    const old = stats.get(label);
    if (old && property) {
      // Repeated displayed properties leave no unique baseline for comparison.
      old.value = null;
      return;
    }
    stats.set(label, { label, value: (old?.value ?? 0) + Number(n), group, unit, property });
  }
  for (const input of lines) {
    const line = input.trim().replace(flags, '').replace(tag, '');
    if (!line || /^-{3,}$/.test(line)) continue;
    if (!matchStat(line, add)) other.push(input);
  }
  return { stats, other };
}

/** Compare one item's visible modifiers. Missing local properties have no numeric baseline. */
export function compareEquipment(row, text, level) {
  if (!row) return { error: 'Pick an equipped item first.' };
  if (text.length > maxPaste) return { error: 'Copy one item at a time.' };
  const lines = text
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(Boolean);
  const kinds = lines.filter(s => /^Item Class:/i.test(s));
  const rarities = lines.filter(s => /^Rarity:/i.test(s));
  const kind = kinds[0]?.slice(11).trim();
  const slot = slotKind(row.slot),
    candidate = slotKind(kind || '');
  if (kinds.length > 1 || rarities.length > 1) return { error: 'Paste just one item.' };
  if (candidate === 'unsupported' || (slot && candidate && slot !== candidate)) {
    return { error: `Check the slot. This item is listed under ${kind}.` };
  }
  const start = lines.indexOf(rarities[0]) + 1;
  if (
    !start ||
    !/^Rarity:\s*(Normal|Magic|Rare|Unique|Relic)$/i.test(rarities[0]) ||
    !lines[start] ||
    /^-{3,}/.test(lines[start])
  )
    return { error: 'Copy the whole item, including its English Rarity line.' };
  if (/unidentified/i.test(row.name) || [...row.lines, ...lines].some(s => /^unidentified$/i.test(s))) {
    return { error: 'Identify both items before comparing their stats.' };
  }
  const before = readStats(row.lines),
    after = readStats(lines.slice(start + 1));
  const required = lines
    .map(s => s.match(/^(?:Requires Level|Requirements: Level:?|Level:|LevelReq:) (\d+)\b/i)?.[1])
    .find(Boolean);
  const stats = [];
  for (const label of new Set([...before.stats.keys(), ...after.stats.keys()])) {
    const a = before.stats.get(label),
      b = after.stats.get(label);
    const { unit, group, property } = a || b;
    const from = a ? a.value : property ? null : 0;
    const to = b ? b.value : property ? null : 0;
    const delta = from === null || to === null ? null : Number((to - from).toFixed(3));
    stats.push({ label, unit, group, from, to, delta });
  }
  return {
    name: lines[start],
    stats,
    required,
    locked: Number(required) > Number(level || Infinity),
    unknownSlot: !slot || !candidate || slot === 'weapon',
    other: after.other,
    oldOther: before.other,
    partial: !before.stats.size || !after.stats.size
  };
}
