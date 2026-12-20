const aliases = new Map(
  Object.entries({
    Weapon: 'Weapon 1',
    Offhand: 'Weapon 2',
    Weapon2: 'Weapon 1 Swap',
    Offhand2: 'Weapon 2 Swap',
    Helm: 'Helmet',
    BodyArmour: 'Body Armour',
    Ring: 'Ring 1',
    Ring2: 'Ring 2',
    Ring3: 'Ring 3'
  })
);

function slotName(name, set) {
  // Detailed PoB2 imports label both hands with their set. Set 2 maps to Swap.
  const key = aliases.get(name) ?? name;
  if (set === '2' && /^Weapon [12]$/.test(key)) return key + ' Swap';
  return key;
}

function gearHint(key, row, melee, goal) {
  const defense = 'Prioritize maximum life and missing resistances.';
  if (/^Weapon 1(?: Swap)?$/.test(key)) {
    if (!melee) return 'Compare weapon damage and skill requirements in Path of Building before switching.';
    const range = row.match(/Physical Damage:?\s+(\d+)\s*[-–]\s*(\d+)/i);
    const baseline = range ? ' against ' + range[1] + '–' + range[2] : '';
    return (
      'Compare physical hit range' +
      baseline +
      ' and check attack speed.' +
      (goal ? ' Verify attribute requirements before equipping two swords.' : '')
    );
  }
  if (/^Weapon 2(?: Swap)?$/.test(key))
    return 'Check off-hand requirements and which skills use this weapon set.';
  if (key === 'Boots') return 'Look for movement speed. ' + defense;
  if (key === 'Amulet' && goal)
    return 'Check Strength and Dexterity requirements on both swords before taking Giant’s Blood.';
  if ((key.startsWith('Ring') || key === 'Gloves') && melee)
    return 'Compare added physical damage to attacks. ' + defense;
  if (['Helmet', 'Body Armour', 'Belt', 'Gloves', 'Amulet', 'Ring 1', 'Ring 2', 'Ring 3'].includes(key))
    return defense;
}

/** Generate slot hints without copying item names, free text or identifiers from the save. */
export function plannerGear(build, slots, goal, warnings) {
  if (!slots.size) {
    warnings.push('PoB2 inventory slot mappings are unavailable. Gear hints were omitted.');
    return [];
  }
  const gear = build.gear ?? build.character?.fields?.gear ?? '';
  const skills = build.skills ?? build.character?.fields?.skills ?? '';
  const melee = goal || /\b(Perforate|Bloodied Blade|Eviscerate)\b/i.test(skills);
  const hints = [];
  const included = new Set();
  const missing = new Set();
  let thirdSet = false;
  for (const row of gear.split(/\r?\n(?![ \t])/)) {
    const match = /^([A-Za-z0-9 ]+?)(?: \(set ([123])[^)]*\))? [—-] /.exec(row);
    if (!match) continue;
    const [, name, set] = match;
    if (set === '3' || /^(?:Weapon3|Offhand3|Weapon [12] Set 3)$/.test(name)) {
      thirdSet = true;
      continue;
    }
    const key = slotName(name, set);
    const hint = gearHint(key, row, melee, goal);
    if (!hint) continue;
    const slot = slots.get(key);
    if (!slot) {
      missing.add(key);
      continue;
    }
    const address = slot.inventory_id + '/' + slot.slot_x;
    if (included.has(address)) continue;
    hints.push({ ...slot, additional_text: hint });
    included.add(address);
  }
  if (thirdSet) warnings.push('Skipped gear in weapon set 3. The planner supports only the first two sets.');
  if (missing.size)
    warnings.push(
      'Omitted gear hints for slots missing from the PoB2 inventory mappings (' + missing.size + ').'
    );
  return hints;
}
