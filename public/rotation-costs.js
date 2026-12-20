/** Sum each use and report unknown steps separately from free casts. */
export function sequenceCost(steps, costs) {
  let mana = 0;
  const unknown = [];
  for (const name of steps) {
    const matches = costs.filter(c => c.name === name);
    if (matches.length !== 1 || !Number.isFinite(matches[0].mana)) unknown.push(name);
    else mana += matches[0].mana;
  }
  return { mana, unknown };
}

export function routines(text, names) {
  const parts = String(text || '').split(/(?=\b(?:packs|boss(?:es)?)\s*:)/i);
  const unique = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!unique.length) return [];
  const pattern = new RegExp(
    '(?<![\\p{L}\\p{N}])(?:' +
      unique.map(n => n.replace(/[.*+?^$()|[\]\\]/g, '\\$&')).join('|') +
      ')(?![\\p{L}\\p{N}])',
    'giu'
  );
  return parts
    .map(part => {
      const label = part.match(/^(packs|boss(?:es)?)\s*:/i)?.[1] || 'Rotation';
      const steps = [...part.split(/\b(?:repeat|fallback)\b/i)[0].matchAll(pattern)]
        .map(m => unique.find(n => n.toLowerCase() === m[0].toLowerCase()))
        .slice(0, 20);
      return { label, steps };
    })
    .filter(r => r.steps.length);
}

/** Return the minimum starting resource needed to avoid a negative balance. */
export function resourceBalance(deltas) {
  let net = 0,
    required = 0;
  for (const delta of deltas) {
    if (!Number.isInteger(delta) || Math.abs(delta) > 999) return null;
    net += delta;
    required = Math.max(required, -net);
  }
  return { required, net };
}
