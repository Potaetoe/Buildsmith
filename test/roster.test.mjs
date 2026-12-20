import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { start } from '../server.mjs';
import { reviewInput } from '../lib/workspace.mjs';

// Test the same loopback API as the desktop application. Every PoB directory,
// character response, library, and game folder below is a temporary fixture.
const source = { source: 'pob', realm: 'poe2' };
const account = 'PrivateAccountMarker';
const rawID = 'abcd1234'.repeat(8);
const xml = (level = 31, skill = 'Perforate') =>
  '<PathOfBuilding2><Build className="Duelist" ascendClassName="Man at Arms" level="' +
  level +
  '"/>' +
  '<Import accountName="' +
  account +
  '"/><Notes>PrivatePoBNotes</Notes>' +
  '<Skills><Skill><Gem nameSpec="' +
  skill +
  '"/><Gem nameSpec="Gouge"/></Skill></Skills>' +
  '<Items><Item id="1">Rarity: RARE\nMock Edge\nGreatsword\nImplicits: 0\n+16 to Strength</Item>' +
  '<Slot itemId="1" name="Weapon 1"/></Items><Tree><Spec nodes="100,101"/></Tree></PathOfBuilding2>';
function response(overrides = {}) {
  return JSON.stringify({
    character: {
      id: rawID,
      name: 'FixtureBlade',
      level: 35,
      class: 'Duelist1',
      league: 'Fixture',
      realm: 'poe2',
      metadata: { version: '1.0.0c' },
      account: { name: account },
      equipment: [{ inventoryId: 'Weapon', typeLine: 'Greatsword', explicitMods: ['+19 to Strength'] }],
      skills: [{ typeLine: 'Perforate', socketedItems: [{ typeLine: 'Gouge', support: true }] }],
      passives: { hashes: [1234, 2345] },
      ...overrides
    }
  });
}
function checkPrivate(data, tempPath) {
  const encoded = JSON.stringify(data);
  for (const marker of [
    rawID,
    account,
    'PrivatePoBNotes',
    '<PathOfBuilding2>',
    JSON.stringify(tempPath).slice(1, -1)
  ]) {
    assert.ok(
      !encoded.includes(marker),
      'Raw input, account details and local paths should stay out of the response'
    );
  }
}
async function open(t) {
  const home = await mkdtemp(join(tmpdir(), 'buildsmith-roster-'));
  const directory = join(home, 'library'),
    saves = join(home, 'Builds'),
    install = join(home, 'PoB2');
  const cache = join(install, 'poe_api_response.json');
  const file = join(saves, 'League', 'Campaign.xml');
  let server,
    origin,
    token,
    state,
    stamp = Date.UTC(2026, 1, 1);
  async function stop() {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
  }
  t.after(async () => {
    await stop();
    await rm(home, { recursive: true, force: true });
  });
  await mkdir(join(saves, 'League'), { recursive: true });
  await mkdir(install);
  async function put(path, text) {
    await writeFile(path, text);
    const modified = new Date((stamp += 3000));
    await utimes(path, modified, modified);
  }
  async function request(path, body, rejected = false, overrides = {}) {
    const headers = { 'x-buildsmith': token, origin, 'content-type': 'application/json', ...overrides };
    const init = body ? { method: 'POST', body: JSON.stringify(body), headers } : { headers };
    const res = await fetch(origin + '/api/' + path, init);
    const result = await res.json();
    if (rejected) {
      assert.ok(
        res.status >= 400 && res.status < 500,
        'Expected rejection of ' + body.op + ', got ' + res.status
      );
      assert.ok(result.error);
      assert.deepEqual(await request('state'), state, 'Rejected operation must leave disk state untouched');
    } else {
      assert.equal(res.status, 200, path + ' ' + (body?.op || '') + ' ' + (result.error || ''));
      if (result.state) state = result.state;
    }
    return result;
  }
  async function restart() {
    await stop();
    ({ server, origin } = await start({
      directory,
      port: 0,
      gameFolder: join(home, 'Game'),
      pobFolders: { poe2: [saves] },
      pobInstall: install
    }));
    token = (await (await fetch(origin)).text()).match(
      /<meta\s+name="buildsmith"\s+content="([a-f0-9]+)"/
    )?.[1];
    assert.ok(token);
    state = await request('state');
  }
  await restart();
  function roster(op, data = {}, rejected = false, headers) {
    return request('characters', { op, version: state.version, ...data }, rejected, headers);
  }
  return {
    home,
    cache,
    file,
    saves,
    put,
    restart,
    request,
    roster,
    get state() {
      return state;
    },
    build(id) {
      return state.builds.find(b => b.id === id);
    },
    async list() {
      return (await roster('list', source)).characters;
    },
    preview(key, rejected = false) {
      return roster('preview', { ...source, key }, rejected);
    },
    save(preview, id, mode = 'new', rejected = false) {
      return roster('import', { id, mode, keepGoal: true, previewId: preview.previewId }, rejected);
    },
    edit(id, build) {
      return request('action', { op: 'edit', version: state.version, id, build });
    }
  };
}

test('PoB2 save discovery and preview stay local, read-only and scoped to listed keys', async t => {
  const app = await open(t);
  const before = app.state;
  assert.equal((await app.roster('status')).canOpen, false);
  assert.deepEqual(await app.list(), []);
  await app.put(app.file, xml());
  await app.put(join(app.saves, 'League', 'ignored.txt'), xml());
  await app.put(join(app.home, 'outside.xml'), xml());
  await app.roster('list', source, true, { 'x-buildsmith': '' });
  await app.roster('list', source, true, { origin: 'https://outside.invalid' });
  await app.roster('list', { source: 'pob', realm: 'pc' }, true);
  await app.preview('../outside.xml', true);
  await app.preview(app.file, true);
  const list = await app.list();
  assert.equal(list.length, 1);
  assert.match(list[0].name, /Campaign/);
  assert.ok(list[0].key && list[0].modified);
  const preview = await app.preview(list[0].key);
  const c = preview.character;
  assert.equal(c.game, 'Path of Exile 2');
  assert.equal(c.fields.level, '31');
  assert.match(c.fields.gear, /\+16 to Strength/);
  assert.match(c.fields.skills, /Perforate.*Gouge/);
  assert.deepEqual(c.counts, { equipment: 1, skills: 1, passives: 2 });
  checkPrivate({ list, preview }, app.home);
  assert.deepEqual(await app.request('state'), before);
  assert.equal(await readFile(app.file, 'utf8'), xml());
});

test('approved preview creates an isolated build, import cannot inject or replay fields', async t => {
  const app = await open(t);
  const initial = app.state.builds[0];
  await app.put(app.file, xml());
  const preview = await app.preview((await app.list())[0].key);
  const params = { mode: 'new', id: initial.id, keepGoal: true, character: { fields: { level: '9999' } } };
  await app.roster('import', params, true);
  await app.request('action', { ...params, op: 'character', version: app.state.version }, true);
  const result = await app.roster('import', { ...params, previewId: preview.previewId });
  const linked = app.build(result.id);
  assert.notEqual(result.id, initial.id);
  assert.deepEqual(app.build(initial.id), initial);
  assert.equal(linked.character.key, preview.character.key);
  assert.equal(linked.level, '31');
  assert.equal(linked.goal, initial.goal);
  assert.equal(linked.notes, '');
  assert.equal(linked.rotation, '');
  assert.deepEqual(linked.sources, []);
  assert.deepEqual(linked.messages, []);
  checkPrivate(linked, app.home);
  await app.save(preview, initial.id, 'new', true);
  await app.restart();
  assert.deepEqual(app.build(result.id), linked);
});

test('file and code inputs support PoE2 only and cannot masquerade as linked saves', async t => {
  const app = await open(t),
    id = app.state.builds[0].id;
  const manual = { source: 'file', realm: 'poe2' };
  for (const text of ['<PathOfBuilding><Build level="20" className="Witch"/></PathOfBuilding>', 'broken!']) {
    await app.roster('preview', { ...manual, text }, true);
  }
  const a = await app.roster('preview', { ...manual, text: xml() });
  const b = await app.roster('preview', { ...manual, text: deflateSync(xml()).toString('base64url') });
  assert.deepEqual(a.character.fields, b.character.fields);
  const result = await app.roster('import', { id, mode: 'new', keepGoal: false, previewId: b.previewId });
  const imported = app.build(result.id);
  assert.equal(imported.character.source, 'file');
  assert.equal(imported.goal, '');
  assert.equal(imported.level, '31');
  checkPrivate(imported, app.home);
});

test('stale or unrelated saves cannot overwrite builds, explicit refresh preserves planning context', async t => {
  const app = await open(t),
    starter = app.state.builds[0].id;
  await app.put(app.file, xml());
  const key = (await app.list())[0].key;
  const stale = await app.preview(key);
  await app.put(app.file, xml(32));
  await app.save(stale, starter, 'new', true);
  const { id } = await app.save(await app.preview(key), starter);
  await app.edit(id, { notes: 'Do a boss test.', goal: 'Custom target', rotation: 'My sequence' });
  await app.put(join(app.saves, 'Other.xml'), xml(44));
  const other = (await app.list()).find(c => c.key !== key);
  await app.save(await app.preview(other.key), id, 'refresh', true);
  await app.put(app.file, xml(33, 'Bloodied Blade'));
  const fresh = await app.preview(key);
  await app.roster('import', { id, mode: 'refresh', version: 1, previewId: fresh.previewId }, true);
  await app.save(await app.preview(key), id, 'refresh');
  const updated = app.build(id);
  assert.equal(updated.level, '33');
  assert.match(updated.skills, /Bloodied Blade/);
  assert.equal(updated.notes, 'Do a boss test.');
  assert.equal(updated.goal, 'Custom target');
  assert.equal(updated.rotation, 'My sequence');
  assert.equal(updated.history[0].snapshot.level, '32');
});

test('the latest PoB2 game character takes precedence and a replaced cache invalidates selection', async t => {
  const app = await open(t);
  await app.put(app.cache, response());
  await app.put(app.file, xml());
  const list = await app.list();
  assert.equal(list.length, 2);
  assert.equal(list[0].fromGame, true);
  assert.equal(list[0].name, 'FixtureBlade');
  const preview = await app.preview(list[0].key);
  const c = preview.character;
  assert.equal(c.fromGame, true);
  assert.equal(c.fields.patch, '1.0.0c');
  assert.equal(c.fields.level, '35');
  assert.match(c.fields.skills, /Perforate.*Gouge/);
  assert.match(c.fields.gear, /\+19 to Strength/);
  assert.deepEqual(c.counts, { equipment: 1, skills: 1, passives: 2 });
  checkPrivate({ list, preview }, app.home);
  await app.put(app.cache, response({ name: 'AnotherFixture', id: 'fe'.repeat(32) }));
  await app.preview(list[0].key, true);
  await app.save(preview, app.state.builds[0].id, 'new', true);
  assert.notEqual((await app.list())[0].key, list[0].key);
});

test('sync identifies PoB2 characters by ID, keeps their plans separate and ignores non-character cache data', async t => {
  const app = await open(t),
    before = app.state.builds.length;
  await app.put(app.cache, response());
  assert.equal((await app.roster('sync')).updated, 1);
  const original = app.state.builds.find(b => b.character?.fromGame);
  assert.ok(original);
  assert.equal(app.state.builds.length, before + 1);
  assert.equal(original.level, '35');
  checkPrivate(original, app.home);
  const version = app.state.version;
  assert.equal((await app.roster('sync')).updated, 0);
  assert.equal(app.state.version, version);
  await app.put(app.cache, response({ level: 36 }));
  assert.equal((await app.roster('sync')).updated, 1);
  assert.equal(app.build(original.id).level, '36');
  assert.equal(app.state.builds.length, before + 1);
  const updated = app.build(original.id);
  await app.put(app.cache, response({ name: 'FixtureTwo', level: 14, id: 'fe'.repeat(32) }));
  assert.equal((await app.roster('sync')).updated, 1);
  assert.equal(app.state.builds.length, before + 2);
  assert.deepEqual(app.build(original.id), updated);
  assert.ok(app.state.builds.some(b => b.character?.fromGame && b.level === '14'));
  const stable = app.state;
  for (const body of [
    '{"character":',
    JSON.stringify({ characters: [JSON.parse(response()).character] }),
    JSON.stringify({ profile: { name: account } })
  ]) {
    await app.put(app.cache, body);
    assert.equal((await app.roster('sync')).updated, 0);
    assert.deepEqual(await app.request('state'), stable);
    assert.equal((await app.list()).length, 0);
  }
});

test('sync follows only linked XML saves after restart and protects pending edits from stale reviews', async t => {
  const app = await open(t);
  await app.put(app.file, xml());
  const { id } = await app.save(await app.preview((await app.list())[0].key), app.state.builds[0].id);
  await app.edit(id, { goal: 'My progression', notes: 'Keep this note' });
  await app.restart();
  const before = app.state.builds.length;
  await app.put(join(app.saves, 'Unlinked.xml'), xml(60));
  await app.put(app.file, xml(34));
  const synced = await app.roster('sync');
  assert.equal(synced.updated, 1);
  assert.equal(synced.conflicts, 0);
  assert.equal(app.state.builds.length, before);
  assert.equal(app.build(id).level, '34');
  assert.equal(app.build(id).goal, 'My progression');
  assert.equal(app.build(id).notes, 'Keep this note');
  await app.edit(id, { gear: 'Planned weapon' });
  await app.put(app.file, xml(35).replace('+16 to Strength', '+23 to Strength'));
  const conflict = await app.roster('sync');
  assert.equal(conflict.conflicts, 1);
  assert.equal(app.build(id).gear, 'Planned weapon');
  const staleReview = await app.request(
    'action',
    {
      op: 'research',
      characterReview: true,
      confirmCloud: false,
      version: app.state.version,
      id
    },
    true
  );
  assert.match(staleReview.error, /changed|refresh/i);
  assert.equal(await readFile(app.file, 'utf8'), xml(35).replace('+16 to Strength', '+23 to Strength'));
});

test('guided reviews use the snapshot, saved rotation and goal without identity, notes or future gear', async t => {
  const app = await open(t);
  await app.put(app.cache, response());
  await app.roster('sync');
  const { id } = app.state.builds.find(b => b.character?.fromGame);
  await app.edit(id, {
    level: '66',
    notes: 'PrivatePlanNotes',
    rotation: 'Perforate into Rending Dash',
    goal: 'Eviscerate',
    gear: 'CustomFutureWeapon',
    skills: 'PlannedSkill'
  });
  const profile = app.build(id);
  const context = {
    ...profile,
    messages: [{ role: 'user', content: 'PrivateChat' }],
    sources: [{ id: 'one', title: 'PrivateGuide', text: 'PrivateReference' }]
  };
  const input = reviewInput(context, {
    characterReview: true,
    sourceIds: ['one'],
    request: 'PrivateQuestion'
  });
  checkPrivate(input, app.home);
  assert.doesNotMatch(JSON.stringify(input), /FixtureBlade|Private|CustomFutureWeapon|PlannedSkill/);
  assert.equal(input.build.level, '35');
  assert.equal(input.build.goal, 'Eviscerate');
  assert.equal(input.build.rotation, 'Perforate into Rending Dash');
  assert.match(input.build.gear, /\+19 to Strength/);
  assert.match(input.build.skills, /Perforate.*Gouge/);
  assert.equal(input.history, undefined);
  assert.equal(input.sources, undefined);
});

test('desktop access requires a one-use launch ticket, session cookie and a separate API token', async t => {
  const home = await mkdtemp(join(tmpdir(), 'buildsmith-desktop-'));
  const { server, origin, url } = await start({
    directory: join(home, 'library'),
    port: 0,
    desktop: true,
    gameFolder: join(home, 'game'),
    pobInstall: join(home, 'poe'),
    pobFolders: { poe2: [join(home, 'saves')] }
  });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(home, { recursive: true, force: true });
  });
  assert.equal(server.address().address, '127.0.0.1');
  assert.equal((await fetch(origin)).status, 403);
  const first = await fetch(url, { redirect: 'manual' });
  assert.equal(first.status, 303);
  assert.equal(first.headers.get('location'), '/');
  const setCookie = first.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Strict/i);
  const cookie = setCookie.split(';')[0];
  assert.equal((await fetch(url, { redirect: 'manual' })).status, 403);
  const res = await fetch(origin, { headers: { cookie } });
  assert.equal(res.status, 200);
  const token = (await res.text()).match(/<meta\s+name="buildsmith"\s+content="([a-f0-9]+)"/)?.[1];
  assert.ok(token);
  const get = headers => fetch(origin + '/api/state', { headers });
  assert.equal((await get({ cookie })).status, 403);
  assert.equal((await get({ 'x-buildsmith': token })).status, 403);
  assert.equal((await get({ cookie, 'x-buildsmith': token })).status, 200);
});

test('campaign report matches actual gear, follows PoE2 level gates and retains the original report on sync', async t => {
  const app = await open(t);
  const equipment = [
    {
      inventoryId: 'Weapon',
      typeLine: 'Two Hand Sword',
      properties: [
        { name: 'Physical Damage', values: [['80-120', 0]] },
        { name: 'Attacks per Second', values: [['1.35', 0]] }
      ]
    }
  ];
  await app.put(app.cache, response({ equipment }));
  const first = await app.save(await app.preview((await app.list())[0].key), app.state.builds[0].id);
  const b = app.build(first.id);
  assert.match(b.goal, /Eviscerate/);
  assert.equal(b.research.origin, 'campaign');
  assert.match(b.research.answer, /135\.0 physical weapon DPS/);
  assert.equal(b.research.sourceIds.length, 7);
  assert.deepEqual(b.research.changes, {});
  await app.put(app.cache, response({ level: 41, equipment }));
  await app.roster('sync');
  assert.equal(app.build(first.id).level, '41');
  assert.equal(app.build(first.id).research.profile.level, '35');
  await app.put(app.cache, response({ id: 'other', name: 'Other', level: 41, equipment }));
  const second = await app.roster('sync');
  assert.doesNotMatch(app.build(second.id).goal, /Eviscerate/);
  assert.equal(app.build(second.id).research, undefined);
});

test('a newer copy of one XML does not suppress updates to an older linked build', async t => {
  const app = await open(t);
  await app.put(app.file, xml(31));
  const [{ key }] = await app.list();
  const old = await app.save(await app.preview(key), app.state.builds[0].id);
  await app.put(app.file, xml(32));
  const recent = await app.save(await app.preview(key), old.id);
  assert.equal(app.build(old.id).level, '31');
  assert.equal((await app.roster('sync')).updated, 1);
  assert.equal(app.build(old.id).level, '32');
  assert.equal(app.build(recent.id).level, '32');
});

test('missing linked saves are skipped together and can be found again after restart', async t => {
  const app = await open(t);
  const other = join(app.saves, 'Other.xml');
  await app.put(app.file, xml(24));
  await app.put(other, xml(30));
  for (const { key } of await app.list()) await app.save(await app.preview(key), app.state.builds[0].id);
  await rm(app.file);
  await rm(other);
  await app.restart();
  assert.equal((await app.roster('sync')).skipped, 2);
  await app.put(app.file, xml(25));
  await app.put(other, xml(31));
  const result = await app.roster('sync');
  assert.equal(result.updated, 2);
  assert.deepEqual(
    result.state.builds
      .filter(b => b.character)
      .map(b => b.level)
      .sort(),
    ['25', '31']
  );
});

test('settings persist across restarts and reject invalid changes atomically', async t => {
  const app = await open(t);
  const id = app.state.builds[0].id;
  const act = (options, reject = false, op = 'configure') =>
    app.request('action', { op, id, options, version: app.state.version }, reject);
  await act({ cloud: false, autoExport: false, gearPriority: 'defence', stage: 'endgame' });
  await app.restart();
  assert.equal(app.state.preferences.cloud, false);
  assert.equal(app.build(id).preferences.gearPriority, 'defence');
  for (const invalid of [
    { cloud: true, stage: 'unknown' },
    { autoApply: 1 },
    { constructor: 'a' },
    { other: true }
  ])
    await act(invalid, true);
  for (const op of ['news', 'research']) await act({}, true, op);
});
