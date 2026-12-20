import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { createUpdater } from '../lib/updates.mjs';
import { desktopUpdates } from '../lib/desktop-updates.mjs';

const origin = 'https://github.com/Potaetoe/Buildsmith/releases';
const api = 'https://api.github.com/repos/Potaetoe/Buildsmith/releases/latest';
const file = 'Buildsmith-Setup-x64.msi';
const content = Buffer.from('simulated release bytes');
const digest = createHash('sha256').update(content).digest('hex');

function release(tag = 'v0.10.0') {
  return {
    tag_name: tag,
    html_url: origin + '/tag/' + tag,
    draft: false,
    prerelease: false,
    assets: [
      {
        state: 'uploaded',
        name: file,
        browser_download_url: origin + '/download/' + tag + '/' + file,
        size: content.length,
        digest: 'sha256:' + digest
      }
    ]
  };
}
async function cache(t) {
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'buildsmith-updates-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('desktop hands off only a checked, downloaded and explicitly confirmed upgrade', async t => {
  const directory = await cache(t);
  const events = [];
  const requests = [];
  const handle = desktopUpdates({
    directory,
    version: '0.6.0',
    send: event => events.push(event),
    fetchImpl: async url => {
      requests.push(url);
      return url === api ? Response.json(release()) : new Response(content);
    }
  });
  const upgrade = { version: '0.10.0' };
  const install = { op: 'install', confirm: true, ...upgrade };
  assert.equal((await handle({ op: 'check' })).ready, false);
  assert.deepEqual(requests, [api]);
  await assert.rejects(handle(install), /Download/);
  await assert.rejects(handle({ op: 'download', version: '0.7.0' }), /Check/);
  const verified = await handle({ op: 'download', ...upgrade });
  assert.equal(verified.ready, true);
  assert.equal(verified.path, undefined);
  await assert.rejects(handle({ ...install, confirm: false }), /Download/);
  await assert.rejects(handle({ ...install, version: '0.6.0' }), /Download/);
  assert.deepEqual(events, []);
  assert.deepEqual(await handle({ ...install, path: 'other.msi' }), { accepted: true });
  assert.match(events[0], /^BUILDSMITH_UPDATE Buildsmith-[A-Za-z0-9]{6} [a-f0-9]{64}$/);
  const [, folder, sha] = events[0].split(' ');
  assert.equal(sha, digest);
  assert.deepEqual(await readFile(join(directory, folder, file)), content);
  await assert.rejects(handle(install), /Download/);
  assert.equal(events.length, 1);
});

test('a changed download cannot be passed to Windows Installer', async t => {
  const directory = await cache(t);
  const events = [];
  const handle = desktopUpdates({
    version: '0.6.0',
    directory,
    send: event => events.push(event),
    fetchImpl: async url =>
      url === api ? Response.json(release()) : new Response(Buffer.alloc(content.length))
  });
  await assert.rejects(handle({ op: 'download', version: '0.10.0' }), /verify/);
  await assert.rejects(handle({ op: 'install', version: '0.10.0', confirm: true }), /Download/);
  assert.deepEqual(events, []);
  assert.deepEqual(await readdir(directory), []);
});

test('public checks are credential-free, scoped and cached, with an explicit refresh', async t => {
  const directory = await cache(t);
  let tag = 'v0.10.0';
  const calls = [];
  const updater = createUpdater({
    version: '0.9.99',
    directory,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return Response.json(release(tag));
    }
  });
  await assert.rejects(updater.download(), /Check for updates/);
  const [first, second] = await Promise.all([updater.check(), updater.check({ force: true })]);
  assert.equal(first, second);
  assert.equal(first.status, 'available');
  assert.equal(first.current, '0.9.99');
  assert.equal(first.version, '0.10.0');
  assert.equal(first.url, origin + '/tag/v0.10.0');
  assert.equal(Object.isFrozen(first), true);
  assert.equal(await updater.check(), first);
  assert.equal(calls.length, 1);
  const { url, options } = calls[0];
  assert.equal(url, api);
  assert.equal(options.redirect, 'manual');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.body, undefined);
  assert.deepEqual(Object.keys(options.headers).sort(), ['Accept', 'User-Agent', 'X-GitHub-Api-Version']);
  for (tag of ['v0.9.99', 'v0.9.1', 'v0.8.500']) {
    assert.equal((await updater.check({ force: true })).status, 'current');
    await assert.rejects(updater.download(), /Check for updates/);
  }
  assert.deepEqual(await readdir(directory), []);
});

test('reject preview, non-MSI versions, mismatched repository, ambiguous or unverified assets', async t => {
  const directory = await cache(t);
  for (const change of [
    r => (r.prerelease = true),
    r => (r.draft = true),
    r => delete r.draft,
    ...['v0.10.0-rc.1', 'v2.0.0+beta', 'v1.0', '1.0.0', 'v01.1.1', 'v256.0.0', 'v1.256.0', 'v1.0.65536'].map(
      tag => r => Object.assign(r, release(tag))
    ),
    r => (r.html_url = r.html_url.replace('Potaetoe', 'other')),
    r => r.assets.push(r.assets[0]),
    r => (r.assets = []),
    (r, a) => (a.state = 'new'),
    (r, a) => (a.name = 'other.msi'),
    (r, a) => (a.size = 0),
    (r, a) => (a.size = 300 * 1024 * 1024),
    (r, a) => (a.digest = null),
    (r, a) => (a.digest = 'sha1:' + digest),
    (r, a) => (a.browser_download_url += '?token=1'),
    (r, a) => (a.browser_download_url = a.browser_download_url.replace('https:', 'http:')),
    (r, a) => (a.browser_download_url = a.browser_download_url.replace('Potaetoe', 'other'))
  ]) {
    const data = release();
    change(data, data.assets[0]);
    const updater = createUpdater({
      version: '0.6.0',
      directory,
      fetchImpl: async () => Response.json(data)
    });
    assert.equal((await updater.check()).status, 'unavailable', String(change));
    await assert.rejects(updater.download(), /Check for updates/);
  }
});

test('failed checks clear stale offers without exposing raw network errors or following metadata redirects', async () => {
  let calls = 0;
  const responses = [
    () => {
      throw new Error('secret-url');
    },
    () => Response.redirect('https://example.org/'),
    () => new Response('rate limit', { status: 403 }),
    () => new Response('not found', { status: 404 }),
    () => new Response('invalid'),
    () => new Response(' '.repeat(1024 * 1024) + JSON.stringify(release()))
  ];
  const updater = createUpdater({
    version: '0.6.0',
    fetchImpl: async () => (++calls === 1 ? Response.json(release()) : responses.shift()())
  });
  assert.equal((await updater.check()).status, 'available');
  while (responses.length) {
    const result = await updater.check({ force: true });
    assert.equal(result.status, 'unavailable');
    assert.equal(result.url, origin + '/latest');
    assert.doesNotMatch(result.message, /secret-url/);
    await assert.rejects(updater.download(), /Check for updates/);
    assert.equal(await updater.check(), result);
  }
});

test('download verifies size and digest and stages a private new file through the release CDN', async t => {
  const directory = await cache(t);
  const cdn = 'https://release-assets.githubusercontent.com/example?signature=transient';
  const link = release().assets[0].browser_download_url;
  const requests = [];
  const updater = createUpdater({
    version: '0.6.0',
    directory,
    fetchImpl: async (url, options) => {
      requests.push([url, options.redirect, options.credentials]);
      if (url === api) return Response.json({ ...release(), html_url: origin + '/v0.10.0' });
      if (url === link) return Response.redirect(cdn);
      return new Response(content);
    }
  });
  await updater.check();
  const [path, duplicate] = await Promise.all([updater.download(), updater.download()]);
  assert.equal(path, duplicate);
  assert.deepEqual(
    requests,
    [api, link, cdn].map(url => [url, 'manual', 'omit'])
  );
  assert.equal(basename(path), file);
  assert.equal(dirname(dirname(path)), directory);
  assert.match(basename(dirname(path)), /^Buildsmith-[a-zA-Z0-9]{6}$/);
  assert.deepEqual(await readFile(path), content);
  assert.equal(updater.digestFor(path), digest);
  assert.equal(updater.digestFor(join(directory, file)), undefined);
});

test('refuse unsafe redirects, unbounded hops, wrong size, network failure and tampering, with cleanup', async t => {
  const directory = await cache(t);
  for (const [reply, expected = 1] of [
    ...[
      'http://release-assets.githubusercontent.com/file',
      'https://evil.example/file',
      'https://release-assets.githubusercontent.com.example/file',
      'https://foo@objects.githubusercontent.com/file',
      'https://objects.githubusercontent.com:444/file',
      'https://github.com/other/file'
    ].map(target => [() => Response.redirect(target)]),
    [() => Response.redirect('https://objects.githubusercontent.com/file'), 3],
    [() => new Response(content, { status: 206 })],
    [() => new Response(content, { headers: { 'Content-Length': '10' } })],
    [() => new Response(content.subarray(2))],
    [() => new Response(Buffer.concat([content, content]))],
    [() => new Response(Buffer.alloc(content.length))],
    [
      () => {
        throw new Error('private CDN link');
      }
    ]
  ]) {
    let calls = 0;
    const updater = createUpdater({
      version: '0.6.0',
      directory,
      fetchImpl: async url => {
        if (url === api) return Response.json(release());
        calls++;
        return reply();
      }
    });
    await updater.check();
    await assert.rejects(updater.download(), /Could not download and verify/);
    assert.equal(calls, expected);
    assert.deepEqual(await readdir(directory), []);
  }
});

test('later downloads clean up only week-old isolated Buildsmith payloads and partial files', async t => {
  const directory = await cache(t);
  const old = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
  const cases = [
    ['Buildsmith-AbCd12', file],
    ['Buildsmith-D1E2F3', file + '.part'],
    ['Buildsmith-fresh1', file],
    ['Buildsmith-mixed2', file],
    ['Buildsmith-other3', 'something.msi'],
    ['other-folder', file]
  ];
  for (const [name, leaf] of cases) {
    const folder = join(directory, name);
    const path = join(folder, leaf);
    await mkdir(folder);
    await writeFile(path, content);
    if (name !== 'Buildsmith-fresh1') await utimes(path, old, old);
    if (name === 'Buildsmith-mixed2') await writeFile(join(folder, 'readme.txt'), 'Keep this');
  }
  const updater = createUpdater({
    version: '0.6.0',
    directory,
    fetchImpl: async url => (url === api ? Response.json(release()) : new Response(content))
  });
  await updater.check();
  assert.equal((await readdir(directory)).length, cases.length);
  const saved = await updater.download();
  const expected = [...cases.slice(2).map(([name]) => name), basename(dirname(saved))];
  assert.deepEqual((await readdir(directory)).sort(), expected.sort());
  for (const [name, leaf] of cases.slice(2))
    assert.deepEqual(await readFile(join(directory, name, leaf)), content);
});

test('bounded checks and installer requests time out cleanly', async t => {
  const directory = await cache(t);
  const stalled = async (url, { signal }) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 1000);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(signal.reason);
        },
        { once: true }
      );
    });
  const offline = createUpdater({ version: '0.6.0', directory, fetchImpl: stalled, checkTimeout: 10 });
  assert.equal((await offline.check()).status, 'unavailable');
  const updater = createUpdater({
    version: '0.6.0',
    directory,
    downloadTimeout: 50,
    fetchImpl: (url, options) => (url === api ? Response.json(release()) : stalled(url, options))
  });
  await updater.check();
  await assert.rejects(updater.download(), /Could not download and verify/);
  assert.deepEqual(await readdir(directory), []);
});
