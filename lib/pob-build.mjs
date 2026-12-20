import { checkLength, importText, MAX_FIELD } from './import-limits.mjs';
import { activeSet, children, decodeExport, label, malformed, readPobDocument } from './pob-xml.mjs';
import { readEquipment } from './pob-items.mjs';

const enabled = node =>
  !/^(?:false|0)$/i.test(node.attrs.enabled) && !/^(?:true|1)$/i.test(node.attrs.removed);
const unique = values => [...new Set(values.filter(Boolean))];

function createOutput(detailed) {
  const fields = {},
    warnings = [];
  const notices = new Set();
  // Enforce the limit as entries are collected. Many slots can reference
  // the same item, so avoid expanding the entire list before checking it.
  function add(field, entry) {
    if (!entry) return;
    const previous = fields[field];
    const length = (previous ? previous.length + 1 : 0) + entry.length;
    if (!detailed) checkLength(field, length);
    if (length > MAX_FIELD) {
      notices.add('Some ' + field + ' entries exceeded the 12,000 character limit and were omitted.');
      return;
    }
    fields[field] = previous ? previous + '\n' + entry : entry;
  }
  return { fields, warnings, notices, detailed, add };
}

function gemName({ attrs }, detailed) {
  const name = label(attrs.nameSpec || attrs.name);
  if (!name || !detailed) return name;
  const details = [];
  if (/^[1-9]\d{0,2}$/.test(attrs.level)) details.push('level ' + attrs.level);
  if (/^[1-9]\d{0,2}$/.test(attrs.quality)) details.push(attrs.quality + '% quality');
  if (attrs.corrupted === 'true') details.push('corrupted');
  return details.length ? name + ' (' + details.join(', ') + ')' : name;
}

function readSkills(root, build, { detailed, warnings, add }) {
  const skills = activeSet(children(root, 'Skills')[0], 'SkillSet', warnings);
  let groups = 0;
  for (const [index, group] of children(skills, 'Skill').entries()) {
    if (!enabled(group)) continue;
    const gems = children(group, 'Gem')
      .filter(enabled)
      .map(gem => gemName(gem, detailed))
      .filter(Boolean);
    if (!gems.length) continue;
    const main = detailed && index + 1 === Number(build.mainSocketGroup) ? 'Main - ' : '';
    const off = [1, 2, 3].filter(n => group.attrs['set' + n] === 'false');
    const restriction = detailed && off.length ? ' [off in weapon set ' + off.join(', ') + ']' : '';
    add('skills', main + gems.join(' + ') + restriction);
    groups++;
  }
  return skills ? groups : null;
}

function readOverrides(spec, ids, add) {
  const overrides = children(spec, 'Overrides')[0];
  const attributes = [
    ['strNodes', 'Strength'],
    ['intNodes', 'Intelligence'],
    ['dexNodes', 'Dexterity']
  ];
  for (const { attrs } of children(overrides, 'AttributeOverride')) {
    for (const [key, stat] of attributes) {
      for (const id of new Set((attrs[key] || '').split(',').map(s => s.trim()))) {
        if (ids.has(id)) add('passives', id + ' - ' + stat + ' | +5 to ' + stat);
      }
    }
  }
  for (const { attrs } of children(overrides, 'VariantOverride')) {
    if (ids.has(attrs.nodeId) && /^\d{1,9}$/.test(attrs.effectId)) {
      add('passives', 'Variant ' + attrs.nodeId + ' effect ' + attrs.effectId);
    }
  }
}

function readPassives(root, { fields, warnings, notices, detailed, add }) {
  const tree = children(root, 'Tree')[0];
  const spec = children(tree, 'Spec')[Number(tree?.attrs.activeSpec ?? 1) - 1];
  if (tree?.attrs.activeSpec && !spec)
    warnings.push('The selected passive tree was missing. Its details were skipped.');
  const nodes = spec?.attrs.nodes;
  const ids = new Set(
    nodes
      ?.split(',')
      .map(s => s.trim())
      .filter(s => /^\d+$/.test(s))
  );
  const count = nodes === undefined ? null : ids.size;
  if (!count) return { spec, ids, count };
  const heading = count + ' listed passive node ID' + (count === 1 ? '' : 's');
  if (!detailed) {
    fields.passives = heading + ' (reference only)';
    return { spec, ids, count };
  }

  const version = spec.attrs.treeVersion;
  const suffix = /^[\d._-]{1,20}$/.test(version) ? ' (tree ' + version + ')' : '';
  const list = heading + suffix + ' - ' + [...ids].join(', ');
  if (list.length <= MAX_FIELD) fields.passives = list;
  else {
    fields.passives = heading;
    notices.add('The passive ID list exceeded 12,000 characters. Only its count is shown.');
  }
  for (const set of spec.children.filter(node => /^WeaponSet[1-3]$/.test(node.name))) {
    const subset = set.attrs.nodes
      ?.split(',')
      .map(s => s.trim())
      .filter(id => ids.has(id));
    if (subset?.length) add('passives', 'Weapon set ' + set.name.at(-1) + ' only - ' + subset.join(', '));
  }
  for (const [, id, effect] of (spec.attrs.masteryEffects ?? '').matchAll(/\{(\d+),(\d+)\}/g)) {
    if (ids.has(id)) add('passives', 'Mastery ' + id + ' effect ' + effect);
  }
  readOverrides(spec, ids, add);
  notices.add('Passive IDs need the matching tree version. Verify node names in Path of Building.');
  return { spec, ids, count };
}

function fromPob(game, xml, detailed) {
  const { root, version, buildNode } = readPobDocument(game, xml);
  const build = buildNode.attrs;
  const output = createOutput(detailed);
  const { fields, warnings, notices } = output;
  const classes = unique([label(build.className), label(build.ascendClassName)]).filter(
    c => !/^(?:none|unascended)$/i.test(c)
  );
  if (classes.length) fields.className = classes.join(' / ');
  checkLength('className', fields.className?.length ?? 0);
  if (/^[1-9]\d{0,3}$/.test(build.level)) fields.level = build.level;

  const groups = readSkills(root, build, output);
  const tree = readPassives(root, output);
  const slots = readEquipment(root, buildNode, tree, output);
  if (detailed) {
    const counts = { equipment: slots, skills: groups, passives: tree.count };
    if (!children(root, 'Skills').length) notices.add('No skills section was saved.');
    if (tree.count === null) notices.add('No active passive node list was available.');
    return { fields, warnings: unique([...warnings, ...notices]), counts };
  }
  warnings.push(
    'This preview omits item modifiers, tree layout and calculations. Check the original in Path of Building.'
  );
  const details = [
    fields.className,
    fields.level && 'Level ' + fields.level,
    groups && groups + (groups === 1 ? ' skill group' : ' skill groups'),
    slots && slots + (slots === 1 ? ' equipped item' : ' equipped items'),
    fields.passives
  ].filter(Boolean);
  return { kind: 'pob', fields, warnings, summary: ['PoE ' + version, ...details].join(' · ') };
}

/** Return a limited reference preview, or undefined for text outside PoB's formats. */
export function pobReference(game, text) {
  const xml = text.startsWith('<') ? text : decodeExport(text);
  if (xml !== undefined) return fromPob(game, xml, false);
}

/** Extract the active loadout from an XML save or code, excluding identity and free-form notes. */
export function parseSavedCharacter({ game, text }) {
  const input = importText(text, 'Choose a saved Path of Building XML file or export.');
  const xml = input.startsWith('<') ? input : decodeExport(input);
  if (!xml) throw malformed();
  return fromPob(String(game ?? '').trim(), xml, true);
}
