import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';

// The host supplies the Windows Documents known folder, including redirection.
// Fall back to conventional locations only if a game folder already exists there.
export function localGameFolder({
  home = process.platform === 'win32' && homedir(),
  env = process.env
} = {}) {
  if (!home) return;
  const roots = [home, env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial];
  const candidates = [
    env.BUILDSMITH_DOCUMENTS,
    ...roots.filter(Boolean).map(root => join(root, 'Documents'))
  ];
  for (const docs of new Set(candidates.filter(Boolean))) {
    const game = join(docs, 'My Games', 'Path of Exile 2');
    if (canInstall(game, 'filter')) return game;
  }
}

// Check the final component with lstat and ancestors via the canonical path.
// A junction above the destination must not silently redirect a game write.
const direct = path => relative(path, realpathSync.native(path)) === '';
const local = path =>
  typeof path === 'string' &&
  isAbsolute(path) &&
  (process.platform !== 'win32' || /^[a-z]:[\\/]/i.test(path));

function destination(game, kind, create) {
  if (!local(game) || !lstatSync(game, { throwIfNoEntry: false })?.isDirectory() || !direct(game)) {
    throw new Error('PoE2 game folder unavailable. Launch PoE2, then reopen Buildsmith or download a copy.');
  }
  if (kind === 'filter') return game;
  if (kind !== 'planner') throw new Error('Choose a PoE2 planner or loot filter.');
  const folder = join(game, 'BuildPlanner');
  if (!lstatSync(folder, { throwIfNoEntry: false })) {
    if (!create) return folder;
    try {
      mkdirSync(folder);
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
  if (!lstatSync(folder).isDirectory() || !direct(folder)) {
    throw new Error(
      'BuildPlanner must be a regular folder inside the PoE2 game folder. Download a copy instead.'
    );
  }
  return folder;
}

export function canInstall(game, kind) {
  try {
    return Boolean(destination(game, kind, false));
  } catch {
    return false;
  }
}

function writeNew(folder, filename, bytes) {
  const path = join(folder, filename);
  try {
    writeFileSync(path, bytes, { flag: 'wx' });
    return { filename, folder, path, saved: true };
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    const info = lstatSync(path);
    if (!info.isFile() || !direct(path))
      throw new Error('That destination is not a regular file. Download a copy instead.');
    if (info.size === bytes.length && readFileSync(path).equals(bytes))
      return { filename, folder, path, saved: false };
  }
}

/** Place server-generated content in a trusted game folder, preserving conflicting files. */
export function saveGameFile(game, kind, { filename, content }, { allowAlternate = false } = {}) {
  const extension = kind === 'planner' ? '.build' : '.filter';
  if (
    typeof filename !== 'string' ||
    !/^Buildsmith-PoE2-[a-z0-9-]+\.(build|filter)$/i.test(filename) ||
    !filename.endsWith(extension) ||
    typeof content !== 'string' ||
    !content.length
  ) {
    throw new Error('Regenerate the PoE2 file before saving it.');
  }
  const bytes = Buffer.from(content, 'utf8');
  try {
    const folder = destination(game, kind, true);
    let result = writeNew(folder, filename, bytes);
    if (!result && allowAlternate) {
      // Preserve edited files and avoid creating another copy on each refresh.
      const suffix = createHash('sha256').update(bytes).digest('hex').slice(0, 8);
      result = writeNew(folder, filename.slice(0, -extension.length) + '-' + suffix + extension, bytes);
    }
    if (result) return result;
    throw new Error('A different file already uses this name. Download a copy with a new name.');
  } catch (err) {
    if (!err.code) throw err;
    throw new Error(
      'Could not save the ' + extension + ' file. Check folder permissions and free space or download a copy.'
    );
  }
}
