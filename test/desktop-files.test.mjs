import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { start } from '../server.mjs';
import { prepareFixture } from '../test-support/fixture.mjs';

async function open(t, options = {}) {
  const f = await prepareFixture();
  t.after(f.cleanup);
  const { origin, server } = await start({ ...f, port: 0, ...options });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const html = await (await fetch(origin)).text();
  const headers = {
    origin,
    'content-type': 'application/json',
    'x-buildsmith': html.match(/name="buildsmith" content="(\w+)"/)[1]
  };
  let version = f.version;
  const call = async (path, body = {}, status = 200) => {
    const response = await fetch(origin + '/api/' + path, {
      method: 'POST',
      headers,
      body: JSON.stringify({ id: f.id, version, ...body })
    });
    const data = await response.json();
    assert.equal(response.status, status, data.error || path);
    if (data.state) version = data.state.version;
    return data;
  };
  return { ...f, call, planDir: join(f.gameFolder, 'BuildPlanner') };
}

test('saved live picks and Undo write matching files in the correct folders without a second review', async t => {
  const f = await open(t);
  await f.call('action', { op: 'configure', options: { autoExport: true } });
  const before = await f.call('planner', { goal: true });
  assert.deepEqual(await readdir(f.gameFolder), []);
  const r = await f.call('action', {
    op: 'applyTreePicks',
    treePicks: [{ id: 61 }],
    settings: { filename: 'custom.filter', content: 'Hide' }
  });
  assert.deepEqual(r.planUpdate.added, f.picks);
  const { planner, filter } = r.files;
  assert.equal(planner.path, join(f.planDir, planner.filename));
  assert.equal(filter.path, join(f.gameFolder, filter.filename));
  const content = await readFile(planner.path, 'utf8');
  const plan = JSON.parse(content);
  assert.equal(plan.name, planner.name);
  assert.notEqual(plan.name, before.plan.name);
  assert.equal(plan.passives.length, f.allocations.length + 2);
  assert.match(plan.passives.find(p => p.id === 'fixture24').additional_text, /Dexterity/);
  assert.equal(await readFile(filter.path, 'utf8'), (await f.call('filter')).content);
  const again = await f.call('planner', { goal: true, autoInstall: true });
  assert.equal(again.content, content);
  assert.equal(again.placement.saved, false);
  await f.call('action', { op: 'undoTreePicks', version: f.version }, 409);
  const undo = await f.call('action', { op: 'undoTreePicks' });
  assert.equal(undo.planUpdate.status, 'undone');
  assert.equal(await readFile(undo.files.planner.path, 'utf8'), before.content);
  assert.equal(undo.files.filter.saved, false);
  assert.equal(await readFile(planner.path, 'utf8'), content);
  assert.equal((await readdir(f.planDir)).length, 2);
});

test('manual plan saves honor the selected stage and goal, and automatic writes preserve edited files', async t => {
  const f = await open(t);
  await f.call('action', { op: 'configure', options: { autoExport: true } });
  const filter = await f.call('filter', { stage: 'endgame', autoInstall: true });
  await writeFile(filter.placement.path, 'User edits');
  const custom = await f.call('save-tree', {
    ids: [...f.allocations, 14],
    settings: { goal: false, stage: 'endgame' }
  });
  assert.notEqual(custom.files.filter.filename, filter.filename);
  assert.equal(await readFile(filter.placement.path, 'utf8'), 'User edits');
  assert.equal(await readFile(custom.files.filter.path, 'utf8'), filter.content);
  const expected = await f.call('planner', { goal: false });
  assert.equal(await readFile(custom.files.planner.path, 'utf8'), expected.content);
  assert.equal((await f.call('filter', { autoInstall: true, stage: 'endgame' })).placement.saved, false);
  const same = await f.call('save-tree', { ids: [...f.allocations, ...f.picks] });
  const refresh = await f.call('action', {
    op: 'applyTreePicks',
    settings: { stage: 'endgame', goal: false }
  });
  assert.equal(refresh.planUpdate.status, 'unchanged');
  assert.equal(refresh.files.filter.path, custom.files.filter.path);
  assert.equal(refresh.files.filter.saved, false);
  assert.notEqual(refresh.files.planner.filename, same.files.planner.filename);
  assert.equal(refresh.state.builds[0].treeHistory.length, same.state.builds[0].treeHistory.length);
  const count = (await readdir(f.planDir)).length;
  await f.call('planner', { autoInstall: true, version: f.version }, 409);
  await f.call('save-tree', { ids: [...f.allocations, 15] }, 400);
  assert.equal((await readdir(f.planDir)).length, count);
});

test('missing game folder keeps the saved plan and both downloadable files available', async t => {
  const f = await open(t, { gameFolder: null });
  await f.call('action', { op: 'configure', options: { autoExport: true } });
  const result = await f.call('action', { op: 'applyTreePicks' });
  assert.equal(result.planUpdate.status, 'applied');
  for (const kind of ['planner', 'filter']) {
    assert.match(result.files[kind].error, /game folder/);
    const preview = await f.call(kind, { autoInstall: true });
    assert.match(preview.placement.error, /game folder/);
    assert.ok(preview.content);
  }
  assert.equal((await f.call('tree')).plannedIds.length, 13);
});

test('draft blocks saved suggestions, blocked planner folder does not prevent filter installation', async t => {
  const f = await open(t);
  await f.call('action', { op: 'configure', options: { autoExport: true } });
  const blocked = await f.call('action', { op: 'applyTreePicks', keepDraft: true });
  assert.equal(blocked.planUpdate.status, 'blocked');
  assert.equal(blocked.files, undefined);
  assert.deepEqual(await readdir(f.gameFolder), []);
  await writeFile(f.planDir, 'unrelated file');
  const saved = await f.call('action', { op: 'applyTreePicks' });
  assert.equal(saved.files.filter.saved, true);
  assert.match(saved.files.planner.error, /regular folder/);
  assert.equal(await readFile(f.planDir, 'utf8'), 'unrelated file');
});

test('a detached news experiment validates stored suggestions, exports, and undoes without changing the import', async t => {
  const { treeMap } = await import('../lib/tree-map.mjs');
  const { profile } = await import('../lib/workspace.mjs');
  const f = await prepareFixture();
  t.after(f.cleanup);
  const file = join(f.directory, 'builds.json');
  const state = JSON.parse(await readFile(file, 'utf8')),
    original = state.builds[0];
  const graph = await treeMap(original, f.pobInstall);
  original.news = {
    date: 'report',
    searches: 1,
    snapshot: original.character.date,
    treeVersion: graph.version,
    profile: profile(original),
    sources: [{ title: 'Example', link: 'https://example.com' }],
    ideas: [{ sourceIds: [0], change: 'Test damage', passiveIds: [14] }]
  };
  await writeFile(file, JSON.stringify(state));
  const { origin, server } = await start({ ...f, port: 0 });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const html = await (await fetch(origin)).text();
  const headers = {
    origin,
    'content-type': 'application/json',
    'x-buildsmith': html.match(/name="buildsmith" content="(\w+)"/)[1]
  };
  let version = f.version,
    id = f.id;
  async function call(op, extra = {}, status = 200) {
    const response = await fetch(origin + '/api/action', {
      method: 'POST',
      headers,
      body: JSON.stringify({ op, id, version, index: 0, date: 'report', ...extra })
    });
    const result = await response.json();
    assert.equal(response.status, status, result.error);
    if (result.state) version = result.state.version;
    return result;
  }
  id = (await call('experiment')).id;
  await call('configure', { options: { autoExport: true } });
  assert.notEqual(id, f.id);
  await call('applyIdea', { date: 'old' }, 400);
  const r = await call('applyIdea', { passiveIds: [24] });
  assert.deepEqual(r.planUpdate.added, [14]);
  assert.equal(r.planUpdate.names[0], graph.nodes.find(n => n.id === 14).name);
  assert.equal(r.files.filter.folder, f.gameFolder);
  assert.equal(r.files.planner.folder, join(f.gameFolder, 'BuildPlanner'));
  assert.deepEqual(
    r.state.builds.find(b => b.id === f.id),
    original
  );
  await call('applyIdea', {}, 400);
  const restored = (await call('undoTreePicks')).state.builds.find(b => b.id === id);
  assert.equal(restored.treePlan, undefined);
  assert.equal(restored.character.source, 'file');
  assert.notEqual(restored.character.key, original.character.key);
  assert.equal(restored.news.planUpdate.status, 'undone');
});
