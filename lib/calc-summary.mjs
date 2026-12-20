import { check } from './build-profile.mjs';

const stats = {
  CombinedDPS: 'Skill DPS',
  AverageDamage: 'Average hit',
  Speed: 'Uses per second',
  HitChance: 'Hit chance (%)',
  BleedDPS: 'Bleed DPS',
  ManaCost: 'Mana cost',
  Life: 'Life',
  EnergyShield: 'Energy shield',
  Mana: 'Mana',
  Spirit: 'Spirit',
  SpiritUnreserved: 'Free Spirit',
  ManaUnreserved: 'Free mana',
  Armour: 'Armour',
  Evasion: 'Evasion',
  TotalEHP: 'Effective hit pool',
  FireResist: 'Fire resist (%)',
  ColdResist: 'Cold resist (%)',
  LightningResist: 'Lightning resist (%)',
  ChaosResist: 'Chaos resist (%)',
  MovementSpeedMod: 'Movement speed (%)',
  Str: 'Strength',
  Dex: 'Dexterity',
  Int: 'Intelligence'
};
const incomplete = 'PoB2 could not calculate this setup. Update PoB2, open the build and save it again.';

function totals(values) {
  check(Number.isFinite(values?.Life), incomplete);
  return Object.fromEntries(
    Object.entries(stats)
      .filter(([key]) => Number.isFinite(values[key]))
      .map(([key, name]) => [name, key === 'MovementSpeedMod' ? values[key] * 100 : values[key]])
  );
}

/** Project supported PoB2 numbers and compatibility warnings. Missing values stay unknown. */
export function summary(result, changes, level) {
  check(result?.error !== 'skill', 'PoB2 could not use the selected skill. Check your active weapon set.');
  check(
    result?.error !== 'item',
    'PoB2 could not equip that item. Check its slot and copy the complete item again.'
  );
  check(result?.error !== 'gem', 'PoB2 did not accept this gem level or setting.');
  check(result?.before && result.after && typeof result.skill === 'string', incomplete);
  const { before, after, skill } = result;
  const warnings = [];
  if (result.mismatch)
    warnings.push('PoB2 calculated different defences from the pasted item. Check the modifiers in PoB2.');
  if (result.partial) warnings.push('PoB2 could not read all item modifiers. Check this swap in PoB2.');
  if (result.requiredLevel > Number(level))
    warnings.push('Requires level ' + result.requiredLevel + '. This is a future upgrade.');
  for (const attr of ['Str', 'Dex', 'Int']) {
    const required = after['Req' + attr];
    if (after[attr] < required) warnings.push('You need ' + required + ' ' + attr + ' for this setup.');
  }
  for (const type of ['Fire', 'Cold', 'Lightning', 'Chaos']) {
    const key = type + 'Resist';
    if (after[key] < 0 && after[key] < before[key])
      warnings.push(type + ' resistance drops to ' + after[key] + '%.');
  }
  if (changes.plan) {
    warnings.push(
      'Plan preview · ' +
        changes.add.length +
        ' added, ' +
        Object.keys(changes.remove).length +
        ' refunded. Check available points.'
    );
  }
  if (!after.CombinedDPS)
    warnings.push('No damage reported. Check the selected skill and weapon set in PoB2.');
  return {
    before: totals(before),
    after: totals(after),
    skill,
    warnings,
    ...(changes.costs && result.costs ? { costs: result.costs, granted: result.granted } : {}),
    ...(changes.active && Number.isFinite(result.activeCost) ? { activeCost: result.activeCost } : {})
  };
}
