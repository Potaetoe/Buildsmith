import { game } from './news-schema.mjs';
import { candidateNodes, planData } from './upgrades.mjs';

/** Summarize additions and refunds by name. Conflicting plans provide no search context. */
export function planChanges(build, graph) {
  const plan = build.treePlan;
  if (!plan || !Array.isArray(plan.ids) || !Array.isArray(plan.base)) return;
  const info = graph ? planData(build, graph) : { currentIds: plan.base, plannedIds: plan.ids };
  if (info.warning) return;
  const before = new Set(info.currentIds),
    after = new Set(info.plannedIds);
  const nodes = new Map(graph?.nodes.map(node => [node.id, node]));

  function changes(from, other) {
    const ids = [...from].filter(id => !other.has(id));
    const names = ids
      .slice(0, 24)
      .map(id => nodes.get(id))
      .filter(Boolean)
      .map(node => [node.name, ...(node.stats || []).slice(0, 2)].join(' | ').slice(0, 240));
    return { count: ids.length, names };
  }

  return { additions: changes(after, before), refunds: changes(before, after) };
}

function passiveNames(value, imported) {
  const named = /^\d+ - |^Quest - /;
  const allocation =
    /^(?:\d+ (?:listed|distinct) passive node|Nodes \d+|Weapon (?:set ?)?\d |(?:Variant|Mastery) \d+ effect )/;
  return (value || '')
    .split('\n')
    .filter(line => (imported ? named.test(line) : !allocation.test(line)))
    .map(line => line.replace(/^\d+ - /, ''))
    .join('\n');
}

/** Only imported gameplay fields and the player's current goal and rotation belong in a search. */
export function newsProfile(build, graph) {
  const character = build?.character;
  if (
    build?.game !== game ||
    (character && (character.game !== game || character.realm !== 'poe2' || !character.fields))
  ) {
    throw new Error('Choose a Path of Exile 2 build to explore game news.');
  }
  const fields = character?.fields || build;
  return {
    game,
    patch: fields.patch || build.patch || '',
    className: fields.className || '',
    level: fields.level || '',
    goal: build.goal || '',
    rotation: build.rotation || '',
    skills: fields.skills || '',
    gear: (fields.gear || '').replace(/Jewel at node \d+/g, 'Tree jewel'),
    passives: passiveNames(fields.passives, character),
    setup: character ? (character.fromGame ? 'character import' : 'PoB2 configuration') : 'editable build',
    plannedChanges: planChanges(build, graph)
  };
}

/** Keep candidate IDs locally so a reply can select only an offered, unplanned node. */
export function passiveOptions(build, graph) {
  if (!graph) return [];
  const { warning, plannedIds } = planData(build, graph);
  if (warning) return [];
  return candidateNodes(graph, plannedIds).filter(node => !plannedIds.includes(node.id));
}

/** Expose equivalent choices using request-local groups in place of parent node IDs. */
export function searchPassives(candidates) {
  const groups = new Map();
  return candidates.map(({ name, stats, choices, choiceGroup }, index) => {
    const node = { index, name, stats, choices };
    if (choiceGroup != null) {
      if (!groups.has(choiceGroup)) groups.set(choiceGroup, 'group-' + (groups.size + 1));
      node.choiceGroup = groups.get(choiceGroup);
    }
    return node;
  });
}
