import { inflateSync } from 'node:zlib';

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_FIELD = 12000;
const malformed = () => new Error('Invalid Path of Building XML. Paste a complete export or XML file.');
const tooLarge = () => new Error('The reference exceeds the 4 MiB import limit.');
function checkLength(key, length) {
  if (length > MAX_FIELD) throw new Error('The ' + key + ' field exceeds 12,000 characters. Shorten the reference.');
}

function decodeXml(text) {
  const entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
  return text.replace(/&(amp|quot|apos|lt|gt|#\d+|#x[\da-fA-F]+);/g, (_, entity) => {
    if (entity[0] !== '#') return entities[entity];
    const cp = entity[1] === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    if (cp < 1 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) throw malformed();
    return String.fromCodePoint(cp);
  });
}

// Only the XML subset emitted by PoB. Read quoted attributes and literal item text.
// Never process document types, external references, or custom entities.
function readXml(xml) {
  const doc = { children: [] };
  const stack = [doc];
  let i = 0, nodes = 0;
  const tag = /<(\/?)([A-Za-z_][\w.:-]*)/y;
  const attr = /\s+([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
  const end = /\s*(\/?)>/y;
  function take(pattern) {
    pattern.lastIndex = i;
    const match = pattern.exec(xml);
    if (match) i = pattern.lastIndex;
    return match;
  }
  function through(delimiter, skip) {
    const start = i + skip;
    const stop = xml.indexOf(delimiter, start);
    if (stop < 0) throw malformed();
    i = stop + delimiter.length;
    return xml.slice(start, stop);
  }
  while (i < xml.length) {
    const parent = stack.at(-1);
    if (xml.startsWith('<!--', i)) { through('-->', 4); continue; }
    if (i === 0 && xml.startsWith('<?xml ', i)) { through('?>', 6); continue; }
    if (xml.startsWith('<![CDATA[', i) || xml[i] !== '<') {
      let text;
      if (xml[i] === '<') text = through(']]>', 9);
      else {
        const start = i;
        i = xml.indexOf('<', start);
        if (i < 0) i = xml.length;
        text = decodeXml(xml.slice(start, i));
      }
      if (parent === doc && text.trim()) throw malformed();
      if (parent.name === 'Item') parent.text += text;
      continue;
    }
    const match = take(tag);
    if (!match) throw malformed();
    const [, closing, name] = match;
    if (closing) {
      if (name !== parent.name || take(end)?.[1] !== '') throw malformed();
      stack.pop();
      continue;
    }
    if (++nodes > 60000 || stack.length > 64) throw new Error('This XML file is too complex to preview.');
    const node = { name, attrs: Object.create(null), children: [], text: '' };
    let a, count = 0;
    while ((a = take(attr))) {
      if (++count > 256 || Object.hasOwn(node.attrs, a[1])) throw malformed();
      node.attrs[a[1]] = decodeXml(a[2] ?? a[3]);
    }
    const close = take(end);
    if (!close) throw malformed();
    parent.children.push(node);
    if (!close[1]) stack.push(node);
  }
  if (stack.length !== 1 || doc.children.length !== 1) throw malformed();
  return doc.children[0];
}

const children = (node, name) => node?.children.filter(c => c.name === name) ?? [];
const enabled = node => !/^(?:false|0)$/i.test(node.attrs.enabled) && !/^(?:true|1)$/i.test(node.attrs.removed);
const label = value => value?.trim().replace(/\s+/g, ' ');
const unique = values => [...new Set(values.filter(Boolean))];

function activeSet(parent, name, warnings) {
  const sets = children(parent, name);
  if (!sets.length) return parent;
  const id = parent.attrs['active' + name];
  if (!id) return sets[0];
  const selected = sets.find(s => s.attrs.id === id);
  if (!selected) warnings.push('The selected ' + name + ' was missing. Its details were skipped.');
  return selected;
}

function itemName(item) {
  const lines = item.text.trim().split(/\r?\n/, 5).map(label);
  const rarity = /^Rarity:\s*(\w+)/i.exec(lines[0]);
  if (!rarity) return lines[0];
  const [, title, base] = lines;
  if (title && /^(rare|unique|relic)$/i.test(rarity[1]) && base && !/[:{}]|^----/.test(base)) {
    return title + ' (' + base + ')';
  }
  return title;
}

function gemName({ attrs }, detailed) {
  const name = label(attrs.nameSpec || attrs.name);
  if (!name || !detailed) return name;
  const details = [];
  if (/^[1-9]\d{0,2}$/.test(attrs.level)) details.push('level ' + attrs.level);
  if (/^[1-9]\d{0,2}$/.test(attrs.quality)) details.push(attrs.quality + '% quality');
  if (attrs.corrupted === 'true') details.push('corrupted');
  return details.length ? name + ' (' + details.join(', ') + ')' : name;
}

// PoB's Item:BuildRaw stores identifiers and variant definitions alongside actual
// stats. Keep gameplay properties, omitting import metadata and custom text.
const itemProperty = /^(?:Armour|Evasion|Evasion Rating|Energy Shield|Ward|Runic Ward|Spirit|Charm Slots|Item Level|Quality|Sockets|Rune|LevelReq|Radius|Limited to|Physical Damage|Elemental Damage|Critical (?:Strike |Hit )?Chance|Attacks per Second|Block Chance|Catalyst|CatalystQuality|Cluster Jewel Node Count|Grants Skill): /i;
const itemFlags = /^(?:(?:Twice )?Corrupted|Mirrored|Sanctified|Split|Fractured Item|(?:Shaper|Elder|Crusader|Hunter|Redeemer|Warlord) Item)$/;

function itemDetails(item, warnings) {
  const name = itemName(item);
  const lines = item.text.trim().split(/\r?\n/).map(label);
  const rarity = /^Rarity: (NORMAL|MAGIC|RARE|UNIQUE|RELIC)$/i.exec(lines[0])?.[1];
  if (!rarity || !name || /[:{}]/.test(name)) return;
  const start = name === lines[1] ? 2 : 3;
  const selected = { variant: new Set(), version: new Set(), base: new Set(), group: new Set() };
  for (const [key, id] of Object.entries(item.attrs)) {
    if (/^variant(?:Alt\d*)?$/.test(key) && /^\d+$/.test(id)) selected.variant.add(id);
  }
  for (const line of lines) {
    const choice = /^Selected (Version|Base Variant|(?:Alt )?Variant(?: \w+)?): (\d+)(?:=(\d+))?$/.exec(line);
    if (!choice) continue;
    const [, type, id, groupVariant] = choice;
    if (groupVariant) {
      selected.group.add(id);
      selected.variant.add(groupVariant);
    } else if (type === 'Version') selected.version.add(id);
    else if (type === 'Base Variant') selected.base.add(id);
    else selected.variant.add(id);
  }
  const properties = [];
  let inMods = false;
  for (const raw of lines.slice(start)) {
    if (/^Implicits: \d+$/.test(raw)) { inMods = true; continue; }
    if (!raw || raw.includes('{custom}') || /^---/.test(raw)) continue;
    const tags = raw.matchAll(/\{(version|base|variant|group):([^{}]*)\}/g);
    let applies = true;
    for (const [, kind, ids] of tags) {
      if (!selected[kind].size) warnings.add('Some item variants lacked a selection. Their modifiers were skipped.');
      if (!ids.split(',').some(id => selected[kind].has(id))) applies = false;
    }
    if (!applies) continue;
    const line = raw.replace(/\{[^{}]*\}/g, '').trim();
    if (!line || /[{}<>]|https?:\/\//i.test(line)) continue;
    if (!itemProperty.test(line) && !itemFlags.test(line)) {
      if (line.includes(':') || (!inMods && !/^(?:[+\-\d(]|Adds |Grants |Gain )/.test(line))) continue;
    }
    if (/\(-?\d+(?:\.\d+)?-/.test(line)) {
      warnings.add('Item ranges are shown as saved. Verify the selected rolls in Path of Building.');
    }
    properties.push(line);
  }
  return name + ' [' + rarity.toLowerCase() + ']' + (properties.length ? '\n  ' + properties.join(' · ') : '');
}

// Only known numeric player totals. The Build, Import, slot and gem sections
// can also contain user-authored notes, labels, URLs and account metadata.
function playerTotals(build) {
  const stats = new Map();
  for (const { attrs: { stat, value } } of children(build, 'PlayerStat')) {
    if (!/^(?:Str|Dex|Int|Life|Mana|Spirit|SpiritUnreserved|EnergyShield|Ward|Armour|Evasion|(?:Fire|Cold|Lightning|Chaos)Resist|EffectiveBlockChance)$/.test(stat)) continue;
    if (!/^-?\d{1,10}(?:\.\d{1,15})?$/.test(value)) continue;
    const unit = /Resist$|Chance$/.test(stat) ? '%' : '';
    stats.set(stat, stat.replace(/([a-z])([A-Z])/g, '$1 $2') + ' ' + value + unit);
  }
  if (stats.size) return 'PoB totals (saved configuration) - ' + [...stats.values()].join(', ');
}

function fromPob(game, xml, detailed = false) {
  const root = readXml(xml);
  const version = { PathOfBuilding: 1, PathOfBuilding2: 2 }[root.name];
  if (version !== 1 && version !== 2) throw malformed();
  const isPoE = /^(?:path\s*of\s*exile|poe)(?=\b|[12])/i.test(game);
  const second = /^(?:path\s*of\s*exile|poe)\s*(?:2|ii)\b/i.test(game);
  if (!isPoE || version !== (second ? 2 : 1)) {
    throw new Error('This export is for Path of Exile ' + version + '. Choose the matching game.');
  }
  const buildNode = children(root, 'Build')[0];
  const build = buildNode?.attrs;
  if (!build) throw malformed();
  const fields = {}, warnings = [];
  const classes = unique([label(build.className), label(build.ascendClassName)])
    .filter(c => !/^(?:none|unascended)$/i.test(c));
  if (classes.length) fields.className = classes.join(' / ');
  checkLength('className', fields.className?.length ?? 0);
  if (/^[1-9]\d{0,3}$/.test(build.level)) fields.level = build.level;

  const notices = new Set();
  // Enforce the limit as entries are collected. Many slots can reference
  // the same item, so avoid expanding the entire list before checking it.
  function add(field, entry) {
    if (!entry) return;
    const previous = fields[field];
    const length = (previous ? previous.length + 1 : 0) + entry.length;
    if (!detailed) checkLength(field, length);
    if (length > MAX_FIELD) {
      notices.add('Some ' + field + ' entries exceeded the 12,000 character limit and were omitted.');
      return;
    }
    fields[field] = previous ? previous + '\n' + entry : entry;
  }
  const skills = activeSet(children(root, 'Skills')[0], 'SkillSet', warnings);
  let groups = 0;
  for (const [index, group] of children(skills, 'Skill').entries()) {
    if (!enabled(group)) continue;
    const gems = children(group, 'Gem').filter(enabled).map(gem => gemName(gem, detailed)).filter(Boolean);
    if (!gems.length) continue;
    const main = detailed && index + 1 === Number(build.mainSocketGroup) ? 'Main - ' : '';
    const off = [1, 2, 3].filter(n => group.attrs['set' + n] === 'false');
    const restriction = detailed && off.length ? ' [off in weapon set ' + off.join(', ') + ']' : '';
    add('skills', main + gems.join(' + ') + restriction);
    groups++;
  }

  const tree = children(root, 'Tree')[0];
  const spec = children(tree, 'Spec')[Number(tree?.attrs.activeSpec ?? 1) - 1];
  if (tree?.attrs.activeSpec && !spec) warnings.push('The selected passive tree was missing. Its details were skipped.');
  const nodes = spec?.attrs.nodes;
  const ids = new Set(nodes?.split(',').map(s => s.trim()).filter(s => /^\d+$/.test(s)));
  const count = ids.size;
  if (count) {
    const heading = count + ' listed passive node ID' + (count === 1 ? '' : 's');
    if (!detailed) fields.passives = heading + ' (reference only)';
    else {
      const version = spec.attrs.treeVersion;
      const suffix = /^[\d._-]{1,20}$/.test(version) ? ' (tree ' + version + ')' : '';
      const list = heading + suffix + ' - ' + [...ids].join(', ');
      if (list.length <= MAX_FIELD) fields.passives = list;
      else {
        fields.passives = heading;
        notices.add('The passive ID list exceeded 12,000 characters. Only its count is shown.');
      }
      for (const set of spec.children.filter(node => /^WeaponSet[1-3]$/.test(node.name))) {
        const subset = set.attrs.nodes?.split(',').map(s => s.trim()).filter(id => ids.has(id));
        if (subset?.length) add('passives', 'Weapon set ' + set.name.at(-1) + ' only - ' + subset.join(', '));
      }
      for (const [, id, effect] of (spec.attrs.masteryEffects ?? '').matchAll(/\{(\d+),(\d+)\}/g)) {
        if (ids.has(id)) add('passives', 'Mastery ' + id + ' effect ' + effect);
      }
      const overrides=children(spec,'Overrides')[0];
      for(const {attrs} of children(overrides,'AttributeOverride')){
        for(const [key,stat] of [['strNodes','Strength'],['intNodes','Intelligence'],['dexNodes','Dexterity']]){
          for(const id of new Set((attrs[key]||'').split(',').map(s=>s.trim()))){
            if(ids.has(id))add('passives',id+' - '+stat+' | +5 to '+stat);
          }
        }
      }
      for(const {attrs} of children(overrides,'VariantOverride')){
        if(ids.has(attrs.nodeId)&&/^\d{1,9}$/.test(attrs.effectId))add('passives','Variant '+attrs.nodeId+' effect '+attrs.effectId);
      }
      notices.add('Passive IDs need the matching tree version. Verify node names in Path of Building.');
    }
  }
  const items = children(root, 'Items')[0];
  const equipped = activeSet(items, 'ItemSet', warnings);
  const byId = new Map(children(items, 'Item').map(item => [item.attrs.id, item]));
  const descriptions = new Map();
  let slots = 0;
  function equip(slot, id) {
    if (!id || id === '0' || !slot) return;
    const item = byId.get(id);
    if (item && !descriptions.has(id)) descriptions.set(id, detailed ? itemDetails(item, notices) : itemName(item));
    const name = descriptions.get(id);
    if (!name) {
      if (detailed) notices.add('Some equipped items were missing or unreadable and were skipped.');
      return;
    }
    add('gear', slot + ' — ' + name);
    slots++;
  }
  if (detailed && equipped) add('gear', playerTotals(buildNode));
  const config = equipped?.attrs;
  const activeWeapon = Number(config?.weaponSet ?? items?.attrs.weaponSet) ||
    ((config?.useSecondWeaponSet ?? items?.attrs.useSecondWeaponSet) === 'true' ? 2 : 1);
  for (const { attrs } of children(equipped, 'Slot')) {
    if (attrs.active === 'false') continue;
    let slot = label(attrs.name);
    if (detailed && /^Weapon [12]( Swap| Set 3)?$/.test(slot)) {
      const set = slot.endsWith(' Swap') ? 2 : slot.endsWith(' Set 3') ? 3 : 1;
      slot = slot.slice(0, 8) + ' (set ' + set + (set === activeWeapon ? ', active)' : ')');
    }
    equip(slot, attrs.itemId);
  }
  if (detailed) {
    const counts = { equipment: equipped ? slots : null, skills: skills ? groups : null,
      passives: nodes === undefined ? null : count };
    // Match the character API's equipment count, which excludes tree jewels.
    for (const { attrs } of children(children(spec, 'Sockets')[0], 'Socket')) {
      if (equipped && ids.has(attrs.nodeId)) equip('Jewel at node ' + attrs.nodeId, attrs.itemId);
    }
    if (!items) notices.add('No equipment section was saved.');
    if (!children(root, 'Skills').length) notices.add('No skills section was saved.');
    if (nodes === undefined) notices.add('No active passive node list was available.');
    return { fields, warnings: unique([...warnings, ...notices]), counts };
  }
  warnings.push('This preview omits item modifiers, tree layout and calculations. Check the original in Path of Building.');
  const details = [fields.className, fields.level && 'Level ' + fields.level,
    groups && groups + (groups === 1 ? ' skill group' : ' skill groups'),
    slots && slots + (slots === 1 ? ' equipped item' : ' equipped items'),
    fields.passives].filter(Boolean);
  return { kind: 'pob', fields, warnings, summary: ['PoE ' + version, ...details].join(' · ') };
}

function decodeExport(text) {
  const code = text.replace(/\s/g, '');
  if (!/^[A-Za-z0-9_+/-]{32,}={0,2}$/.test(code)) return;
  const bytes = Buffer.from(code, 'base64url');
  if (bytes[0] !== 0x78 || bytes.readUInt16BE(0) % 31 !== 0) return;
  try {
    return inflateSync(bytes, { maxOutputLength: MAX_BYTES }).toString('utf8').trim();
  } catch (error) {
    if (error.code === 'ERR_BUFFER_TOO_LARGE') throw tooLarge();
    throw new Error('Could not unpack this export. Copy the complete Path of Building code.');
  }
}

const labels = new Map(Object.entries({
  class: 'className', classname: 'className', level: 'level', skills: 'skills', gems: 'skills',
  gear: 'gear', equipment: 'gear', talents: 'passives', passives: 'passives', rotation: 'rotation',
  goal: 'goal', notes: 'notes'
}));

function parse(text, game) {
  if (text.startsWith('<')) return fromPob(game, text);
  if (/^https?:\/\/\S+$/i.test(text)) {
    let url;
    try { url = new URL(text); } catch { throw new Error('Check the source URL.'); }
    return { kind: 'link', fields: {}, summary: 'Link to ' + url.hostname,
      warnings: ['The page has not been read. Paste a build export or an excerpt to extract details.'] };
  }
  const decoded = decodeExport(text);
  if (decoded !== undefined) return fromPob(game, decoded);
  const wow = /^(?:world\s*of\s*warcraft|wow)\b/i.test(game);
  if (wow && /^(?:talents?\s*:\s*)?[A-Za-z0-9+/]{32,}={0,2}$/i.test(text)) {
    return { kind: 'wow', fields: {}, summary: 'Possible World of Warcraft talent code',
      warnings: ['The code is saved as a reference. Verify the talents in the correct game version before use.'] };
  }
  if (/^[A-Za-z0-9_+/-]{100,}={0,2}$/.test(text)) {
    throw new Error('Unrecognized build code. Check the game and paste the full export.');
  }
  const fields = {}, warnings = [];
  for (const line of text.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon < 1) continue;
    const key = labels.get(line.slice(0, colon).trim().toLowerCase());
    const value = line.slice(colon + 1).trim();
    if (!key || !value) continue;
    if (key === 'level' && !/^[1-9]\d{0,3}$/.test(value)) {
      warnings.push('Skipped an invalid level.');
      continue;
    }
    if (wow && key === 'passives' && /^[A-Za-z0-9+/]{32,}={0,2}$/.test(value)) {
      warnings.push('Talent codes stay in the source. Verify the talents in the game.');
      continue;
    }
    fields[key] = fields[key] && !['className', 'level'].includes(key) ? fields[key] + '\n' + value : value;
    checkLength(key, fields[key].length);
  }
  const keys = Object.keys(fields);
  return keys.length
    ? { kind: 'template', fields, warnings, summary: 'Recognized ' + keys.map(k => k === 'className' ? 'class' : k).join(', ') }
    : { kind: 'note', fields, warnings, summary: label(text.slice(0, 160)) + (text.length > 160 ? '…' : '') };
}

export function parseReference({ game, text }) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Paste an export, a link or a community note.');
  if (Buffer.byteLength(text) > MAX_BYTES) throw tooLarge();
  const result = parse(text.trim(), String(game ?? '').trim());
  for (const [key, value] of Object.entries(result.fields)) checkLength(key, value.length);
  result.summary = result.summary.slice(0, 500);
  result.warnings = unique(result.warnings);
  return result;
}

export function parseSavedCharacter({ game, text }) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Choose a saved Path of Building XML file or export.');
  if (Buffer.byteLength(text) > MAX_BYTES) throw tooLarge();
  const input = text.trim();
  const xml = input.startsWith('<') ? input : decodeExport(input);
  if (!xml) throw malformed();
  return fromPob(String(game ?? '').trim(), xml, true);
}
