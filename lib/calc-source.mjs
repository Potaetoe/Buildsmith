import { isDeepStrictEqual as equal } from 'node:util';
import { defaultFolders, defaultInstall, matchingSave, readSave, scan } from './pob-saves.mjs';
import { characterTree, enrichTree, localTree } from './pobtree.mjs';
import { parseSavedCharacter } from './pob-build.mjs';
import { loadoutFields } from './build-profile.mjs';

function stop(message) {
  throw Object.assign(new Error(message), { status: 409 });
}

// The game and PoB2 label the same slots, gems and modifiers differently.
const slots = {
  Weapon: 'Weapon 1',
  Offhand: 'Weapon 2',
  Helm: 'Helmet',
  BodyArmour: 'Body Armour',
  Ring: 'Ring 1',
  Ring2: 'Ring 2'
};
function equipmentMatches(c, saved) {
  const items = (saved.gear || '').split(/\n(?! {2})/).filter(line => line.includes(' — '));
  const gear = c.fields.gear?.split('\n') || [];
  if (!gear.length || gear.length !== items.length) return false;
  for (const row of gear) {
    const [title, ...properties] = row.split(' | ');
    const [slot, description] = title.split(' - ');
    if (!description) return false;
    const [name, base] = description.replace(/ \([^()]*\)$/, '').split(' / ');
    const label = base ? name + ' (' + base + ')' : name;
    const index = items.findIndex(item => {
      const [position, details] = item.split(' — ');
      const actual = position.split(' (')[0];
      if (slot === 'Flask' ? !/^(Charm|Flask) \d+$/.test(actual) : actual !== (slots[slot] || slot))
        return false;
      return details.split(' [')[0].split('\n')[0] === label;
    });
    if (index < 0) return false;
    const [item] = items.splice(index, 1);
    const lines = item.split('\n  ')[1]?.split(' · ') || [];
    const level = description.match(/ilvl (\d+)/)?.[1];
    if (level && !lines.includes('Item Level: ' + level)) return false;
    for (const property of properties.slice(1)) {
      if (
        /^(Requires |Grants |Item skill |Rune Bonded:|Lasts |Consumes |Currently |Recovers |Physical Damage |Critical Hit Chance |Attacks per Second )/.test(
          property
        )
      )
        continue;
      if (/^Charm\b/.test(item) && property.endsWith(' Resistance')) continue;
      const mod = property
        .replace(/^(?:(?:Implicit|crafted|fractured|mutated|desecrated|Rune) )+/, '')
        .replace(/^(Armour|Energy Shield|Evasion)(?: Rating)? (\d+)$/, '$1: $2')
        .replace(/^Quality \+(\d+)%$/, 'Quality: $1');
      if (!lines.includes(mod)) return false;
    }
  }
  return true;
}

function skillsMatch(c, saved) {
  const key = line =>
    line
      .replace(/^Main - /, '')
      .split(' [')[0]
      .toLowerCase()
      .replace(/quality \+?(\d+)%/g, '$1% quality')
      .replace(/ \(level 1\)(?= \+ |$)/g, '');
  const groups = (saved.skills || '').split('\n').map(key);
  const granted = (c.fields.gear.match(/Item skill [^|\n]+/g) || []).map(s => key(s.slice(11).trim()));
  if (!c.fields.skills || !saved.skills) return false;
  for (const line of c.fields.skills.split('\n')) {
    const id = key(line),
      index = groups.indexOf(id);
    if (index >= 0) groups.splice(index, 1);
    else if (granted.includes(id)) granted.splice(granted.indexOf(id), 1);
    else return false;
  }
  // PoB2 adds default attacks and can repeat tree-granted skills.
  return groups.every(
    group =>
      /^(?:sword slash|default attack|punch)(?: \(|$)/.test(group) ||
      c.fields.skills.split('\n').some(line => key(line) === group)
  );
}

async function gameMatch(c, saved, install) {
  if (
    c.fields.level !== saved.level ||
    c.fields.className !== saved.className ||
    !equipmentMatches(c, saved) ||
    !skillsMatch(c, saved)
  )
    return false;
  if (c.pobTotals && !saved.gear.split('\n').includes(c.pobTotals)) return false;
  const tree = c.tree || characterTree(c),
    actual = characterTree(saved);
  if (
    !tree.version ||
    tree.version !== actual.version ||
    !actual.ids.length ||
    !equal(tree.attributes, actual.attributes) ||
    !equal(tree.effects, actual.effects) ||
    !equal(tree.weaponSets, actual.weaponSets)
  )
    return false;
  // The game includes quest flags. PoB2 adds class and ascendancy roots.
  const graph = await localTree(install, tree.version);
  const allocated = id => !graph.nodes[id]?.classesStart && !graph.nodes[id]?.isAscendancyStart;
  const imported = new Set(tree.ids.filter(id => graph.nodes[id] && allocated(id)));
  return imported.size > 0 && equal(imported, new Set(actual.ids.filter(allocated)));
}

/** Return a verified XML save for an isolated calculation, without exposing its filesystem path. */
export async function calcSource(b, folders = defaultFolders(), install = defaultInstall()) {
  const c = b?.character;
  if (c?.source !== 'pob' || c.realm !== 'poe2' || !c.fields)
    stop('Save your character in PoB2, then import the linked save in My characters.');
  const { entries } = await scan(folders, 'poe2');
  const entry = matchingSave(entries, c);
  const refresh = 'Refresh your character in PoB2, save it with Ctrl+S, then refresh in My characters.';
  if (!entry) stop('No single matching PoB2 save. ' + refresh);
  const { text: xml, modified } = await readSave(entry);
  if (modified !== entry.summary.modified || (!c.fromGame && modified !== c.modified))
    stop('Your save changed. ' + refresh);
  let matches = false;
  try {
    const saved = parseSavedCharacter({ game: c.game, text: xml });
    if (c.fromGame) matches = await gameMatch(c, saved.fields, install);
    else {
      const linked = await enrichTree(saved, install);
      matches = loadoutFields.every(k => linked.fields[k] === c.fields[k]);
    }
  } catch {
    /* Parser errors may contain private XML data. */
  }
  if (!matches) stop('This PoB2 save does not match the imported character. ' + refresh);
  return { xml, source: entry.summary.name };
}
