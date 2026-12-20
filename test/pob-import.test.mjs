import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rename, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncCharacters } from '../lib/character-sync.mjs';
import { createResponseReader } from '../lib/pob-response.mjs';
import { matchingSave, readSave } from '../lib/pob-saves.mjs';
import { createRoster } from '../lib/roster.mjs';

const time = Date.UTC(2026, 1, 1);
const iso = delta => new Date(time + delta).toISOString();

test('a game response needs a unique XML within 90 seconds, while linked saves require an exact key', () => {
  const entries = new Map([
    ['early', { summary: { modified: iso(-90_000) } }],
    ['late', { summary: { modified: iso(90_001) } }]
  ]);
  const character = { fromGame: true, modified: iso(0) };
  assert.equal(matchingSave(entries, character), entries.get('early'));
  assert.equal(matchingSave(entries, { ...character, modified: iso(1) }), entries.get('late'));
  assert.equal(matchingSave(entries, { ...character, modified: iso(200_000) }), undefined);
  entries.get('early').summary.modified = iso(0);
  assert.equal(matchingSave(entries, { ...character, modified: iso(1) }), undefined);
  assert.equal(matchingSave(entries, { key: 'late' }), entries.get('late'));
  assert.equal(matchingSave(entries, { key: 'missing' }), undefined);
});

test('only verified gear and allocations can supplement a game response with saved totals', async t => {
  const install = await mkdtemp(join(tmpdir(), 'buildsmith-response-'));
  t.after(() => rm(install, { recursive: true, force: true }));
  const folder = join(install, 'Builds');
  await mkdir(folder);
  const cache = join(install, 'poe_api_response.json');
  const file = join(folder, 'Fixture.xml');
  const equipment = ['Boots', 'Gloves', 'Helmet', 'Amulet'].map(slot => ({
    typeLine: slot,
    inventoryId: slot,
    name: 'Synthetic ' + slot,
    rarity: 'Rare'
  }));
  const character = {
    realm: 'poe2',
    id: 'TestId',
    name: 'Fixture',
    class: 'Duelist',
    level: 35,
    equipment,
    passives: { hashes: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }
  };
  const xml =
    '<PathOfBuilding2><Build className="Duelist" level="35"><PlayerStat stat="Life" value="650"/></Build>' +
    '<Items>' +
    equipment
      .map(
        ({ typeLine, name }, index) =>
          '<Item id="' +
          (index + 1) +
          '">Rarity: RARE\n' +
          name +
          '\n' +
          typeLine +
          '</Item>' +
          '<Slot name="' +
          typeLine +
          '" itemId="' +
          (index + 1) +
          '"/>'
      )
      .join('') +
    '</Items><Tree><Spec nodes="1,2,3,4,5,6,7,8,9"/></Tree></PathOfBuilding2>';
  await writeFile(cache, JSON.stringify({ character }));
  await utimes(cache, new Date(time), new Date(time));

  async function importWith(save) {
    await writeFile(file, save);
    await utimes(file, new Date(time), new Date(time));
    const read = createResponseReader(install, { poe2: [folder] });
    return read();
  }

  assert.match((await importWith(xml)).pobTotals, /Life 650/);
  for (const invalid of [
    xml.replace('35', '36'),
    xml.replace('Synthetic Boots', 'Other Boots'),
    xml.replace(',9"', ',11"'),
    xml.slice(0, -10)
  ]) {
    const result = await importWith(invalid);
    assert.equal(result.pobTotals, undefined);
    assert.equal(result.fields.level, '35');
  }
  await assert.rejects(readSave({ root: folder, path: cache }), { status: 409 });
});

test('an equal-size response replacement with the same timestamp invalidates the cached identity', async t => {
  const install = await mkdtemp(join(tmpdir(), 'buildsmith-cache-'));
  t.after(() => rm(install, { recursive: true, force: true }));
  const path = join(install, 'poe_api_response.json');
  const read = createResponseReader(install, { poe2: [] });
  async function replace(id) {
    const character = { realm: 'poe2', id, name: 'Fixture', class: 'Duelist', level: 35, equipment: [] };
    const replacement = join(install, 'response.tmp');
    await writeFile(replacement, JSON.stringify({ character }));
    await utimes(replacement, new Date(time), new Date(time));
    await rename(replacement, path);
    return read();
  }
  const first = await replace('Alpha');
  const second = await replace('Bravo');
  assert.equal(first.modified, second.modified);
  assert.notEqual(first.key, second.key);
});

test('manual previews expire and evict the oldest entry before reaching the library', async () => {
  let now = time;
  const roster = createRoster({ install: '', folders: { poe2: [] }, now: () => now });
  const preview = () =>
    roster.handle({
      op: 'preview',
      source: 'file',
      realm: 'poe2',
      text: '<PathOfBuilding2><Build level="35"/></PathOfBuilding2>'
    });
  const first = await preview();
  let last;
  for (let i = 0; i < 12; i++) last = await preview();
  const save = ({ previewId }) => roster.handle({ op: 'import', previewId });
  await assert.rejects(save(first), /expired/);
  now += 600_000;
  await assert.rejects(save(last), /expired/);
});

test('sync keeps archived, edited and newer snapshots intact and checks cancellation before reading', async () => {
  const character = { key: 'fixture', source: 'pob', fromGame: true, modified: iso(0) };
  const builds = [
    { character, archived: true },
    { character, edited: true },
    { character: { ...character, modified: iso(10) } }
  ];
  const db = {
    syncState: () => ({ builds, version: 1 }),
    act: () => assert.fail('Protected snapshot changed')
  };
  const sources = {
    recent: async () => ({ ...character, modified: iso(5) }),
    linkedEntries: async () => new Map()
  };
  assert.deepEqual(await syncCharacters(1, db, undefined, sources), { updated: 0, conflicts: 2, skipped: 0 });
  await assert.rejects(syncCharacters(0, db, undefined, sources), { status: 409 });
  await assert.rejects(syncCharacters(1, db, AbortSignal.abort(), {}), { name: 'AbortError' });
});
