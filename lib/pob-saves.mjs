import { createHash } from 'node:crypto';
import { lstat, open, opendir, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { MAX_BYTES } from './import-limits.mjs';

const MATCH_WINDOW_MS = 90_000;

/** Preserve existing library links without exposing account IDs or absolute paths. */
export function saveKey(source, realm, identity) {
  return createHash('sha256')
    .update(JSON.stringify([source, realm, identity]))
    .digest('hex');
}

/** Hide local paths and filesystem errors when a listed source disappears. */
export function unavailable() {
  const message = 'This save is unavailable. Rescan your Path of Building saves or choose the file manually.';
  throw Object.assign(new Error(message), { status: 409 });
}

/** Discover known Windows save locations unless a portable installation overrides them. */
export function defaultFolders() {
  const custom = process.env.BUILDSMITH_POB2_DIR;
  if (custom) return { poe2: [resolve(custom)] };
  const roots = new Set([homedir(), process.env.OneDrive].filter(Boolean));
  return { poe2: [...roots].map(home => join(home, 'Documents', 'Path of Building (PoE2)', 'Builds')) };
}

export function defaultInstall() {
  return (
    process.env.BUILDSMITH_POB2_HOME ||
    (process.env.APPDATA ? join(process.env.APPDATA, 'Path of Building Community (PoE2)') : '')
  );
}

export function pobGame(realm) {
  if (realm !== 'poe2')
    throw Object.assign(new Error('Select a Path of Exile 2 character.'), { status: 400 });
  return 'Path of Exile 2';
}

function contained(root, path) {
  const sub = relative(root, path);
  return sub && sub !== '..' && !sub.startsWith('..' + sep) && !isAbsolute(sub);
}

/** Return the source timestamp without reading the contents of an unchanged linked save. */
export async function modifiedAt(entry) {
  if (!entry) return;
  const stat = await lstat(entry.path).catch(() => null);
  if (stat?.isFile()) return stat.mtime.toISOString();
}

/** Enumerate known roots under one shared work budget. Only summaries may cross the browser boundary. */
export async function scan(folders, realm) {
  const game = pobGame(realm);
  const entries = new Map();
  let budget = 10_000,
    limited = false;

  async function visit(root, dir, depth) {
    if (depth > 10 || budget <= 0 || entries.size >= 1000) {
      limited = true;
      return;
    }
    try {
      for await (const entry of await opendir(dir)) {
        if (--budget < 0 || entries.size >= 1000) {
          limited = true;
          break;
        }
        if (entry.isSymbolicLink() || entry.name.startsWith('.')) continue;
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          await visit(root, path, depth + 1);
          continue;
        }
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.xml')) continue;
        const modified = await modifiedAt({ path });
        if (!modified) continue;
        const key = saveKey('pob', realm, process.platform === 'win32' ? path.toLowerCase() : path);
        const name = relative(root, path).slice(0, -4).split(sep).join(' / ');
        entries.set(key, { root, path, summary: { source: 'pob', key, name, realm, game, modified } });
      }
    } catch {
      // A moved or inaccessible folder must not block saves in other roots.
    }
  }

  for (const folder of [folders[realm] || []].flat()) {
    const root = await realpath(folder).catch(() => null);
    if (root && (await lstat(root).catch(() => null))?.isDirectory()) await visit(root, root, 0);
  }
  return { entries, limited };
}

/** Select a linked XML or one unambiguous candidate saved alongside the game response. */
export function matchingSave(entries, character) {
  if (!character.fromGame) return entries.get(character.key);
  const modified = Date.parse(character.modified);
  const near = [...entries.values()].filter(
    entry => Math.abs(modified - Date.parse(entry.summary.modified)) <= MATCH_WINDOW_MS
  );
  if (near.length === 1) return near[0];
}

/** Read at most the validated size and discard a file replaced or changed during the read. */
export async function readSave(entry) {
  let file;
  try {
    const { root, path } = entry;
    const actual = await realpath(path);
    if (!contained(root, actual) || relative(path, actual) !== '') unavailable();
    const before = await lstat(path);
    if (!before.isFile() || before.size === 0) unavailable();
    if (before.size > MAX_BYTES)
      throw Object.assign(new Error('Choose a PoB save up to 4 MiB.'), { status: 400 });
    file = await open(path, 'r');
    const bytes = Buffer.alloc(before.size);
    for (let offset = 0; offset < bytes.length; ) {
      const part = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!part.bytesRead) unavailable();
      offset += part.bytesRead;
    }
    const after = await file.stat();
    if (
      !after.isFile() ||
      after.ino !== before.ino ||
      after.dev !== before.dev ||
      after.mtimeMs !== before.mtimeMs ||
      after.ctimeMs !== before.ctimeMs ||
      after.size !== before.size
    ) {
      unavailable();
    }
    return { text: bytes.toString('utf8'), modified: after.mtime.toISOString() };
  } catch (error) {
    if (error.status) throw error;
    unavailable();
  } finally {
    await file?.close();
  }
}
