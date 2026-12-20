import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateFilter } from '../lib/filter.mjs';
import { canInstall, localGameFolder, saveGameFile } from '../lib/game-files.mjs';

const filter = generateFilter({ game: 'Path of Exile 2', level: '35', goal: 'Eviscerate' });
const planner = { filename: 'Buildsmith-PoE2-Eviscerate-L35-12345678.build', content: '{"name":"Test ⚔"}\n' };
const automatic = { allowAlternate: true };

function temp(t) {
  const root = mkdtempSync(join(tmpdir(), 'bs-export-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function createGame(documents) {
  const game = join(documents, 'My Games', 'Path of Exile 2');
  mkdirSync(game, { recursive: true });
  return game;
}

test('discover the Windows known folder first, with local and OneDrive fallbacks', t => {
  const home = temp(t);
  const env = { BUILDSMITH_DOCUMENTS: join(home, 'Mes documents'), OneDrive: join(home, 'OneDrive') };
  const discover = () => localGameFolder({ home, env });
  assert.equal(discover(), undefined);
  assert.deepEqual(readdirSync(home), []);
  for (const documents of [
    join(env.OneDrive, 'Documents'),
    join(home, 'Documents'),
    env.BUILDSMITH_DOCUMENTS
  ]) {
    const expected = createGame(documents);
    assert.equal(discover(), expected);
  }
});

test('place game files in their separate folders and create BuildPlanner only when saving', t => {
  const game = createGame(temp(t));
  const folder = join(game, 'BuildPlanner');
  assert.equal(canInstall(game, 'planner'), true);
  assert.equal(existsSync(folder), false);
  for (const [kind, data, where] of [
    ['filter', filter, game],
    ['planner', planner, folder]
  ]) {
    const path = join(where, data.filename);
    const result = saveGameFile(game, kind, data, automatic);
    assert.deepEqual(result, { folder: where, filename: data.filename, path, saved: true });
    assert.equal(readFileSync(path, 'utf8'), data.content);
    assert.deepEqual(saveGameFile(game, kind, data, automatic), { ...result, saved: false });
  }
  assert.deepEqual(readdirSync(game).sort(), [filter.filename, 'BuildPlanner'].sort());
  assert.deepEqual(readdirSync(folder), [planner.filename]);
});

test('same-name edits survive manual and automatic saves, even if both names are taken', t => {
  const game = createGame(temp(t));
  const original = join(game, filter.filename);
  const edited = '!' + filter.content.slice(1);
  writeFileSync(original, edited);
  assert.throws(() => saveGameFile(game, 'filter', filter), /different file/);
  const alternate = saveGameFile(game, 'filter', filter, automatic);
  assert.match(alternate.filename, /-[a-f0-9]{8}\.filter$/);
  assert.equal(readFileSync(alternate.path, 'utf8'), filter.content);
  assert.deepEqual(saveGameFile(game, 'filter', filter, automatic), { ...alternate, saved: false });
  writeFileSync(alternate.path, 'another edit');
  assert.throws(() => saveGameFile(game, 'filter', filter, automatic), /different file/);
  assert.equal(readFileSync(original, 'utf8'), edited);
  assert.equal(readFileSync(alternate.path, 'utf8'), 'another edit');
  assert.equal(readdirSync(game).length, 2);
});

test('an unknown game root or conflicting BuildPlanner file never triggers folder creation', t => {
  const game = join(temp(t), 'missing');
  for (const root of [undefined, null, game, 'relative']) {
    assert.equal(canInstall(root, 'planner'), false);
    assert.throws(() => saveGameFile(root, 'planner', planner), /Launch PoE2/);
  }
  assert.equal(existsSync(game), false);
  mkdirSync(game);
  const blocked = join(game, 'BuildPlanner');
  writeFileSync(blocked, 'local file');
  assert.equal(canInstall(game, 'planner'), false);
  assert.throws(() => saveGameFile(game, 'planner', planner), /regular folder/);
  assert.equal(readFileSync(blocked, 'utf8'), 'local file');
  assert.equal(canInstall(game, 'filter'), true);
});

test('reject names with path separators, alternate data streams, or mismatched extensions before writing', t => {
  const game = createGame(temp(t));
  for (const filename of [
    '../other.build',
    'Buildsmith-PoE2-..\\other.build',
    'Buildsmith-PoE2-a:b.build',
    'Buildsmith-PoE2-x.build.exe',
    'CON.build',
    filter.filename
  ]) {
    assert.throws(() => saveGameFile(game, 'planner', { ...planner, filename }, automatic), /Regenerate/);
  }
  assert.throws(() => saveGameFile(game, 'unknown', filter), /Choose/);
  assert.deepEqual(readdirSync(game), []);
});

test('recheck canonical paths at save time and refuse redirected game and planner directories', t => {
  const root = temp(t),
    game = createGame(root);
  const folder = join(game, 'BuildPlanner');
  mkdirSync(folder);
  assert.equal(canInstall(game, 'planner'), true);
  // Simulate a changed junction target even on Windows systems without link privileges.
  const actual = realpathSync.native;
  let redirected = folder;
  t.mock.method(realpathSync, 'native', path =>
    path === redirected ? join(root, 'elsewhere') : actual(path)
  );
  assert.equal(canInstall(game, 'planner'), false);
  assert.throws(() => saveGameFile(game, 'planner', planner, automatic), /regular folder/);
  assert.equal(canInstall(game, 'filter'), true);
  redirected = game;
  assert.equal(canInstall(game, 'filter'), false);
  assert.throws(() => saveGameFile(game, 'filter', filter, automatic), /game folder unavailable/);
  assert.deepEqual(readdirSync(game), ['BuildPlanner']);
  assert.deepEqual(readdirSync(folder), []);
});
