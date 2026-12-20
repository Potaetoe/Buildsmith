export const filterOptions = Object.freeze({
  focus: Object.freeze({
    auto: 'From build',
    swords: 'Swords',
    maces: 'Maces',
    bows: 'Bows and quivers',
    crossbows: 'Crossbows',
    spears: 'Spears',
    quarterstaves: 'Quarterstaves',
    caster: 'Caster weapons',
    general: 'General gear'
  }),
  stage: Object.freeze({ auto: 'From level', campaign: 'Campaign', endgame: 'Endgame' })
});

const detect = [
  [
    'swords',
    /\b(?:swords?|longswords?|greatswords?|perforate|bloodied blade|eviscerate|greentusk|khanda|arced blade)\b/i
  ],
  ['crossbows', /\b(?:crossbows?|galvanic shards|fragmentation rounds)\b/i],
  ['bows', /\b(?:bows?|quivers?|lightning arrow|poisonburst arrow)\b/i],
  ['maces', /\b(?:maces?|sunder|boneshatter|hammer of the gods)\b/i],
  ['spears', /\b(?:spears?|lightning spear|spearfield)\b/i],
  ['quarterstaves', /\b(?:quarterstaff|quarterstaves|ice strike|tempest flurry)\b/i],
  ['caster', /\b(?:wands?|staves|staff|sceptres?|scepters?|spark|arc|frostbolt|fireball)\b/i]
];

const text = v => (typeof v === 'string' ? v.trim() : '');
function choose(options, key) {
  const value = options[key] === undefined ? 'auto' : options[key];
  if (typeof value !== 'string' || !Object.hasOwn(filterOptions[key], value)) {
    throw new Error('Choose a listed filter ' + key + '.');
  }
  return value;
}
function infer(build) {
  // Prefer current skills over future goals. Do not infer from untrusted source notes.
  const main = /^Main - (.+)$/m.exec(text(build.skills))?.[1];
  for (const v of [main, build.skills, build.gear, build.rotation, build.goal, build.name]) {
    const match = detect.find(([, pattern]) => pattern.test(text(v)));
    if (match) return match[0];
  }
  return /\b(?:master|man) at arms\b/i.test(text(build.className)) ? 'swords' : 'general';
}

/** Resolve a build into allowlisted rule choices. No player-supplied text becomes filter code. */
export function filterProfile(build, options = {}) {
  if (!/^(?:path\s*of\s*exile|poe)\s*(?:2|ii)$/i.test(text(build?.game))) {
    throw new Error('Choose a Path of Exile 2 build to generate this filter.');
  }
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw new Error('Invalid filter options.');
  const requested = choose(options, 'focus');
  const focus = requested === 'auto' ? infer(build) : requested;
  const raw = typeof build.level === 'number' ? String(build.level) : text(build.level);
  if (raw && !/^(?:[1-9]\d?|100)$/.test(raw))
    throw new Error('Use a PoE2 level from 1 to 100, or clear the level.');
  const level = Number(raw);
  let stage = choose(options, 'stage');
  if (stage === 'auto') stage = level >= 65 ? 'endgame' : 'campaign';
  const campaign = stage === 'campaign';
  const fields = [build.skills, build.rotation, build.goal, build.gear, build.passives, build.name]
    .map(text)
    .join(' ');
  const swords = focus === 'swords';
  const eviscerate = swords && /\b(?:eviscerate|greentusk)\b/i.test(fields);
  const giant = swords && /\bgiant['’]?s blood\b/i.test(fields);
  const bleed = swords && /\b(?:bleed(?:ing)?|perforate|bloodied blade|eviscerate)\b/i.test(fields);
  return { requested, focus, stage, level, campaign, swords, eviscerate, giant, bleed };
}
