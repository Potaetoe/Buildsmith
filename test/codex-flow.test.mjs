import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import fs from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '../server.mjs';

// Offline test double. A separate Node process reads the actual stdin and
// schema through OS pipes and disk, then simulates Codex's JSONL protocol.
// No signed-in CLI, player data or external web requests are used.
const simulatedCLI = String.raw`
  const fs=require('node:fs');
  let input='';
  process.stdin.setEncoding('utf8').on('data',x=>input+=x).on('end',()=>{
    const schema=JSON.parse(fs.readFileSync('reply.json','utf8'));
    fs.writeFileSync(process.argv[1],JSON.stringify({pid:process.pid,input,schema}));
    const emit=e=>process.stdout.write(JSON.stringify(e)+'\n');
    const source={title:'Synthetic skill comparison',author:'Test player',patch:'1.0',stage:'now',
      link:'https://poe2db.tw/us/Perforate',tip:'Check the next gem tier.',tradeoff:'Confirm Dexterity.'};
    const result={game:'Path of Exile 2',patch:'1.0.0c',
      answer:process.argv[2]==='ok'?'Test double · Compare Perforate tiers.':'This failed answer must disappear.',
      checks:['Check Dexterity.'],sources:[source],
      changes:{skills:'Unrequested replacement',rotation:'',gear:'',passives:'',goal:'',notes:''}};
    emit({type:'thread.started',thread_id:'synthetic-thread'});
    emit({type:'turn.started'});
    emit({type:'item.completed',item:{id:'s1',type:'web_search',
      action:{type:'search',query:'synthetic skill test'},results:[{url:source.link}]}});
    emit({type:'item.completed',item:{id:'a1',type:'agent_message',text:JSON.stringify(result)}});
    if(process.argv[2]==='ok') emit({type:'turn.completed'});
    else emit({type:'turn.failed',error:{message:'PrivateFailureMarker'}});
  });
`;

test('offline Codex CLI double · PoB2 sync → desktop API → real pipes → durable character review', async t => {
  const home = await mkdtemp(join(tmpdir(), 'buildsmith-private-flow-'));
  const directory = join(home, 'library'),
    install = join(home, 'pob'),
    saves = join(home, 'saves');
  let app, headers;
  async function stop() {
    if (app?.server.listening) await new Promise(resolve => app.server.close(resolve));
  }
  t.after(async () => {
    await stop();
    await rm(home, { recursive: true, force: true });
  });
  await mkdir(install);
  await mkdir(saves);
  const character = {
    id: 'abababab'.repeat(8),
    name: 'PrivateFixtureName',
    realm: 'poe2',
    league: 'PrivateLeagueMarker',
    class: 'Master at Arms',
    level: 35,
    metadata: { version: '1.0.0c' },
    account: { name: 'PrivateAccountMarker' },
    equipment: [{ inventoryId: 'Weapon', typeLine: 'Greatsword', explicitMods: ['+17 to Strength'] }],
    skills: [{ typeLine: 'Perforate', socketedItems: [{ typeLine: 'Gouge', support: true }] }],
    passives: { hashes: [1234, 2345] }
  };
  await writeFile(join(install, 'poe_api_response.json'), JSON.stringify({ character }));

  const spawn = childProcess.spawn,
    stat = fs.statSync,
    calls = [];
  const codex = path => /(?:^|[\\/])codex(?:\.exe)?$/i.test(String(path));
  t.mock.method(fs, 'statSync', (path, opts) => (codex(path) ? { isFile: () => true } : stat(path, opts)));
  t.mock.method(childProcess, 'spawn', (exe, args, opts) => {
    assert.ok(codex(exe) && args.includes('exec'), 'Only a simulated Codex exec is expected');
    const receipt = join(home, 'receipt-' + calls.length + '.json');
    const mode = calls.length === 0 ? 'ok' : 'fail';
    calls.push({ args, opts, receipt });
    return spawn(process.execPath, ['-e', simulatedCLI, receipt, mode], opts);
  });
  async function open() {
    app = await start({
      directory,
      port: 0,
      gameFolder: join(home, 'game'),
      pobFolders: { poe2: [saves] },
      pobInstall: install
    });
    const html = await (await fetch(app.origin)).text();
    const token = html.match(/name="buildsmith" content="([^"]+)"/)[1];
    headers = { 'x-buildsmith': token, origin: app.origin, 'content-type': 'application/json' };
  }
  async function call(path, body, ok = true) {
    const res = await fetch(
      app.origin + '/api/' + path,
      body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers }
    );
    const data = await res.json();
    assert.equal(res.ok, ok, data.error || path);
    return data;
  }
  await open();
  const state = await call('state');
  const sync = await call('characters', { op: 'sync', version: state.version });
  assert.equal(sync.updated, 1);
  const id = sync.id;
  const edited = await call('action', {
    op: 'edit',
    id,
    version: sync.state.version,
    build: { skills: 'PrivatePlanMarker', notes: 'PrivateNotesMarker', goal: 'Test Eviscerate' }
  });
  const review = {
    op: 'research',
    id,
    version: edited.state.version,
    confirmCloud: true,
    characterReview: true
  };
  await call('action', { ...review, confirmCloud: false }, false);
  assert.equal(calls.length, 0);
  const saved = (await call('action', review)).state;
  const result = saved.builds.find(b => b.id === id);
  assert.equal(result.level, '35');
  assert.equal(result.research.answer, 'Test double · Compare Perforate tiers.');
  assert.equal(result.research.searches, 1);
  assert.equal(result.research.sourceIds.length, 1);
  assert.equal(result.sources.find(s => s.id === result.research.sourceIds[0]).research.evidence, 'observed');
  assert.deepEqual(result.research.changes, {});
  assert.equal(result.skills, 'PrivatePlanMarker');
  assert.equal(calls.length, 1);
  const { args, opts, receipt } = calls[0];
  assert.equal(opts.shell, false);
  for (const arg of ['--search', '--json', '--output-schema', 'read-only'])
    assert.ok(args.includes(arg), arg);
  const { pid, input, schema } = JSON.parse(await readFile(receipt, 'utf8'));
  assert.notEqual(pid, process.pid);
  assert.ok(schema.required.includes('sources'));
  assert.equal(fs.existsSync(opts.cwd), false);
  const payload = JSON.parse(input.split('\n\n').at(-1));
  assert.equal(payload.build.level, '35');
  assert.match(payload.build.gear, /\+17 to Strength/);
  assert.match(payload.build.skills, /Perforate.*Gouge/);
  assert.equal(payload.build.goal, 'Test Eviscerate');
  for (const marker of [
    character.id,
    character.name,
    character.account.name,
    character.league,
    'PrivatePlanMarker',
    'PrivateNotesMarker',
    'poe_api_response.json',
    'buildsmith-private-flow-',
    result.character.key
  ]) {
    assert.equal(
      input.includes(marker) || args.join(' ').includes(marker),
      false,
      'Private data leaked to the CLI'
    );
  }

  // Even a well-formed candidate reply must be discarded if its turn failed.
  const failed = await call('action', { ...review, version: saved.version }, false);
  assert.doesNotMatch(failed.error, /PrivateFailureMarker/);
  assert.equal(calls.length, 2);
  assert.equal(fs.existsSync(calls[1].opts.cwd), false);
  assert.deepEqual(await call('state'), saved);
  await stop();
  await open();
  assert.deepEqual(await call('state'), saved);
});
