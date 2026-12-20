// Used only by Test-Installed.ps1 on a disposable Windows runner.
import assert from 'node:assert/strict';
import { constants, copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { prepareFixture } from '../test-support/fixture.mjs';

assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(process.env.RUNNER_OS, 'Windows');
const [mode, target, directory, ...args] = process.argv.slice(2);
const installed = name => import(pathToFileURL(join(target, 'lib', name + '.mjs')));
if (mode === 'seed') {
  const [game] = args;
  const f = await prepareFixture();
  try {
    const { workspace } = await import('../lib/workspace.mjs');
    const db = workspace(f.directory, { seed: false });
    await db.act({ op: 'saveTree', id: f.id, version: f.version }, undefined, undefined, undefined, {
      plan: { version: '1_0', base: f.allocations, ids: [...f.allocations, 14] }
    });
    await mkdir(directory, { recursive: true });
    for (const file of ['builds.json', 'builds.json.bak'])
      await copyFile(join(f.directory, file), join(directory, file), constants.COPYFILE_EXCL);
    const { makePlanner } = await import('../lib/planner.mjs');
    const { generateFilter } = await import('../lib/filter.mjs');
    const { saveGameFile } = await import('../lib/game-files.mjs');
    const build = db.read().builds[0];
    await mkdir(game, { recursive: true });
    const planner = await makePlanner(build, { install: f.pobInstall, ids: build.treePlan.ids, goal: true });
    assert.ok(saveGameFile(game, 'planner', planner).saved);
    assert.ok(saveGameFile(game, 'filter', generateFilter(build, {})).saved);
  } finally {
    await f.cleanup();
  }
} else if (mode === 'read') {
  const { workspace } = await installed('workspace');
  const build = workspace(directory).read().builds[0];
  assert.ok(build.character && build.notes && build.history.length && build.treePlan.ids.includes(14));
  console.log('Installed version reads the synthetic character, notes, history and passive plan.');
} else {
  assert.equal(mode, 'download');
  const [version, expected] = args;
  const { desktopUpdates } = await installed('desktop-updates');
  const offline = desktopUpdates({
    version,
    directory,
    fetchImpl: async () => {
      throw Error('offline');
    }
  });
  assert.equal((await offline({ op: 'check' })).status, 'unavailable');
  await assert.rejects(offline({ op: 'download', version: expected }));
  let signal;
  const update = desktopUpdates({
    version,
    directory,
    send: value => {
      signal = value;
    }
  });
  // GitHub's public latest endpoint can briefly lag behind a new release.
  for (let i = 0; i < 12; i++) {
    const result = await update({ op: 'refresh' });
    console.error('Installed updater', result.current, result.status, result.version);
    if (result.status === 'available' && result.version === expected) break;
    if (i === 11) throw Error('Expected release not detected.');
    await delay(10000);
  }
  assert.equal((await update({ op: 'download', version: expected })).ready, true);
  assert.equal((await update({ op: 'install', version: expected, confirm: true })).accepted, true);
  assert.match(signal, /^BUILDSMITH_UPDATE Buildsmith-[a-zA-Z0-9]{6} [a-f0-9]{64}$/);
  console.log(signal);
}
