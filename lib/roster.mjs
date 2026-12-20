import { randomUUID } from 'node:crypto';
import { syncCharacters } from './character-sync.mjs';
import { MAX_BYTES } from './import-limits.mjs';
import { parseSavedCharacter } from './pob-build.mjs';
import { pobClient } from './pob-client.mjs';
import { createResponseReader } from './pob-response.mjs';
import {
  defaultFolders,
  defaultInstall,
  modifiedAt,
  pobGame,
  readSave,
  scan,
  unavailable
} from './pob-saves.mjs';
import { enrichTree } from './pobtree.mjs';

export { defaultFolders, defaultInstall, readSave, scan };

const MAX_PREVIEWS = 12;
const PREVIEW_TTL_MS = 10 * 60 * 1000;

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

/** Bind previews and opaque save keys to one local session. Only an approved preview may be imported. */
export function createRoster({
  folders = defaultFolders(),
  install = defaultInstall(),
  now = Date.now
} = {}) {
  const { canOpen, launch } = pobClient(install);
  const latest = createResponseReader(install, folders);
  const pending = new Map();
  const timestamp = () => new Date(now()).toISOString();
  let saved = new Map();

  async function recent() {
    const character = await latest();
    if (character) return { ...character, date: timestamp() };
  }

  async function linkedEntries(links) {
    // A single scan covers every missing link after a restart.
    if (links.some(b => !saved.has(b.character.key))) saved = (await scan(folders, 'poe2')).entries;
    return saved;
  }

  async function list({ source, realm }) {
    if (source !== 'pob') fail('Choose Path of Building 2.');
    const [{ entries, limited }, game] = await Promise.all([scan(folders, realm), latest()]);
    saved = entries;
    const characters = [...entries.values()]
      .map(e => e.summary)
      .sort((a, b) => b.modified.localeCompare(a.modified));
    if (game) {
      const { fields, warnings, counts, tree, pobTotals, ...summary } = game;
      characters.unshift({ ...summary, level: fields.level, className: fields.className });
    }
    const warnings = limited
      ? ['Only part of this folder could be listed. Choose the XML file directly if needed.']
      : [];
    return { characters, warnings };
  }

  async function load({ source, realm, key, text }) {
    const game = pobGame(realm);
    let name, modified;
    if (source === 'pob') {
      const entry = saved.get(key);
      if (!entry) {
        const character = await recent();
        if (!character || character.key !== key) unavailable();
        return character;
      }
      ({ text, modified } = await readSave(entry));
      name = entry.summary.name;
    } else if (source === 'file') {
      if (typeof text !== 'string' || !text.trim() || Buffer.byteLength(text) > MAX_BYTES) {
        fail('Choose a PoB2 save or export up to 4 MiB.');
      }
      key = randomUUID();
    } else {
      fail('Select a Path of Exile 2 character.');
    }
    const parsed = parseSavedCharacter({ game, text });
    const { className, level } = parsed.fields;
    if (!name) name = [className || 'Imported build', level && 'Level ' + level].filter(Boolean).join(' - ');
    return enrichTree(
      { source, key, realm, game, name, league: '', ...parsed, modified, date: timestamp() },
      install
    );
  }

  async function preview(data) {
    const character = await load(data);
    const previewId = randomUUID();
    const current = now();
    for (const [id, token] of pending) if (token.until <= current) pending.delete(id);
    while (pending.size >= MAX_PREVIEWS) pending.delete(pending.keys().next().value);
    pending.set(previewId, { character, until: current + PREVIEW_TTL_MS });
    return { previewId, character };
  }

  /** A missing source may be reviewed as a snapshot, but importing a linked preview requires the file. */
  async function checkSave(character, requireFile = false) {
    if (character?.source !== 'pob') return;
    let current;
    if (character.fromGame) {
      const game = await latest();
      if (game?.key === character.key) current = game.modified;
    } else {
      const entry = saved.get(character.key) ?? (await scan(folders, 'poe2')).entries.get(character.key);
      current = await modifiedAt(entry);
    }
    if (!current) {
      if (requireFile) unavailable();
      return;
    }
    if (current !== character.modified) {
      fail('The PoB2 source changed. Preview and refresh it before reviewing or importing.', 409);
    }
  }

  async function importPreview({ previewId, id, version, mode, keepGoal }, db, signal) {
    const token = pending.get(previewId);
    if (!token || token.until <= now()) fail('This preview expired. Preview your character again.', 409);
    await checkSave(token.character, true);
    const result = await db.act(
      { op: 'character', id, version, mode, keepGoal },
      signal,
      undefined,
      token.character
    );
    pending.delete(previewId);
    return result;
  }

  async function handle(data, db, signal) {
    switch (data.op) {
      case 'status':
        return { canOpen: await canOpen() };
      case 'open':
        return launch();
      case 'list':
        return list(data);
      case 'preview':
        return preview(data);
      case 'sync':
        return syncCharacters(data.version, db, signal, { recent, linkedEntries, load });
      case 'import':
        return importPreview(data, db, signal);
      default:
        fail('Unknown character action.');
    }
  }

  return { handle, checkSave };
}
