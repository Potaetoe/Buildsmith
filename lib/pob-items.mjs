import { activeSet, children, label } from './pob-xml.mjs';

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

// PoB's Item:BuildRaw stores identifiers and variant definitions alongside actual
// stats. Keep gameplay properties, omitting import metadata and custom text.
const itemProperty =
  /^(?:Armour|Evasion|Evasion Rating|Energy Shield|Ward|Runic Ward|Spirit|Charm Slots|Item Level|Quality|Sockets|Rune|LevelReq|Radius|Limited to|Physical Damage|Elemental Damage|Critical (?:Strike |Hit )?Chance|Attacks per Second|Block Chance|Catalyst|CatalystQuality|Cluster Jewel Node Count|Grants Skill): /i;
const itemFlags =
  /^(?:(?:Twice )?Corrupted|Mirrored|Sanctified|Split|Fractured Item|(?:Shaper|Elder|Crusader|Hunter|Redeemer|Warlord) Item)$/;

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
    if (/^Implicits: \d+$/.test(raw)) {
      inMods = true;
      continue;
    }
    if (!raw || raw.includes('{custom}') || /^---/.test(raw)) continue;
    const tags = raw.matchAll(/\{(version|base|variant|group):([^{}]*)\}/g);
    let applies = true;
    for (const [, kind, ids] of tags) {
      if (!selected[kind].size)
        warnings.add('Some item variants lacked a selection. Their modifiers were skipped.');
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
  return (
    name + ' [' + rarity.toLowerCase() + ']' + (properties.length ? '\n  ' + properties.join(' · ') : '')
  );
}

// Only known numeric player totals. The Build, Import, slot and gem sections
// can also contain user-authored notes, labels, URLs and account metadata.
function playerTotals(build) {
  const stats = new Map();
  for (const {
    attrs: { stat, value }
  } of children(build, 'PlayerStat')) {
    if (
      !/^(?:Str|Dex|Int|Life|Mana|Spirit|SpiritUnreserved|EnergyShield|Ward|Armour|Evasion|(?:Fire|Cold|Lightning|Chaos)Resist|EffectiveBlockChance)$/.test(
        stat
      )
    )
      continue;
    if (!/^-?\d{1,10}(?:\.\d{1,15})?$/.test(value)) continue;
    const unit = /Resist$|Chance$/.test(stat) ? '%' : '';
    stats.set(stat, stat.replace(/([a-z])([A-Z])/g, '$1 $2') + ' ' + value + unit);
  }
  if (stats.size) return 'PoB totals (saved configuration) - ' + [...stats.values()].join(', ');
}

/** Append equipped items and socketed tree jewels. Return the number of equipped slots, or null if absent. */
export function readEquipment(root, buildNode, { spec, ids }, { detailed, add, notices, warnings }) {
  const items = children(root, 'Items')[0];
  const equipped = activeSet(items, 'ItemSet', warnings);
  const byId = new Map(children(items, 'Item').map(item => [item.attrs.id, item]));
  const descriptions = new Map();
  let slots = 0;
  function equip(slot, id) {
    if (!id || id === '0' || !slot) return;
    const item = byId.get(id);
    if (item && !descriptions.has(id))
      descriptions.set(id, detailed ? itemDetails(item, notices) : itemName(item));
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
  const activeWeapon =
    Number(config?.weaponSet ?? items?.attrs.weaponSet) ||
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
  const equipment = equipped ? slots : null;
  if (detailed) {
    // Match the character API's equipment count, which excludes tree jewels.
    for (const { attrs } of children(children(spec, 'Sockets')[0], 'Socket')) {
      if (equipped && ids.has(attrs.nodeId)) equip('Jewel at node ' + attrs.nodeId, attrs.itemId);
    }
    if (!items) notices.add('No equipment section was saved.');
  }
  return equipment;
}
