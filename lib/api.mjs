import { preview } from './build-sources.mjs';
import { calculator } from './calculator.mjs';
import { codexStatus } from './codex-install.mjs';
import { gameExports, treeRoutes } from './game-exports.mjs';
import { createReviewSession } from './review-session.mjs';
import { createRoster } from './roster.mjs';
import { workspace } from './workspace.mjs';

/** Bind API handlers to one isolated library and an explicit set of supported routes. */
export function createApi({
  directory,
  gameFolder,
  pobFolders,
  pobInstall,
  desktop,
  updates,
  comparisonEngine
}) {
  const db = workspace(directory);
  const roster = createRoster({ folders: pobFolders, install: pobInstall });
  const files = gameExports({ db, gameFolder, pobInstall });
  const compare = comparisonEngine ?? calculator({ install: pobInstall, folders: pobFolders });
  const session = createReviewSession({ db, roster, compare, files, pobInstall });

  function checkGame(game) {
    if (desktop && game !== undefined && game !== 'Path of Exile 2') {
      throw new Error('Choose a Path of Exile 2 build.');
    }
  }

  function update(data) {
    if (!desktop || !updates || process.env.BUILDSMITH_SMOKE === '1') {
      return { status: 'disabled', message: 'Updates are available in the installed Windows app.' };
    }
    if (session.busy && data.op === 'install') {
      throw Object.assign(new Error('Finish the current Codex request before installing.'), { status: 409 });
    }
    return updates(data);
  }

  const reads = new Map([
    ['/api/state', () => db.read()],
    ['/api/news-progress', () => session.progress],
    ['/api/codex-status', () => codexStatus()]
  ]);
  const commands = new Map([
    ['/api/updates', update],
    [
      '/api/preview',
      data => {
        checkGame(data.game);
        return preview(data.game, data);
      }
    ],
    ['/api/compare', (data, signal) => compare(db, data, signal)],
    ['/api/characters', (data, signal) => roster.handle(data, db, signal)],
    [
      '/api/action',
      (data, signal) => {
        if (data.op === 'new') checkGame(data.build?.game);
        if (data.op === 'import') checkGame(data.file?.build?.game);
        return session.run(data, signal);
      }
    ]
  ]);
  for (const path of treeRoutes) {
    commands.set(path, (data, signal) => files.tree(path, data, signal));
  }
  for (const path of ['/api/filter', '/api/install-filter']) {
    commands.set(path, data => files.filter(path, data));
  }
  return { reads, commands };
}
