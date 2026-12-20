import { join } from 'node:path';
import { characterTree, localTree, matchClass } from './pobtree.mjs';
import { entryId, parsePlanner, passiveId, plannerCounts, plannerText, uint } from './planner-format.mjs';

/** Resolve the imported character's versioned PoB2 tree for both directions of conversion. */
export async function plannerContext(build, options) {
  if (build?.game !== 'Path of Exile 2' || (build.character?.realm && build.character.realm !== 'poe2')) {
    throw new Error('Choose a Path of Exile 2 character.');
  }
  const install =
    options.install ??
    process.env.BUILDSMITH_POB2_HOME ??
    (process.env.APPDATA && join(process.env.APPDATA, 'Path of Building Community (PoE2)'));
  const fields = { ...build, ...build.character?.fields };
  const spec = { ...characterTree(fields), ...build.character?.tree };
  let tree = options.tree;
  if (!tree?.nodes && install && /^\d{1,2}_\d{1,2}$/.test(spec.version)) {
    tree = await localTree(install, spec.version).catch(() => null);
  }
  const { asc } = tree ? matchClass(tree, spec.ascendancy || fields.className || '') : {};
  return { spec, install, tree, asc };
}

function weaponAssignments(sets) {
  const assigned = new Map();
  for (const set of [1, 2, 3]) {
    const ids = sets[set] ?? [];
    if (!Array.isArray(ids) || !ids.every(uint)) throw new Error('Invalid weapon-set node list.');
    for (const id of ids) {
      assigned.set(id, assigned.has(id) && assigned.get(id) !== set ? -1 : set);
    }
  }
  return assigned;
}

function passiveHint(spec, id, note) {
  const attribute = spec.attributes?.[id];
  const choice = ['Strength', 'Dexterity', 'Intelligence'].includes(attribute)
    ? attribute
    : plannerText(spec.choices?.[id], 80);
  return [choice ? 'Choose ' + choice + '.' : '', plannerText(note, 360)].filter(Boolean).join(' ');
}

// PoB2's synthetic cluster hashes and quest bonuses are not native PassiveSkills keys.
function nativeNode(node, id) {
  return (
    uint(id) &&
    id < 65536 &&
    node?.skill === id &&
    typeof node.stringId === 'string' &&
    passiveId.test(node.stringId)
  );
}

/** Translate only the selected allocation, preserving supported weapon sets and choice hints. */
export function plannerPassives({ tree, spec }, options, warnings) {
  const ids = options.ids ?? spec.ids;
  if (!Array.isArray(ids) || ids.length > 6000 || !ids.every(uint)) {
    throw new Error('Select valid numeric passive nodes.');
  }
  if (ids.length && !tree?.nodes) {
    throw new Error(
      'This build needs its matching PoB2 tree. Check your PoB2 installation and patch version.'
    );
  }
  const assignment = weaponAssignments(options.weaponSets ?? spec.weaponSets ?? {});
  const passives = [];
  const omitted = [];
  let unsupported = 0;
  for (const id of new Set(ids)) {
    const node = tree.nodes[id];
    if (!nativeNode(node, id)) {
      omitted.push(id);
      continue;
    }
    const set = assignment.get(id) ?? 0;
    if (set === 3 || set === -1) {
      unsupported++;
      continue;
    }
    const entry = { id: node.stringId, weapon_set: set };
    const hint = passiveHint(spec, id, options.notes?.[id]);
    if (hint) entry.additional_text = hint;
    passives.push(entry);
  }
  if (omitted.length) {
    const sample = omitted.slice(0, 12).join(', ') + (omitted.length > 12 ? ', …' : '');
    warnings.push('Skipped ' + omitted.length + ' unmapped or special passive IDs (' + sample + ').');
  }
  if (unsupported) {
    warnings.push(
      'Skipped ' +
        unsupported +
        ' passives in weapon set 3 or conflicting sets. The planner accepts only sets 0, 1 and 2.'
    );
  }
  if (ids.length && !passives.length)
    throw new Error('No selected passives match native IDs in this PoB2 tree.');
  return passives;
}

function indexPassives(tree) {
  const index = new Map();
  for (const [key, node] of Object.entries(tree.nodes)) {
    if (!nativeNode(node, Number(key))) continue;
    // Ambiguous string IDs cannot identify a unique local passive.
    index.set(node.stringId, index.has(node.stringId) ? undefined : node.skill);
  }
  return index;
}

function inStage(interval, level) {
  if (interval === undefined || level === undefined) return true;
  const [low, high] = Array.isArray(interval) ? interval : [interval, Infinity];
  return level >= low && level <= high;
}

/**
 * Convert one native planner stage into a read-only comparison.
 * @returns {Promise<object>} A partial match must not replace the saved passive plan.
 */
export async function readPlannerIds(build, text, options = {}) {
  const plan = parsePlanner(text);
  const { tree, asc } = await plannerContext(build, options);
  if (!tree?.nodes) throw new Error('Select a character with a matching local PoB2 tree.');
  if (!plan.passives?.length) throw new Error('This .build file has no passive nodes to compare.');
  if (asc && plan.ascendancy && plan.ascendancy !== asc.internalId) {
    throw new Error('This plan uses a different ascendancy. Select a matching character to compare.');
  }
  const { level, graph } = options;
  if (level !== undefined && (!uint(level) || level < 1 || level > 100)) {
    throw new Error('Select a valid planner level from 1 to 100.');
  }
  const index = indexPassives(tree);
  // The full PoB2 tree can include nodes from another ascendancy or a hidden variant.
  const visible = graph && new Set(graph.nodes.filter(node => node.type !== 'mastery').map(node => node.id));
  const unique = new Map();
  let unmatched = 0;
  let ranged = false;
  for (const entry of plan.passives) {
    if (entry.level_interval !== undefined) ranged = true;
    // An unavailable node in a future stage cannot invalidate the requested stage.
    if (!inStage(entry.level_interval, level)) continue;
    const hash = index.get(entryId(entry));
    if (graph?.start.includes(hash)) continue;
    if (hash === undefined || (visible && !visible.has(hash))) {
      unmatched++;
      continue;
    }
    const set = entry.weapon_set ?? 0;
    if (unique.has(hash) && unique.get(hash) !== set) {
      throw new Error('A passive has different weapon sets across stages. Choose a single level to compare.');
    }
    unique.set(hash, set);
  }
  if (!unique.size) throw new Error('No matching passive nodes in this plan and the selected PoB2 tree.');
  const weaponSets = { 1: [], 2: [], 3: [] };
  for (const [id, set] of unique) if (set) weaponSets[set].push(id);
  const warnings = [];
  if (unmatched) {
    const label = unmatched === 1 ? '1 planner node' : unmatched + ' planner nodes';
    warnings.push(label + ' could not be located in this tree. Review the comparison before applying it.');
  }
  if (ranged && level === undefined)
    warnings.push('This plan uses level intervals. The comparison combines all stages.');
  if (plan.ascendancy && !asc)
    warnings.push('The selected character has no confirmed ascendancy. Check class compatibility.');
  return {
    name: plannerText(plan.name, 120),
    ids: [...unique.keys()],
    weaponSets,
    warnings,
    counts: plannerCounts(plan),
    partial: unmatched > 0,
    summary:
      unique.size + (unique.size === 1 ? ' passive node' : ' passive nodes') + ' matched in the local tree.'
  };
}
