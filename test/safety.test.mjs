import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { workspace } from '../lib/workspace.mjs';
import { updateTree, undoTree } from '../lib/plan-history.mjs';
import { gameExports } from '../lib/game-exports.mjs';
import { prepareFixture } from '../test-support/fixture.mjs';
import { treeMap } from '../lib/tree-map.mjs';

async function library(t) {
  const dir = mkdtempSync(join(tmpdir(), 'buildsmith-rescue-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = workspace(dir, { seed: false });
  const before = db.read();
  const { state: after } = await db.act({
    op: 'edit',
    id: before.builds[0].id,
    version: before.version,
    build: { goal: 'New plan', notes: 'Private note' }
  });
  return { dir, db, before, after, file: join(dir, 'builds.json') };
}

const preview = db => db.act({ op: 'previewBackup', version: db.read().version });
const restore = (db, token) => db.act({ op: 'restoreBackup', version: db.read().version, token });

test('previous library preview is private, reversible and advances the sync version', async t => {
  const { db, before, after, dir, file } = await library(t);
  const { backup } = await preview(db);
  assert.equal(backup.version, before.version);
  assert.equal(backup.builds[0].name, before.builds[0].name);
  assert.equal(backup.builds[0].notes, undefined);
  assert.deepEqual(db.read(), after);
  const { state } = await restore(db, backup.token);
  assert.deepEqual(state, { ...before, version: after.version + 1 });
  assert.deepEqual(db.syncState().version, state.version);
  assert.deepEqual(JSON.parse(readFileSync(file + '.bak')), after);
  await assert.rejects(restore(db, backup.token), { status: 409 });
  const reopened = workspace(dir, { seed: false });
  const undone = await restore(reopened, (await preview(reopened)).backup.token);
  assert.deepEqual(undone.state.builds, after.builds);
});

test('backup cannot be swapped or replaced with invalid content after preview', async t => {
  const { db, before, after, file } = await library(t);
  const { backup } = await preview(db);
  before.builds[0].goal = 'Other window';
  writeFileSync(file + '.bak', JSON.stringify(before));
  await assert.rejects(restore(db, backup.token), { status: 409 });
  writeFileSync(file + '.bak', '{"builds":[{}],"version":1}');
  await assert.rejects(preview(db), /left intact/);
  assert.deepEqual(JSON.parse(readFileSync(file)), after);
});

for (const missing of [false, true])
  test(
    'rescue a ' + (missing ? 'missing' : 'damaged') + ' primary without silently seeding or writing',
    async t => {
      const { dir, file, before } = await library(t);
      const good = readFileSync(file + '.bak');
      if (missing) rmSync(file);
      else writeFileSync(file, 'interrupted');
      const db = workspace(dir);
      const state = db.read();
      assert.equal(state.recoveryRequired, true);
      assert.deepEqual(state.builds, before.builds);
      await assert.rejects(
        db.act({ op: 'edit', version: state.version, id: state.builds[0].id, build: { goal: 'overwrite' } }),
        /Restore/
      );
      const files = gameExports({ db, gameFolder: dir });
      assert.throws(() => files.filter('/api/filter', { autoInstall: true }), /Restore/);
      await assert.rejects(files.tree('/api/install-planner', {}), /Restore/);
      assert.deepEqual(readFileSync(file + '.bak'), good);
      await restore(db, (await preview(db)).backup.token);
      assert.equal(db.read().recoveryRequired, undefined);
      assert.deepEqual(workspace(dir).read().builds, before.builds);
      assert.deepEqual(readFileSync(file + '.bak'), good);
      if (!missing) {
        const damaged = readdirSync(dir).find(f => f.startsWith('builds.json.damaged-'));
        assert.equal(readFileSync(join(dir, damaged), 'utf8'), 'interrupted');
      }
    }
  );

test('preview checks compatible additions, rejects stale choices and preserves exact undo', async t => {
  const fixture = await prepareFixture();
  t.after(fixture.cleanup);
  const db = workspace(fixture.directory);
  const b = db.read().builds[0];
  const graph = await treeMap(b, fixture.pobInstall);
  const original = structuredClone(b);
  const result = updateTree(b, { graph, previewOnly: true });
  assert.equal(result.status, 'preview');
  assert.deepEqual(result.added, fixture.picks);
  assert.equal(result.beforeCount, fixture.allocations.length);
  assert.equal(result.afterCount, result.beforeCount + result.added.length);
  assert.deepEqual(b.treePlan, original.treePlan);
  assert.deepEqual(b.treeHistory, original.treeHistory);
  assert.deepEqual(b.character, original.character);
  assert.throws(() => updateTree({ ...b, rotation: 'Changed' }, { graph }), /Preview/);
  assert.throws(() => updateTree(b, { graph, keepDraft: true }), /tree edits/);
  const reopened = JSON.parse(JSON.stringify(b));
  assert.deepEqual(updateTree(reopened, { graph }).added, result.added);
  reopened.research = { ...original.research, treePicks: [] };
  const empty = updateTree(reopened, { graph, previewOnly: true }, true);
  assert.equal(empty.status, 'preview');
  assert.equal(empty.canUndoPrevious, true);
  reopened.research = { ...original.research, treePicks: [{ id: 14, reason: 'Alternative' }] };
  const next = updateTree(reopened, { graph, previewOnly: true }, empty.canUndoPrevious);
  assert.equal(next.canUndoPrevious, true);
  assert.equal(next.status, 'preview');
  assert.equal(undoTree(reopened, { graph }).status, 'undone');
  assert.deepEqual(reopened.treePlan, original.treePlan);
  assert.deepEqual(reopened.character, original.character);
});

test('disabling automatic exports still permits explicit filter and planner saves', async t => {
  const f = await prepareFixture();
  t.after(f.cleanup);
  const db = workspace(f.directory);
  const files = gameExports({ ...f, db });
  const saved = await files.tree('/api/save-tree', {
    id: f.id,
    version: f.version,
    ids: f.allocations,
    settings: { autoExport: false }
  });
  assert.deepEqual(saved.files, {});
  assert.deepEqual(readdirSync(f.gameFolder), []);
  const data = { id: f.id, version: saved.state.version };
  const { filename } = await files.tree('/api/planner', data);
  assert.equal((await files.tree('/api/install-planner', { ...data, filename })).saved, true);
  assert.equal(files.filter('/api/install-filter', data).saved, true);
});
