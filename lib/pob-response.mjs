import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { normalizeCharacter } from './character.mjs';
import { MAX_BYTES } from './import-limits.mjs';
import { parseSavedCharacter } from './pob-build.mjs';
import { matchingSave, readSave, saveKey, scan } from './pob-saves.mjs';
import { characterTree, enrichTree } from './pobtree.mjs';

// A recent timestamp alone cannot establish that the XML belongs to this character.
async function savedTotals(character, folders) {
  const { fields, tree, game } = character;
  if (!fields.gear || !fields.level || !tree?.ids?.length) return;
  const rares = fields.gear
    .split('\n')
    .map(line => line.match(/^.+? - (.+?) \/ .+?\(Rare[,)]/)?.[1])
    .filter(Boolean);
  if (rares.length < 4) return;
  const { entries } = await scan(folders, 'poe2');
  const entry = matchingSave(entries, character);
  if (!entry) return;
  const { text, modified } = await readSave(entry);
  if (modified !== entry.summary.modified) return;
  const saved = parseSavedCharacter({ game, text }).fields;
  if (
    saved.level !== fields.level ||
    saved.className !== fields.className ||
    !rares.every(name => saved.gear?.includes('— ' + name + ' ('))
  )
    return;
  const allocations = new Set(characterTree(saved).ids);
  if (tree.ids.filter(id => allocations.has(id)).length < Math.ceil(tree.ids.length * 0.9)) return;
  return saved.gear.split('\n').find(line => line.startsWith('PoB totals (saved configuration)'));
}

async function loadResponse(path, install, folders) {
  const { text, modified } = await readSave({ path, root: install });
  const raw = JSON.parse(text).character;
  // The same file can hold a list or account response. Keep only a single character with gameplay data.
  if (raw?.realm !== 'poe2' || (!Array.isArray(raw.equipment) && !Array.isArray(raw.skills) && !raw.passives))
    return;
  const { id, ...data } = normalizeCharacter('poe2', raw);
  const character = await enrichTree(
    {
      ...data,
      fromGame: true,
      source: 'pob',
      modified,
      key: saveKey('ggg', 'poe2', id)
    },
    install
  );
  if (Array.isArray(raw.jewels)) character.jewelCount = raw.jewels.length;
  // The matching XML is optional. An incomplete save should never block the game import.
  const totals = await savedTotals(character, folders).catch(() => undefined);
  if (totals) character.pobTotals = totals;
  return character;
}

/** Cache one normalized game response per roster. Never retain the raw API response or an account ID. */
export function createResponseReader(install, folders) {
  const path = install && join(install, 'poe_api_response.json');
  let cached;

  return async function latest() {
    if (!path) return;
    const stat = await lstat(path).catch(() => null);
    if (!stat?.isFile() || !stat.size || stat.size > MAX_BYTES) {
      cached = undefined;
      return;
    }
    const stamp = [stat.ino, stat.ctimeMs, stat.mtimeMs, stat.size].join('-');
    if (cached?.stamp === stamp) return cached.value;
    try {
      const value = await loadResponse(path, install, folders);
      cached = { stamp, value };
      return value;
    } catch {
      // PoB2 may still be writing JSON. Retry at the next poll without offering a stale selection.
      cached = undefined;
    }
  };
}
