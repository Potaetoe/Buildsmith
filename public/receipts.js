/** Only show a save result while the inputs for that export still match. */
export function createReceipts() {
  const entries = new Map();
  const basis = b =>
    JSON.stringify([
      b.character?.date,
      b.treePlan?.date,
      b.level,
      b.patch,
      b.className,
      b.name,
      b.skills,
      b.goal,
      b.rotation,
      b.gear,
      b.passives
    ]);
  const key = (b, kind) => {
    const { goalGem = true, focus = 'auto', stage = 'auto' } = b.preferences ?? {};
    return JSON.stringify([basis(b), kind === 'planner' ? goalGem : [focus, stage]]);
  };
  function read(b) {
    const files = {};
    for (const kind of ['filter', 'planner']) {
      const previous = entries.get(b.id)?.[kind];
      if (previous?.basis === key(b, kind)) files[kind] = previous.result;
    }
    return Object.keys(files).length ? files : null;
  }
  function remember(b, files) {
    if (!files || !b) return;
    const entry = entries.get(b.id) ?? {};
    for (const [kind, result] of Object.entries(files)) {
      entry[kind] = { basis: key(b, kind), result };
    }
    entries.set(b.id, entry);
  }
  return { read, remember, clear: () => entries.clear() };
}
