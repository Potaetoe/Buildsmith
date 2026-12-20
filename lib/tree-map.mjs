import { defaultInstall } from './pob-saves.mjs';
import { characterTree, matchClass } from './pobtree.mjs';
import { localTree } from './tree-data.mjs';
import { backgrounds, decorate, sprites } from './tree-art.mjs';

export { treeAsset } from './tree-art.mjs';

const valid = id => Number.isSafeInteger(id) && id >= 0;
const data = value => (value && typeof value === 'object' ? Object.values(value) : []);
const label = x =>
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Preserve newlines between stats while stripping other control bytes.
  typeof x === 'string' ? x.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim() : '';
const stats = value =>
  data(value)
    .flatMap(x => label(x).split('\n'))
    .filter(Boolean);
const round = x => Math.round(x * 1000) / 1000;
const error = message => Object.assign(new Error(message), { status: 404 });
const finite = (...numbers) => numbers.every(n => Number.isFinite(n) && Math.abs(n) <= 1000000);

function typeOf(n) {
  if (n.classesStart) return 'start';
  if (n.isAscendancyStart) return 'ascendancyStart';
  if (n.isOnlyImage) return 'mastery';
  if (n.isJewelSocket) return 'jewel';
  if (n.isKeystone) return 'keystone';
  return n.isNotable ? 'notable' : 'normal';
}

// PoB2 stores one-based orbit lookup tables and zero-based node offsets.
// Angles are not uniformly spaced. Use its actual radians for every node.
function location(n, tree) {
  const g = tree.groups[n.group],
    orbit = n.orbit + 1;
  const radius = tree.constants.orbitRadii?.[orbit];
  const angle = tree.constants.orbitAnglesByOrbit?.[orbit]?.[n.orbitIndex + 1];
  if (!g || !finite(g.x, g.y, radius, angle)) return;
  return { x: round(g.x + Math.sin(angle) * radius), y: round(g.y - Math.cos(angle) * radius) };
}

// Curved connections have a signed radius index. Send the center of the
// smaller arc for the canvas. Same-ring edges use the shared group center.
function edge(a, b, orbit, tree) {
  const line = [a.id, b.id];
  const radius = tree.constants.orbitRadii[Math.abs(orbit) + 1];
  if (orbit && radius > 0) {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      distance = Math.hypot(dx, dy);
    if (distance > 0 && distance < radius * 2) {
      const normal = (Math.sign(orbit) * Math.sqrt(radius * radius - (distance * distance) / 4)) / distance;
      return [...line, round(a.x + dx / 2 + normal * dy), round(a.y + dy / 2 - normal * dx)];
    }
  } else if (orbit === 0) {
    const n = tree.nodes[a.id],
      m = tree.nodes[b.id];
    if (n.group === m.group && n.orbit === m.orbit && n.orbit !== 0) {
      const group = tree.groups[n.group];
      return [...line, group.x, group.y];
    }
  }
  return line;
}

function resolve(n, base, asc, snapshot) {
  if (n.isSwitchable) {
    const choice = n.options?.[base?.name] ?? n.options?.[asc?.name];
    if (choice) return { ...n, ...choice };
  }
  if (n.isAttribute || n.isMultipleChoiceVariant) {
    const name = snapshot.attributes?.[n.skill] ?? snapshot.choices?.[n.skill];
    const effect = snapshot.effects?.[n.skill];
    const choice = data(n.options).find(v => v.name === name || (effect && v.effectId === effect));
    if (choice) return { ...n, ...choice };
  }
  return n;
}

/** Build the canvas graph for an imported character using its matching installed tree. */
export async function treeMap(build, installDir = defaultInstall()) {
  const source = build?.character ?? build;
  if (!source || (source.game && source.game !== 'Path of Exile 2'))
    throw error('Choose a PoE2 character first.');
  const profile = source.fields ?? source;
  const snapshot =
    source.tree?.version && Array.isArray(source.tree.ids) ? source.tree : characterTree(source);
  const version = snapshot.version;
  if (!version) throw error('Import a character with a matching PoB2 tree version to display its passives.');
  const tree = await localTree(installDir, version).catch(() => null);
  if (!tree?.groups || !tree.constants?.orbitRadii || !tree.constants?.orbitAnglesByOrbit) {
    throw error('The matching PoB2 tree is unavailable. Check the installed version of Path of Building 2.');
  }
  const { base, asc } = matchClass(tree, snapshot.ascendancy || profile.className || build.className || '');
  const className = [base?.name, asc?.name].filter(Boolean).join(' / ') || profile.className || '';
  const { lookup, assets } = sprites(tree, version);
  const selected = new Set(snapshot.ids.filter(valid)),
    nodes = [],
    edges = [],
    start = [],
    warnings = [];
  const map = new Map(),
    seen = new Set();
  let origin;
  if (!base) warnings.push('No matching class start was found. Check the imported class before editing.');
  for (const [key, record] of Object.entries(tree.nodes)) {
    if (!record || !valid(record.skill) || String(record.skill) !== key) continue;
    const n = resolve(record, base, asc, snapshot),
      id = n.skill;
    if (n.ascendancyName && n.ascendancyName !== asc?.name) continue;
    const requirements = data(n.unlockConstraint?.nodes);
    if (requirements.some(k => !selected.has(k)) && !selected.has(id)) continue;
    const req = n.variantRequirement;
    const effect = req && selected.has(req.nodeId) ? snapshot.effects?.[req.nodeId] : undefined;
    if (req && req.effectId !== effect && !selected.has(id)) continue;
    const coords = location(n, tree);
    if (!coords) continue;
    const type = typeOf(n),
      classes = data(n.classesStart);
    const isStart = type === 'start' || type === 'ascendancyStart';
    const node = {
      id,
      name: classes.length ? classes.join(' / ') : label(n.name),
      stats: stats(n.stats),
      ...coords,
      type,
      eligible:
        Boolean(base) &&
        !isStart &&
        !n.isOnlyImage &&
        !n.isFreeAllocate &&
        // A branch without an effect is a placeholder until the player chooses a variant in PoB2.
        (!req || (req.effectId != null && req.effectId === effect)) &&
        (!n.isMultipleChoiceVariant || selected.has(id))
    };
    if (type === 'start' && classes.includes(base?.name)) {
      start.unshift(id);
      origin = node;
    }
    if (type === 'ascendancyStart') start.push(id);
    if (n.ascendancyName) node.ascendancy = n.ascendancyName;
    if (n.isMultipleChoiceOption) node.choiceOption = true;
    if (n.isAttribute) {
      node.attribute = true;
      node.options = data(n.options).map(v => ({
        name: label(v.name),
        stats: stats(v.stats),
        icon: lookup(v.icon)
      }));
    }
    if (n.isMultipleChoiceVariant) {
      node.variant = true;
      if (!selected.has(id)) node.stats.push('Choose a variant in Path of Building 2 and reimport.');
    }
    if (n.isFreeAllocate) node.free = true;
    decorate(node, n, tree, lookup);
    map.set(id, node);
    nodes.push(node);
  }
  for (const a of nodes) {
    if (a.type === 'mastery') continue;
    for (const link of data(tree.nodes[a.id].connections)) {
      const b = map.get(link?.id);
      if (!b || a === b || b.type === 'mastery' || a.ascendancy !== b.ascendancy) continue;
      const uid = Math.min(a.id, b.id) + '/' + Math.max(a.id, b.id);
      if (seen.has(uid)) continue;
      seen.add(uid);
      // PoB2 may store the link on either endpoint. Only the parent costs an Ascendancy point.
      if (a.choiceOption && tree.nodes[b.id].isMultipleChoice) a.choiceGroup = b.id;
      if (b.choiceOption && tree.nodes[a.id].isMultipleChoice) b.choiceGroup = a.id;
      edges.push(edge(a, b, link.orbit ?? 0, tree));
    }
  }
  for (const node of nodes) {
    if (node.choiceOption && node.choiceGroup == null) node.eligible = false;
  }
  const allocated = [...selected].filter(id => {
    const node = map.get(id);
    return node && node.type !== 'start' && node.type !== 'ascendancyStart' && node.type !== 'mastery';
  });
  const offTree = [...selected].filter(id => !map.has(id));
  const unknown = offTree.filter(id => !snapshot.choices?.[id]);
  if (unknown.length)
    warnings.push('The diagram omits unmapped IDs ' + unknown.join(', ') + '. Your import keeps them.');
  const bonuses = offTree.filter(id => snapshot.choices?.[id]).map(id => snapshot.choices[id]);
  if (bonuses.length)
    warnings.push('The import also includes ' + bonuses.join(', ') + ' outside the diagram.');
  if (!assets['skills.webp'])
    warnings.push('This PoB2 version lacks WebP icons. The diagram uses simple markers.');
  if (!origin && base) warnings.push('The installed tree has no matching class origin.');
  if (!selected.size)
    warnings.push('No allocated passives were imported. This is the unallocated class tree.');
  return {
    version: version.replace('_', '.'),
    className,
    ascendancy: asc?.name || '',
    nodes,
    edges,
    start,
    allocated,
    offTree,
    unknown,
    assets,
    backgrounds: backgrounds(base, asc, origin, lookup),
    warnings
  };
}
