import {lstat, open} from 'node:fs/promises';
import {isAbsolute, join} from 'node:path';

// PoB2 exports tree.lua as a single literal table. Read only that data format.
// Reject executable expressions, functions, duplicate keys and extra statements.
function parseTree(text) {
  const header = /^\s*return\s*\{/.exec(text);
  const entry = /\s*(?:([A-Za-z_]\w*)|\[(?:("(?:[^"\\]|\\.)*")|(\d+))\])\s*=\s*(\{|"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?|true|false)/y;
  const end = /\s*([,}])/y;
  const empty = /\s*\}/y;
  const invalid = () => { throw new Error('Unsupported PoB2 tree data.'); };
  if (!header) invalid();
  let i = header[0].length, size = 0;
  function table(depth) {
    if (depth > 24) invalid();
    const data = Object.create(null);
    for (;;) {
      empty.lastIndex = i;
      if (empty.test(text)) { i = empty.lastIndex; break; }
      entry.lastIndex = i;
      const match = entry.exec(text);
      if (!match || ++size > 500000) invalid();
      const key = match[1] ?? match[3] ?? JSON.parse(match[2]), value = match[4];
      if (Object.hasOwn(data, key)) invalid();
      i = entry.lastIndex;
      data[key] = value === '{' ? table(depth + 1) : JSON.parse(value);
      end.lastIndex = i;
      const delimiter = end.exec(text);
      if (!delimiter) invalid();
      i = end.lastIndex;
      if (delimiter[1] === '}') break;
    }
    return data;
  }
  const tree = table(0);
  if (text.slice(i).trim() || (tree.tree != null && tree.tree !== 'Default') ||
    !tree.nodes || typeof tree.nodes !== 'object') invalid();
  return tree;
}

let recent;
export async function localTree(installDir, version) {
  if (!installDir || !isAbsolute(installDir) || /^[\\/]{2}/.test(installDir) ||
      typeof version !== 'string' || !/^\d{1,2}_\d{1,2}$/.test(version)) return;
  let path = installDir;
  for (const component of ['TreeData', version]) {
    path = join(path, component);
    if (!(await lstat(path)).isDirectory()) return;
  }
  path = join(path, 'tree.lua');
  const info = await lstat(path);
  if (!info.isFile() || info.size > 12 * 1024 * 1024) return;
  const stamp = info.size + '-' + info.mtimeMs + '-' + info.ctimeMs;
  if (recent?.path === path && recent.stamp === stamp) return recent.tree;
  // The updater may replace the tree while a build is being opened. Never read
  // beyond the checked length, and discard a replacement or interrupted update.
  const handle = await open(path,'r');
  const bytes = Buffer.alloc(info.size);
  try {
    for (let offset = 0; offset < bytes.length;) {
      const {bytesRead} = await handle.read(bytes,offset,bytes.length-offset,offset);
      if (!bytesRead) return;
      offset += bytesRead;
    }
    const after = await handle.stat();
    if (after.ino !== info.ino || after.dev !== info.dev || after.size !== info.size ||
        after.mtimeMs !== info.mtimeMs || after.ctimeMs !== info.ctimeMs) return;
  } finally { await handle.close(); }
  const tree = parseTree(bytes.toString('utf8'));
  recent = {path, stamp, tree};
  return tree;
}

function versionOf(patch) {
  const match = /^(\d{1,2})[._](\d{1,2})(?:\.\d{1,3}[a-z]?)?$/.exec(patch);
  return match && match[1] + '_' + match[2];
}

// Only use structured lines emitted by character.mjs and the detailed PoB XML reader.
// A number inside a quest bonus or a stat description is never a node allocation.
function allocations(text) {
  const ids = new Set(), named = new Set();
  for (const line of text.split('\n')) {
    const match = /^(?:Nodes |Weapon set[123] |\d+ listed passive node IDs?(?: \(tree [\d._-]+\))? - )(\d+(?:, \d+)*)$/.exec(line);
    if (match) for (const id of match[1].split(', ')) ids.add(id);
    const label = /^(\d+) - \S/.exec(line);
    if (label) named.add(label[1]);
  }
  return {ids, named};
}

// Canonical import for current characters and snapshots saved before tree support.
// Retain every source ID, including quest flags omitted from PoB's visual tree.
export function characterTree(character) {
  const fields = character?.fields ?? character ?? {};
  const text = typeof fields.passives === 'string' ? fields.passives : '';
  const xml = /^\d+ listed passive node IDs? \(tree ([\d._-]+)\)/.exec(text)?.[1];
  const version = versionOf(xml ?? fields.patch) || '';
  const raw = allocations(text).ids;
  const ids = [...raw].map(Number).filter(Number.isSafeInteger);
  const weaponSets = {1: [], 2: [], 3: []}, attributes = {}, choices = {}, effects = {};
  for (const line of text.split('\n')) {
    const group = /^Weapon set ?([123])(?: only -)? (\d+(?:, \d+)*)$/.exec(line);
    if (group) weaponSets[group[1]] = group[2].split(', ').filter(id => raw.has(id)).map(Number);
    const effect = /^Variant (\d+) effect (\d+)$/.exec(line);
    if (effect && raw.has(effect[1]) && Number.isSafeInteger(+effect[2])) effects[effect[1]] = +effect[2];
    if (line.startsWith('PoB2 tree ')) break;
    const item = /^(\d+) - ([^|\n]{1,180})/.exec(line);
    if (!item || !raw.has(item[1])) continue;
    const name = item[2].trim();
    if (['Strength','Dexterity','Intelligence'].includes(name)) attributes[item[1]] = name;
    else choices[item[1]] = name;
  }
  const ascendancy = /^[A-Za-z]+\d+$/.test(fields.className ?? '') ? fields.className : undefined;
  return {version: xml && fields.patch && versionOf(fields.patch) !== version ? '' : version,
    ids, weaponSets, attributes, choices, effects, ...(ascendancy ? {ascendancy} : {})};
}

export function matchClass(tree, saved = '') {
  const className = saved.replace(/^(?:Duelist \/ )?Man at Arms$/i, 'Master at Arms');
  for (const base of Object.values(tree.classes ?? {})) {
    if (className === base.name) return {base};
    for (const asc of Object.values(base.ascendancies ?? {})) {
      if (className === asc.internalId || className === asc.name || className === base.name+' / '+asc.name) {
        return {base, asc};
      }
    }
  }
  return {};
}

const label = value => typeof value === 'string' ? value.replace(/[\s\u0000-\u001f]+/g, ' ').trim() : '';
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
    if (!className || /\d+$/.test(className)) return;
    const [base, ascendancy] = className.split(' / ');
    const choice = node.options?.[base] ?? node.options?.[ascendancy];
    if (choice) node = {...node, ...choice};
  }
  if (!label(node.name)) return;
  const tag = node.isKeystone ? ' (keystone)' : node.isNotable ? ' (notable)' : '';
  const title = id + ' - ' + label(node.name) + tag;
  const stats = Object.values(node.stats ?? {}).map(label).filter(Boolean);
  return {title, full: [title, ...stats].join(' | ')};
}

export async function enrichTree(character, installDir) {
  const fields = {...character.fields}, warnings = [...(character.warnings ?? [])];
  const result = {...character, fields, warnings};
  if ((character.realm && character.realm !== 'poe2') ||
      (character.game && character.game !== 'Path of Exile 2')) return result;
  result.tree = characterTree(character);
  const rawClass = /^[A-Za-z]+\d+$/.test(fields.className ?? '');
  const text = fields.passives ?? '';
  const {ids, named} = allocations(text);
  const pending = [...ids].filter(id => !named.has(id));
  if (!rawClass && !ids.size) return result;
  const xml = /^\d+ listed passive node IDs? \(tree ([\d._-]+)\)/.exec(text)?.[1];
  const version = versionOf(xml ?? fields.patch);
  if (!version || (xml && fields.patch && versionOf(fields.patch) !== version)) {
    warnings.push('The PoB2 tree version is missing or inconsistent. Original class and node data were kept.');
    return result;
  }
  const display = version.replace('_', '.');
  const tree = await localTree(installDir, version).catch(() => null);
  if (!tree) {
    warnings.push('PoB2 tree ' + display + ' is unavailable or unsupported. Original class and node data were kept.');
    return result;
  }
  if (rawClass) {
    const resolved = classLabel(tree, fields.className);
    if (resolved) fields.className = resolved;
    else warnings.push('The class ID could not be matched to an ascendancy in PoB2 tree ' + display + '.');
  }
  const asc = matchClass(tree,fields.className).asc;
  if (asc?.internalId) result.tree.ascendancy = asc.internalId;
  for (const id of result.tree.ids) {
    const node = tree.nodes[id];
    if (!node?.isMultipleChoiceVariant) continue;
    const option = Object.values(node.options ?? {}).find(v => v.name === result.tree.choices[id] ||
      (result.tree.effects[id] && v.effectId === result.tree.effects[id]));
    if (option?.name && option.effectId) {
      result.tree.effects[id] = option.effectId;
      result.tree.choices[id] = option.name;
    }
  }
  if (!pending.length) return result;
  const nodes = pending.map(id => {
    let node = tree.nodes[id];
    if (node?.isMultipleChoiceVariant && result.tree.effects[id]) {
      const option = Object.values(node.options ?? {}).find(v => v.effectId === result.tree.effects[id]);
      if (option) node = {...node,...option};
    }
    return describe(id, node, fields.className);
  }).filter(Boolean);
  const missing = pending.length - nodes.length;
  if (missing) warnings.push('PoB2 tree ' + display + ' could not identify ' + missing + ' of ' + ids.size + ' allocated nodes. Verify these IDs in game.');
  if (!character.counts?.passives || character.counts.passives === ids.size) {
    result.warnings = warnings.filter(w => !w.startsWith('Some passive nodes have only IDs.') &&
      !w.startsWith('Passive IDs need the matching tree version.'));
  }
  if (!nodes.length) return result;
  const header = text + '\nPoB2 tree ' + display + (named.size ? ' (GGG overrides take priority)' : '');
  const full = [header, ...nodes.map(n => n.full)].join('\n');
  if (full.length <= 12000) fields.passives = full;
  else {
    let compact = header;
    for (const {title} of nodes) {
      if (compact.length + title.length + 1 > 12000) break;
      compact += '\n' + title;
    }
    if (compact.length > header.length) fields.passives = compact;
    result.warnings.push('Some PoB2 passive details were omitted to fit the build. Check the tree in Path of Building.');
  }
  return result;
}
