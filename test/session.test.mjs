import assert from 'node:assert/strict';
import test from 'node:test';
import { createSession } from '../public/session.js';

function sessionFixture(request) {
  const storage = new Map([['active', 'first']]);
  const session = createSession({
    request,
    storage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) }
  });
  const builds = [
    { id: 'first', preferences: { focus: 'swords', stage: 'campaign', goalGem: false } },
    { id: 'second', preferences: { focus: 'bows', stage: 'endgame' } }
  ];
  session.accept({ state: { version: 1, builds } });
  return { session, storage, builds };
}

test('switching characters isolates preferences and file receipts', () => {
  const { session, storage } = sessionFixture();
  const files = { filter: { path: 'first.filter' }, planner: { path: 'first.build' } };
  session.receipts.remember(session.build(), files);
  assert.deepEqual(session.exportSettings(), {
    focus: 'swords',
    stage: 'campaign',
    goal: false,
    autoExport: false
  });
  session.choose('second');
  assert.equal(storage.get('active'), 'second');
  assert.deepEqual(session.exportSettings(), {
    focus: 'bows',
    stage: 'endgame',
    goal: true,
    autoExport: false
  });
  assert.equal(session.receipts.read(session.build()), null);
  session.choose('first');
  assert.deepEqual(session.receipts.read(session.build()), files);
});

test('a delayed response cannot switch selection or restore an old file receipt', () => {
  const { session, builds, storage } = sessionFixture();
  session.accept({ state: { version: 3, builds }, id: 'second' }, true);
  const stale = { state: { version: 2, builds }, id: 'first', files: { planner: { path: 'old.build' } } };
  assert.equal(session.accept(stale, true), false);
  assert.equal(session.state.version, 3);
  assert.equal(session.active, 'second');
  assert.equal(storage.get('active'), 'second');
  assert.equal(session.receipts.read(builds[0]), null);
});

test('character research previews changes until auto-apply is explicitly enabled', async () => {
  const calls = [];
  const { session, builds } = sessionFixture(async (path, body) => {
    calls.push([path, body.id, body.previewOnly]);
    return { state: { ...session.state, version: body.version + 1 }, id: body.id };
  });
  await session.act('research', { characterReview: true });
  session.accept({ state: { version: 3, builds, preferences: { autoApply: true } } });
  await session.act('research', { characterReview: true });
  assert.deepEqual(calls, [
    ['action', 'first', true],
    ['action', 'first', false]
  ]);
});
