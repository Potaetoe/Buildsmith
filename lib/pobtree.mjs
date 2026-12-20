import { localTree } from './tree-data.mjs';

export { localTree };

// Alternate Ascendancies can share a number and use a trailing letter in PoB2.
const ascendancyId = /^[A-Za-z]+\d+[a-z]?$/;

function versionOf(patch) {
  const match = /^(\d{1,2})[._](\d{1,2})(?:\.\d{1,3}[a-z]?)?$/.exec(patch);
  return match && match[1] + '_' + match[2];
}

// Only use structured lines emitted by character.mjs and the detailed PoB XML reader.
// A number inside a quest bonus or a stat description is never a node allocation.
function allocations(text) {
  const ids = new Set(),
    named = new Set();
  for (const line of text.split('\n')) {
    const match =
      /^(?:Nodes |Weapon set[123] |\d+ listed passive node IDs?(?: \(tree [\d._-]+\))? - )(\d+(?:, \d+)*)$/.exec(
        line
      );
    if (match) for (const id of match[1].split(', ')) ids.add(id);
    const label = /^(\d+) - \S/.exec(line);
    if (label) named.add(label[1]);
  }
  return { ids, named };
}

/** Preserve all imported IDs, including off-tree quest flags and legacy snapshot data. */
export function characterTree(character) {
  const fields = character?.fields ?? character ?? {};
  const text = typeof fields.passives === 'string' ? fields.passives : '';
  const xml = /^\d+ listed passive node IDs? \(tree ([\d._-]+)\)/.exec(text)?.[1];
  const version = versionOf(xml ?? fields.patch) || '';
  const raw = allocations(text).ids;
  const ids = [...raw].map(Number).filter(Number.isSafeInteger);
  const weaponSets = { 1: [], 2: [], 3: [] },
    attributes = {},
    choices = {},
    effects = {};
  for (const line of text.split('\n')) {
    const group = /^Weapon set ?([123])(?: only -)? (\d+(?:, \d+)*)$/.exec(line);
    if (group)
      weaponSets[group[1]] = group[2]
        .split(', ')
        .filter(id => raw.has(id))
        .map(Number);
    const effect = /^Variant (\d+) effect (\d+)$/.exec(line);
    if (effect && raw.has(effect[1]) && Number.isSafeInteger(+effect[2])) effects[effect[1]] = +effect[2];
    if (line.startsWith('PoB2 tree ')) break;
    const item = /^(\d+) - ([^|\n]{1,180})/.exec(line);
    if (!item || !raw.has(item[1])) continue;
    const name = item[2].trim();
    if (['Strength', 'Dexterity', 'Intelligence'].includes(name)) attributes[item[1]] = name;
    else choices[item[1]] = name;
  }
  const ascendancy = ascendancyId.test(fields.className ?? '') ? fields.className : undefined;
  return {
    version: xml && fields.patch && versionOf(fields.patch) !== version ? '' : version,
    ids,
    weaponSets,
    attributes,
    choices,
    effects,
    ...(ascendancy ? { ascendancy } : {})
  };
}

/** Resolve a class name, ascendancy display name or PoB2 internal ID. */
export function matchClass(tree, saved = '') {
  const className = saved.replace(/^(?:Duelist \/ )?Man at Arms$/i, 'Master at Arms');
  for (const base of Object.values(tree.classes ?? {})) {
    if (className === base.name) return { base };
    for (const asc of Object.values(base.ascendancies ?? {})) {
      if (
        className === asc.internalId ||
        className === asc.name ||
        className === base.name + ' / ' + asc.name
      ) {
        return { base, asc };
      }
    }
  }
  return {};
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: Normalize whitespace and control bytes in PoB2 labels.
const label = value => (typeof value === 'string' ? value.replace(/[\s\u0000-\u001f]+/g, ' ').trim() : '');
function classLabel(tree, internalId) {
  const matches = [];
  for (const base of Object.values(tree.classes ?? {})) {
    for (const asc of Object.values(base?.ascendancies ?? {})) {
      if (asc?.internalId === internalId && label(base.name) && label(asc.name)) {
        matches.push(label(base.name) + ' / ' + label(asc.name));
      }
    }
  }
  return matches.length === 1 && matches[0].length <= 200 ? matches[0] : null;
}

function describe(id, node, className) {
  if (node?.skill !== Number(id)) return;
  if (node.isSwitchable) {
    // PassiveSpec uses the base class option, then the ascendancy, then the default.
    if (!className || ascendancyId.test(className)) return;
    const [base, ascendancy] = className.split(' / ');
    const choice = node.options?.[base] ?? node.options?.[ascendancy];
    if (choice) node = { ...node, ...choice };
  }
  if (!label(node.name)) return;
  const tag = node.isKeystone ? ' (keystone)' : node.isNotable ? ' (notable)' : '';
  const title = id + ' - ' + label(node.name) + tag;
  const stats = Object.values(node.stats ?? {})
    .map(label)
    .filter(Boolean);
  return { title, full: [title, ...stats].join(' | ') };
}

/** Attach local PoB2 names and effects to a copy, preserving the original import. */
export async function enrichTree(character, installDir) {
  const fields = { ...character.fields },
    warnings = [...(character.warnings ?? [])];
  const result = { ...character, fields, warnings };
  if (
    (character.realm && character.realm !== 'poe2') ||
    (character.game && character.game !== 'Path of Exile 2')
  )
    return result;
  result.tree = characterTree(character);
  const rawClass = ascendancyId.test(fields.className ?? '');
  const text = fields.passives ?? '';
  const { ids, named } = allocations(text);
  const pending = [...ids].filter(id => !named.has(id));
  if (!rawClass && !ids.size) return result;
  const xml = /^\d+ listed passive node IDs? \(tree ([\d._-]+)\)/.exec(text)?.[1];
  const version = versionOf(xml ?? fields.patch);
  if (!version || (xml && fields.patch && versionOf(fields.patch) !== version)) {
    warnings.push(
      'The PoB2 tree version is missing or inconsistent. Original class and node data were kept.'
    );
    return result;
  }
  const display = version.replace('_', '.');
  const tree = await localTree(installDir, version).catch(() => null);
  if (!tree) {
    warnings.push(
      'PoB2 tree ' + display + ' is unavailable or unsupported. Original class and node data were kept.'
    );
    return result;
  }
  if (rawClass) {
    const resolved = classLabel(tree, fields.className);
    if (resolved) fields.className = resolved;
    else warnings.push('The class ID could not be matched to an ascendancy in PoB2 tree ' + display + '.');
  }
  const asc = matchClass(tree, fields.className).asc;
  if (asc?.internalId) result.tree.ascendancy = asc.internalId;
  for (const id of result.tree.ids) {
    const node = tree.nodes[id];
    if (!node?.isMultipleChoiceVariant) continue;
    const option = Object.values(node.options ?? {}).find(
      v =>
        v.name === result.tree.choices[id] ||
        (result.tree.effects[id] && v.effectId === result.tree.effects[id])
    );
    if (option?.name && option.effectId) {
      result.tree.effects[id] = option.effectId;
      result.tree.choices[id] = option.name;
    }
  }
  if (!pending.length) return result;
  const nodes = pending
    .map(id => {
      let node = tree.nodes[id];
      if (node?.isMultipleChoiceVariant && result.tree.effects[id]) {
        const option = Object.values(node.options ?? {}).find(v => v.effectId === result.tree.effects[id]);
        if (option) node = { ...node, ...option };
      }
      return describe(id, node, fields.className);
    })
    .filter(Boolean);
  const missing = pending.length - nodes.length;
  if (missing)
    warnings.push(
      'PoB2 tree ' +
        display +
        ' could not identify ' +
        missing +
        ' of ' +
        ids.size +
        ' allocated nodes. Verify these IDs in game.'
    );
  if (!character.counts?.passives || character.counts.passives === ids.size) {
    result.warnings = warnings.filter(
      w =>
        !w.startsWith('Some passive nodes have only IDs.') &&
        !w.startsWith('Passive IDs need the matching tree version.')
    );
  }
  if (!nodes.length) return result;
  const header = text + '\nPoB2 tree ' + display + (named.size ? ' (GGG overrides take priority)' : '');
  const full = [header, ...nodes.map(n => n.full)].join('\n');
  if (full.length <= 12000) fields.passives = full;
  else {
    let compact = header;
    for (const { title } of nodes) {
      if (compact.length + title.length + 1 > 12000) break;
      compact += '\n' + title;
    }
    if (compact.length > header.length) fields.passives = compact;
    result.warnings.push(
      'Some PoB2 passive details were omitted to fit the build. Check the tree in Path of Building.'
    );
  }
  return result;
}
