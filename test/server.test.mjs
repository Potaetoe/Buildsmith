import { readdir as listPublicFiles } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { deflateSync } from 'node:zlib';
import { start } from '../server.mjs';

// Use separate, randomly assigned loopback ports and disposable libraries.
async function open(t) {
  const directory = await mkdtemp(join(tmpdir(), 'buildsmith-test-'));
  let server, origin, token, state, id, shutdown;
  async function stop() {
    if (!server?.listening) return;
    await new Promise((resolve, reject) => server.close(err => (err ? reject(err) : resolve())));
  }
  t.after(async () => {
    await stop();
    await rm(directory, { recursive: true, force: true });
  });
  async function request(path, body, overrides = {}, status = 200) {
    const headers = { 'x-buildsmith': token, origin, 'content-type': 'application/json', ...overrides };
    const init = body === undefined ? { headers } : { method: 'POST', body: JSON.stringify(body), headers };
    const res = await fetch(origin + path, init);
    const result = await res.json();
    assert.equal(res.status, status, path + ' returned ' + res.status + ' ' + (result.error || ''));
    return result;
  }
  async function restart() {
    await stop();
    ({ server, origin, stop: shutdown } = await start({ directory, port: 0 }));
    assert.equal(server.address().address, '127.0.0.1');
    const res = await fetch(origin);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
    token = (await res.text()).match(/<meta\s+name="buildsmith"\s+content="([a-f0-9]+)"/)?.[1];
    assert.ok(token, 'The app should receive a per-launch session token');
    state = await request('/api/state');
    id = state.builds[0].id;
  }
  await restart();
  return {
    get origin() {
      return origin;
    },
    get state() {
      return state;
    },
    get build() {
      return state.builds.find(b => b.id === id);
    },
    restart,
    request,
    shutdown: () => shutdown(),
    get listening() {
      return server.listening;
    },
    async act(op, data = {}, status = 200) {
      const result = await request('/api/action', { op, id, version: state.version, ...data }, {}, status);
      if (status === 200) {
        assert.equal(result.state.version, state.version + 1);
        ({ state, id } = result);
      } else {
        assert.deepEqual(await request('/api/state'), state, 'A rejected action cannot modify the library');
      }
      return result;
    },
    async backup() {
      return JSON.parse(await readFile(join(directory, 'builds.json.bak'), 'utf8'));
    }
  };
}

test('desktop shutdown cancels active research and stops accepting connections', {
  timeout: 5000
}, async t => {
  const app = await open(t);
  t.mock.method(childProcess, 'spawn', () => assert.fail('Cancelled research cannot launch Codex'));
  const localFetch = globalThis.fetch;
  let started;
  const pending = new Promise(resolve => {
    started = resolve;
  });
  t.mock.method(globalThis, 'fetch', (url, options) => {
    if (new URL(url).hostname === '127.0.0.1') return localFetch(url, options);
    return new Promise((resolve, reject) => {
      const signal = options.signal;
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      started(signal);
    });
  });
  const request = app.act('news', { mode: 'impact', confirmCloud: true });
  const signal = await Promise.race([pending, request]);
  assert.equal(signal.aborted, false);
  app.shutdown();
  app.shutdown();
  assert.equal(signal.aborted, true);
  assert.equal(app.listening, false);
  await assert.rejects(request, /fetch failed/);
});

test('only JSON commands can reach a mutation handler', async t => {
  const app = await open(t);
  for (const body of [null, [], true, 42, 'archive']) {
    const response = await app.request('/api/action', body, {}, 400);
    assert.match(response.error, /command/);
  }
  assert.deepEqual(await app.request('/api/state'), app.state);
});

test('all browser modules are served as JavaScript and server code stays private', async t => {
  const app = await open(t);
  const files = await listPublicFiles(new URL('../public/', import.meta.url));
  for (const file of files.filter(name => name.endsWith('.js'))) {
    const res = await fetch(app.origin + '/' + file);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^text\/javascript/);
    await res.text();
  }
  const blocked = await fetch(app.origin + '/lib/agent.mjs');
  assert.equal(blocked.status, 403);
  await blocked.text();
});

test('a normal browser cannot request an installer', async t => {
  const app = await open(t);
  const request = { op: 'install', confirm: true };
  assert.equal((await app.request('/api/updates', request)).status, 'disabled');
  await app.request('/api/updates', request, { origin: 'https://example.com' }, 403);
  await app.request('/api/updates', request, { 'x-buildsmith': 'bad' }, 403);
});

test('preview, compare, apply selected fields, reopen and undo without losing the source', async t => {
  const app = await open(t);
  const original = app.build;
  const source = { title: 'A friend’s setup', text: 'Gear: Iron boots\nSkills: Cleave\nLevel: 45' };
  const preview = await app.request('/api/preview', { game: original.game, ...source });
  assert.deepEqual(preview.fields, { level: '45', gear: 'Iron boots', skills: 'Cleave' });
  assert.deepEqual(await app.request('/api/state'), app.state);
  await app.act('source', { source: { ...source, fields: { level: '9999' } } });
  assert.deepEqual(app.build.sources[0].fields, preview.fields);
  const sourceIds = [app.build.sources[0].id];
  await app.act('sourceAction', { kind: 'compare', sourceIds });
  assert.equal(app.build.messages.at(-1).status, 'answer');
  await app.act('sourceAction', { kind: 'copy', sourceIds });
  const proposal = app.build.messages.at(-1);
  assert.equal(proposal.provider, 'commands');
  assert.equal(proposal.status, 'pending');
  assert.deepEqual(proposal.changes, preview.fields);
  assert.equal(app.build.skills, original.skills);
  assert.equal(app.build.history.length, 0);
  const messageId = proposal.id;
  await app.act('apply', { messageId, fields: ['goal'] }, 400);
  const before = app.state;
  await app.act('apply', { messageId, fields: ['skills'] });
  assert.deepEqual(await app.backup(), before);
  assert.equal(app.build.skills, 'Cleave');
  assert.equal(app.build.level, original.level);
  assert.equal(app.build.gear, original.gear);
  assert.deepEqual(app.build.history[0].sourceNames, [source.title]);
  assert.equal(app.build.messages.at(-1).status, 'applied');
  const saved = app.state;
  await app.restart();
  assert.deepEqual(app.state, saved);
  await app.act('restore', { revision: app.build.history[0].id });
  assert.equal(app.build.skills, original.skills);
  assert.equal(app.build.history[0].snapshot.skills, 'Cleave');
  assert.equal(app.build.sources[0].text, source.text);
  await app.act('apply', { messageId, fields: ['skills'] }, 400);
});

test('stale windows, outdated proposals, removed sources and archived builds reject changes', async t => {
  const app = await open(t);
  await app.act('source', { source: { title: 'Other build', text: 'Level: 25' } });
  const version = app.state.version;
  await app.act('sourceAction', { kind: 'copy', sourceIds: [app.build.sources[0].id] });
  const messageId = app.build.messages.at(-1).id;
  await app.act('edit', { version, build: { level: '23' } }, 409);
  await app.act('edit', { build: { level: '24' } });
  assert.equal(app.build.messages.at(-1).status, 'outdated');
  await app.act('apply', { messageId, fields: ['level'] }, 400);
  await app.act('source', { source: { title: 'Test tip', text: 'Try another weapon.' } });
  const sourceId = app.build.sources[0].id;
  await app.act('sourceAction', { kind: 'tip', sourceIds: [sourceId] });
  assert.equal(app.build.messages.at(-1).status, 'pending');
  await app.act('removeSource', { sourceId });
  assert.equal(app.build.messages.at(-1).status, 'outdated');
  await app.act('archive');
  await app.act('edit', { build: { level: '25' } }, 400);
  await app.act('archive');
  assert.equal(app.build.level, '24');
});

test('new, duplicate, import and PoB source forks retain game and build boundaries', async t => {
  const app = await open(t);
  const initial = app.build;
  const xml = '<PathOfBuilding2><Build level="28" className="Duelist"/></PathOfBuilding2>';
  const source = { title: 'PoB export', text: deflateSync(xml).toString('base64url') };
  await app.act('source', { source, asNew: true });
  const fork = app.build;
  assert.equal(fork.level, '28');
  assert.equal(fork.game, initial.game);
  assert.deepEqual(
    app.state.builds.find(b => b.id === initial.id),
    initial
  );
  await app.act('new', {
    build: { name: 'Classic fixture', game: 'World of Warcraft Classic', className: 'Mage' }
  });
  await app.act('source', { source }, 400);
  await app.act('edit', { build: { game: initial.game } }, 400);
  await app.act('sourceAction', { kind: 'copy', sourceIds: [fork.sources[0].id] }, 400);
  const note = { title: 'Notes', text: 'Level: 50\nSkills: Frostbolt' };
  await app.act('source', { source: note });
  const classic = app.build;
  await app.act('duplicate');
  assert.notEqual(app.build.id, classic.id);
  assert.notEqual(app.build.sources[0].id, classic.sources[0].id);
  await app.act('edit', { build: { skills: 'Blizzard' } });
  assert.deepEqual(
    app.state.builds.find(b => b.id === classic.id),
    classic
  );
  const file = { format: 'buildsmith-1', build: classic, sources: [note] };
  await app.act('import', { file: { ...file, sources: [source] } }, 400);
  await app.act('import', { file });
  assert.notEqual(app.build.id, classic.id);
  assert.equal(app.build.game, classic.game);
  assert.equal(app.build.sources[0].fields.skills, 'Frostbolt');
  assert.deepEqual(app.build.messages, []);
  assert.deepEqual(app.build.history, []);
});

test('require same-origin requests, a session token and explicit cloud consent', async t => {
  const spawn = t.mock.method(childProcess, 'spawn', () => assert.fail('Unexpected model invocation'));
  const app = await open(t);
  const payload = { version: app.state.version, id: app.build.id, op: 'archive' };
  await app.request('/api/state', undefined, { 'x-buildsmith': '' }, 403);
  await app.request('/api/action', payload, { 'x-buildsmith': 'wrong' }, 403);
  await app.request('/api/action', payload, { origin: 'https://other.invalid' }, 403);
  await app.request('/api/action', payload, { 'content-type': 'text/plain' }, 403);
  await app.request('/data/builds.json', undefined, {}, 404);
  for (const provider of ['commands', 'codex', 'ollama']) {
    await app.act('ask', { provider, confirmCloud: true, request: 'Make a plan' }, 400);
  }
  for (const op of ['research', 'news']) {
    assert.match((await app.act(op, {}, 400)).error, /confirm/i);
    for (const field of ['request', 'prompt', 'history', 'sourceIds', 'provider', 'model', 'review']) {
      assert.match((await app.act(op, { confirmCloud: true, [field]: 'custom' }, 400)).error, /guided/i);
    }
  }
  await app.act('source', { source: { title: 'Invalid', link: 'javascript:void(0)', text: 'Note' } }, 400);
  await app.act('source', { source: { title: 'Sample', text: 'Try an axe.' } });
  const sourceIds = [app.build.sources[0].id];
  await app.act('sourceAction', { kind: 'tip', sourceIds: [] }, 400);
  await app.act('sourceAction', { kind: 'tip', sourceIds, request: 'custom' }, 400);
  await app.act('sourceAction', { kind: 'Set level to 25', sourceIds }, 400);
  assert.equal(spawn.mock.callCount(), 0);
});
