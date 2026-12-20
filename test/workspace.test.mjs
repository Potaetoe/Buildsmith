import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { workspace } from '../lib/workspace.mjs';
import { openLibrary } from '../lib/library-store.mjs';
import { importCharacter, hasPlanEdits } from '../lib/character-import.mjs';
import { reviewInput } from '../lib/build-review.mjs';
import { revise } from '../lib/build-profile.mjs';

test('character review uses the imported loadout and current goal after local planning edits', () => {
  const snapshot = {
    name: 'Private fixture',
    game: 'Path of Exile 2',
    realm: 'poe2',
    fields: { level: '20', skills: 'Perforate' },
    warnings: []
  };
  const build = importCharacter(snapshot, undefined, { mode: 'new' });
  assert.equal(hasPlanEdits(build), false);
  revise(build, { goal: 'Improve defence', notes: 'Private fixture' }, 'Set goal');
  assert.equal(hasPlanEdits(build), false);
  revise(build, { skills: 'Eviscerate' }, 'Try another skill');
  assert.equal(hasPlanEdits(build), true);
  const review = reviewInput(build, { characterReview: true });
  assert.equal(review.build.skills, 'Perforate');
  assert.equal(review.build.goal, 'Improve defence');
  assert.doesNotMatch(JSON.stringify(review), /Private fixture/);
  assert.equal(reviewInput(build, {}).build.skills, 'Eviscerate');
});

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'buildsmith-store-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'builds.json');
  const db = workspace(dir, { seed: false });
  const id = db.read().builds[0].id;
  const edit = (goal, signal) => db.act({ id, version: 1, op: 'edit', build: { goal } }, signal);
  return { dir, file, db, edit };
}

test('readers and completed actions cannot mutate the stored player plan', async t => {
  const { db, edit, file, dir } = fixture(t);
  const original = readFileSync(file);
  db.read().builds[0].skills = 'Detached';
  const result = await edit('Reach Act 3');
  result.state.builds.length = 0;
  assert.deepEqual(readFileSync(file + '.bak'), original);
  assert.deepEqual(workspace(dir).read(), db.read());
  assert.equal(db.read().builds[0].goal, 'Reach Act 3');
  assert.notEqual(db.read().builds[0].skills, 'Detached');
});

test('an external edit is preserved even if the library version is unchanged', async t => {
  const { db, edit, file, dir } = fixture(t);
  const external = db.read();
  external.builds[0].goal = 'Other window';
  writeFileSync(file, JSON.stringify(external));
  await assert.rejects(edit('Old window'), { status: 409 });
  assert.deepEqual(workspace(dir).read(), external);
  assert.deepEqual(readdirSync(dir), ['builds.json']);
});

test('a delayed result cannot overwrite another commit or its backup', async t => {
  const { dir, edit, file } = fixture(t);
  const other = openLibrary(dir);
  const pending = other.begin(1);
  const before = readFileSync(file);
  const { state } = await edit('First commit');
  assert.throws(() => other.commit(pending), { status: 409 });
  assert.deepEqual(workspace(dir).read(), state);
  assert.deepEqual(readFileSync(file + '.bak'), before);
  assert.equal(readdirSync(dir).length, 2);
});

test('a failed backup keeps the primary intact and the same edit can be retried', async t => {
  const { dir, file, edit, db } = fixture(t);
  const original = readFileSync(file);
  mkdirSync(file + '.bak');
  await assert.rejects(edit('New goal'), e => !!e.code);
  assert.deepEqual(readFileSync(file), original);
  assert.equal(db.read().version, 1);
  assert.equal(readdirSync(dir).length, 2);
  rmdirSync(file + '.bak');
  await edit('New goal');
  assert.deepEqual(readFileSync(file + '.bak'), original);
});

test('cancellation leaves the previous library and backup untouched', async t => {
  const { edit, dir, file } = fixture(t);
  const before = readFileSync(file);
  await assert.rejects(edit('Cancelled', AbortSignal.abort()), /Request stopped/);
  assert.deepEqual(readFileSync(file), before);
  assert.deepEqual(readdirSync(dir), ['builds.json']);
});

test('polling uses immutable sync metadata and only advances after a committed change', async t => {
  const { db, edit, dir } = fixture(t);
  const start = db.syncState();
  assert.equal(start, db.syncState());
  assert.equal(start.builds[0].history, undefined);
  assert.throws(() => {
    start.builds[0].archived = true;
  }, TypeError);
  assert.throws(() => start.builds.pop(), TypeError);
  const ctrl = new AbortController();
  ctrl.abort();
  await assert.rejects(edit('Cancelled', ctrl.signal));
  assert.equal(db.syncState(), start);
  await edit('New goal');
  assert.equal(db.syncState().version, start.version + 1);
  assert.deepEqual(workspace(dir, { seed: false }).syncState(), db.syncState());
});
