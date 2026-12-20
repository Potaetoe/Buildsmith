import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { basename, join } from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { calculator } from '../lib/calculator.mjs';
import { prepareProof } from '../lib/recommendations.mjs';
import { workspace } from '../lib/workspace.mjs';
import { prepareFixture } from '../test-support/fixture.mjs';

const metadata = {
  main: 1,
  slots: ['Boots'],
  skills: [
    { id: 1, enabled: true, name: 'Perforate', gems: [{ id: 1, name: 'Perforate', level: 8, enabled: true }] }
  ]
};
const result = {
  skill: 'Perforate',
  before: { Life: 500, CombinedDPS: 100 },
  after: { Life: 550, CombinedDPS: 110 }
};

// Use the real coordinator and temporary XML, replacing only the native process and its file check.
async function fixture(t) {
  const f = await prepareFixture();
  t.after(f.cleanup);
  for (const name of ['lua51.dll', 'Launch.lua', 'manifest.xml']) {
    await fs.writeFile(join(f.pobInstall, name), '<version number="1.0"/>');
  }
  const requests = [];
  const stat = fs.lstat;
  t.mock.method(fs, 'lstat', (path, ...args) => {
    if (typeof path === 'string' && basename(path) === 'Calculator.exe')
      return Promise.resolve({ isFile: () => true });
    return stat(path, ...args);
  });
  t.mock.method(childProcess, 'spawn', (exe, args, options) => {
    assert.equal(basename(exe), 'Calculator.exe');
    assert.deepEqual(args, []);
    assert.equal(options.cwd, f.pobInstall);
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() });
    let input = '';
    child.stdin.setEncoding('utf8').on('data', chunk => {
      input += chunk;
    });
    child.stdin.on('end', () => {
      const request = JSON.parse(input);
      requests.push(request);
      const output = request.batch
        ? request.batch.map(change => (change.active ? { error: 'gem' } : result))
        : request.changes
          ? result
          : metadata;
      child.stdout.end(JSON.stringify(output), () => child.emit('close', 0));
    });
    return child;
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  const db = workspace(f.directory);
  const compare = calculator({ install: f.pobInstall, folders: f.pobFolders });
  return { ...f, db, compare, requests, signal: new AbortController().signal };
}

test('manual comparisons use verified XML, remove internal controls and isolate cached results', async t => {
  const { db, compare, id, version, requests, signal } = await fixture(t);
  const gear = { slot: 'Boots', text: 'Rarity: Rare\nExample' };
  const changes = {
    main: 1,
    gear,
    target: [999],
    add: [999],
    mod: {},
    support: {},
    active: {},
    xml: 'other'
  };
  const run = () => compare(db, { id, version, changes }, signal);
  const before = db.read();
  const first = await run();
  first.after.Life = -1;
  assert.equal((await run()).after.Life, 550);
  const calculated = requests.filter(request => request.changes);
  assert.equal(calculated.length, 1);
  assert.match(calculated[0].xml, /^<PathOfBuilding2>/);
  assert.deepEqual(calculated[0].changes, { main: 1, gear });
  assert.deepEqual(db.read(), before);
});

test('unsupported attribute choices and engine failures leave independent batch positions intact', async t => {
  const { db, compare, id, version, requests, signal, allocations } = await fixture(t);
  const trials = [
    { main: 1, plan: true, target: [...allocations, 14] },
    { main: 1, plan: true, target: [...allocations, 24] },
    { main: 1, active: { name: 'Unavailable', level: 1 } },
    { main: 1, plan: true, target: allocations.slice(0, -1) }
  ];
  const original = structuredClone(trials);
  const rows = await compare.batch(db, { id, version }, signal, trials);
  assert.deepEqual(
    rows.map(row => row?.after.Life),
    [550, undefined, undefined, 550]
  );
  assert.deepEqual(trials, original);
  const { batch } = requests.at(-1);
  assert.equal(batch.length, 3);
  assert.deepEqual(batch[0].add, [14]);
  assert.deepEqual(batch[2].remove, { [allocations.at(-1)]: true });
});

test('unavailable and cancelled checks cannot leave executable proposals or publish late measurements', async () => {
  const ctrl = new AbortController();
  const unavailable = await prepareProof(
    async () => {
      throw new Error('Private source');
    },
    {},
    {},
    ctrl.signal,
    {}
  );
  const report = { candidates: [{}], simulation: {}, ideas: [{ simulation: {} }] };
  const proof = await unavailable.verify(report);
  assert.equal(proof.blocked, true);
  assert.deepEqual(report, { ideas: [{}] });
  assert.doesNotMatch(JSON.stringify(proof), /Private source/);

  const compare = async (db, data, signal, changes) => {
    if (!changes) return metadata;
    if (changes.skill) ctrl.abort();
    return { ...result, warnings: [] };
  };
  const active = await prepareProof(compare, {}, {}, ctrl.signal, {});
  const simulation = { kind: 'level', skill: 'Perforate', gem: 'Perforate', amount: 9 };
  const pending = {
    answer: 'Original',
    candidates: [{ simulation, advice: 'Raise Perforate to level 9', observed: true }]
  };
  await assert.rejects(active.verify(pending, 'review'), { name: 'AbortError' });
  assert.equal(pending.answer, 'Original');
});
