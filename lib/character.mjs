// Project GGG Character objects onto the Buildsmith review fields only.
// https://www.pathofexile.com/developer/docs/reference#type-Character
const record = value => !!value && typeof value === 'object' && !Array.isArray(value);
const array = value => (Array.isArray(value) ? value : []);
const uint = value => Number.isSafeInteger(value) && value >= 0;
const clean = value =>
  typeof value === 'string'
    ? value
        .replace(/<<[^<>]*>>/g, '')
        .replace(/\[(?:[\w.]+\|)?([^[\]|]+)\]/g, '$1')
        // biome-ignore lint/suspicious/noControlCharactersInRegex: Keep imported labels on one line and remove ASCII controls.
        .replace(/[\u0000-\u001f\u007f\s]+/g, ' ')
        .trim()
    : '';
const join = (values, separator = ', ') => values.filter(Boolean).join(separator);
function check(ok, field) {
  if (!ok) throw new Error('Invalid GGG character ' + field + '.');
}

export function characterSummary(realm, c) {
  check(['pc', 'poe2', 'xbox', 'sony'].includes(realm), 'realm');
  check(record(c), 'data');
  // The route identifies the game. GGG also documents "pc" as a platform on Character.
  check(c.realm == null || c.realm === realm || (realm === 'poe2' && c.realm === 'pc'), 'realm');
  check(typeof c.id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(c.id), 'ID');
  const name = clean(c.name),
    className = clean(c.class),
    league = clean(c.league);
  check(
    name && name.length <= 100 && name === c.name && !/[\\/?#]/.test(name) && !/^\.{1,2}$/.test(name),
    'name'
  );
  check(className && className.length <= 120, 'class');
  check(c.league == null || (typeof c.league === 'string' && league.length <= 200), 'league');
  check((typeof c.level === 'string' || uint(c.level)) && /^(?:[1-9]\d?|100)$/.test(c.level), 'level');
  return {
    id: c.id,
    name,
    realm,
    game: realm === 'poe2' ? 'Path of Exile 2' : 'Path of Exile',
    league,
    className,
    level: String(c.level),
    current: c.current === true
  };
}

function property(p) {
  const name = clean(p?.name);
  const values = array(p?.values).map(pair => (Array.isArray(pair) ? clean(pair[0]) : ''));
  if (p?.displayMode === 4) return '';
  if (p?.displayMode === 1) return join([join(values), name], ' ');
  if (p?.displayMode === 3) {
    // Cap substitutions to avoid amplifying repeated placeholders in a malformed property.
    let remaining = 12000;
    return name.replace(/\{(\d+)\}|%(\d+)/g, (token, a, b) => {
      const value = values[a ?? b];
      if (!value) return token;
      remaining -= value.length;
      return remaining < 0 ? token : value;
    });
  }
  return join([name, join(values)], ' ');
}

const modGroups = {
  implicitMods: 'Implicit',
  explicitMods: '',
  enchantMods: 'Enchant',
  runeMods: 'Rune',
  bondedMods: 'Bonded',
  utilityMods: '',
  craftedMods: 'Crafted',
  fracturedMods: 'Fractured',
  crucibleMods: 'Crucible',
  scourgeMods: 'Scourge'
};
function gearLine(item, slot, poe2 = false) {
  const base = clean(item.typeLine) || clean(item.baseType);
  const title = clean(item.name);
  check(title || base, 'item name');
  const info = join([
    clean(item.rarity),
    uint(item.ilvl) && item.ilvl > 0 && 'ilvl ' + item.ilvl,
    item.identified === false && 'unidentified',
    item.corrupted === true && 'corrupted'
  ]);
  const parts = [
    slot + ' - ' + join([...new Set([title, base])], ' / ') + (info ? ' (' + info + ')' : ''),
    ...array(item.properties).map(property),
    ...array(item.notableProperties).map(property)
  ];
  for (const [key, label] of [
    ['requirements', 'Requires'],
    ['grantedSkills', 'Grants']
  ]) {
    const details = join(array(item[key]).map(property));
    if (details) parts.push(/^Grants? /i.test(details) ? details : label + ' ' + details);
  }
  if (poe2) {
    // An item-granted skill can itself have socketed supports. Keep it with the
    // item, separate from the character's list of skills and from socketed runes.
    const granted = items(item.socketedItems ?? []).filter(
      gem =>
        gem.support !== true &&
        (gem.frameTypeId === 'Gem' || gem.frameType === 4 || Array.isArray(gem.gemTabs))
    );
    for (const skill of poe2Skills(granted)) parts.push('Item skill ' + skill);
  }
  for (const [key, label] of Object.entries(modGroups)) {
    for (const mod of array(item[key])) {
      const description = clean(record(mod) ? mod.description : mod);
      const flags = ['crafted', 'fractured', 'mutated', 'desecrated'].filter(k => mod?.flags?.[k] === true);
      if (description) parts.push(join([label, ...flags, description], ' '));
    }
  }
  return join(parts, ' | ');
}

function gemLabel(gem) {
  // gemSkill can contain a CDN icon URL. Prefer the displayed gem or skill name.
  const fallback = clean(gem.gemSkill);
  const name =
    clean(gem.typeLine) ||
    clean(gem.gemTabs?.[0]?.pages?.[0]?.skillName) ||
    clean(gem.baseType) ||
    clean(gem.name) ||
    (!/[:/\\]/.test(fallback) && fallback);
  check(name, 'gem name');
  const stats = array(gem.properties)
    .filter(p => /^(level|quality)$/i.test(clean(p?.name)))
    .map(property);
  return name + (stats.length ? ' (' + join(stats) + ')' : '');
}

function items(value) {
  check(Array.isArray(value) && value.every(record), 'item list');
  return value;
}

function poe2Skills(skills) {
  return items(skills).map(skill => {
    const gems = [gemLabel(skill)];
    for (const gem of items(skill.socketedItems ?? [])) {
      const socket = uint(gem.socket) && skill.sockets?.[gem.socket];
      if (gem.abyssJewel || socket?.type === 'rune' || socket?.type === 'jewel') continue;
      gems.push(gemLabel(gem));
    }
    const weapon = join(array(skill.weaponRequirements).map(property));
    return gems.join(' + ') + (weapon ? ' [requires ' + weapon + ']' : '');
  });
}

// Groups only link sockets within the same item. Missing group data cannot prove a link.
function poe1Skills(equipment) {
  const lines = [];
  let count = 0;
  for (const item of equipment) {
    const groups = new Map();
    for (const gem of items(item.socketedItems ?? [])) {
      const socket = uint(gem.socket) && item.sockets?.[gem.socket];
      if (gem.abyssJewel || socket?.attr === 'A' || socket?.sColour === 'A') continue;
      const group = uint(socket?.group) ? socket.group : Symbol();
      if (!groups.has(group)) groups.set(group, { active: [], supports: [] });
      const bucket = groups.get(group);
      if (gem.support === true || /\bSupport$/i.test(clean(gem.typeLine)))
        bucket.supports.push(gemLabel(gem));
      else {
        bucket.active.push(gemLabel(gem));
        count++;
      }
    }
    for (const { active, supports } of groups.values()) {
      const gems = join([...active, ...supports, clean(item.builtInSupport)], ' + ');
      lines.push(join([clean(item.inventoryId), !active.length && 'Supports only', gems], ' - '));
    }
  }
  return { lines, count };
}

function passiveLines(tree, poe2, warnings) {
  check(record(tree), 'passives');
  const ids = new Set(),
    lines = [];
  function add(values, label) {
    if (values == null) return;
    check(Array.isArray(values) && values.every(uint), 'passive node list');
    const group = [...new Set(values)];
    for (const id of group) ids.add(id);
    if (group.length) lines.push(label + ' ' + group.join(', '));
  }
  add(tree.hashes, 'Nodes');
  if (poe2) {
    for (const set of ['set1', 'set2', 'set3']) add(tree.specialisations?.[set], 'Weapon ' + set);
  } else {
    add(tree.hashes_ex, 'Extended nodes');
    for (const [id, effect] of Object.entries(tree.mastery_effects ?? {})) {
      if (/^\d+$/.test(id) && uint(effect)) lines.push('Mastery ' + id + ' effect ' + effect);
    }
    for (const key of ['alternate_ascendancy', 'bandit_choice', 'pantheon_major', 'pantheon_minor']) {
      if (clean(tree[key])) lines.push(key.replaceAll('_', ' ') + ' - ' + clean(tree[key]));
    }
  }
  // Overrides and jewel subgraphs can describe nodes that were never allocated.
  const named = new Map();
  function indexNodes(nodes) {
    if (!record(nodes)) return;
    for (const [key, node] of Object.entries(nodes)) {
      const id = /^\d+$/.test(key) ? Number(key) : node?.skill;
      if (!ids.has(id) || !clean(node?.name)) continue;
      named.set(id, join([id + ' - ' + clean(node.name), ...array(node.stats).map(clean)], ' | '));
    }
  }
  for (const jewel of Object.values(tree.jewel_data ?? {})) indexNodes(jewel?.subgraph?.nodes);
  indexNodes(tree.skill_overrides);
  if (poe2) for (const stat of array(tree.quest_stats).map(clean)) if (stat) lines.push('Quest - ' + stat);
  if (ids.size > named.size)
    warnings.push(
      'Some passive nodes have only IDs. Verify them against the matching game version before changing the tree.'
    );
  if (ids.size) lines.unshift(ids.size + ' distinct passive node IDs', ...named.values());
  return { lines, count: tree.hashes == null && !ids.size ? null : ids.size };
}

/** Normalize one character response into editable fields and a separate import baseline. */
export function normalizeCharacter(realm, c) {
  const { id, name, game, league, className, level } = characterSummary(realm, c);
  const fields = { className, level },
    warnings = [];
  const counts = { equipment: null, skills: null, passives: null };
  function write(key, lines, limit = 12000) {
    const text = lines.join('\n');
    if (text.length > limit) warnings.push('The ' + key + ' field was shortened to fit the build.');
    fields[key] = text.slice(0, limit).toWellFormed();
  }
  const poe2 = realm === 'poe2';
  const patch = clean(c.metadata?.version);
  if (patch) write('patch', [patch], 80);
  if (c.equipment != null) {
    const equipment = items(c.equipment);
    counts.equipment = equipment.length;
    const gear = equipment.map(item => gearLine(item, clean(item.inventoryId) || 'Equipped', poe2));
    for (const jewel of items(c.jewels ?? [])) gear.push(gearLine(jewel, 'Tree jewel'));
    write('gear', gear);
    if (!poe2) {
      const { lines, count } = poe1Skills(equipment);
      write('skills', lines);
      counts.skills = count;
    }
  } else warnings.push('GGG did not return equipment for this character.');
  if (poe2 && c.skills != null) {
    const lines = poe2Skills(c.skills);
    write('skills', lines);
    counts.skills = lines.length;
  }
  if (counts.skills === null) warnings.push('GGG did not return skill data for this character.');
  if (c.passives != null) {
    const { lines, count } = passiveLines(c.passives, poe2, warnings);
    if (count !== null || lines.length) write('passives', lines);
    counts.passives = count;
  }
  if (counts.passives === null)
    warnings.push('GGG did not return passive node allocations for this character.');
  return { id, name, realm, game, league, fields, warnings, counts };
}
