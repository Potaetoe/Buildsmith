import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readdir, realpath, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';

const repo = 'Potaetoe/Buildsmith';
const api = 'https://api.github.com/repos/' + repo + '/releases/latest';
const releases = 'https://github.com/' + repo + '/releases';
const filename = 'Buildsmith-Setup-x64.msi';
const cdn = new Set(['release-assets.githubusercontent.com', 'objects.githubusercontent.com']);
const maxInstaller = 256 * 1024 * 1024;
const maxMetadata = 1024 * 1024;
const request = { redirect: 'manual', credentials: 'omit', cache: 'no-store' };
const userAgent = 'Buildsmith';

// The updater and Windows Installer must agree on ordering and component limits.
function versionNumber(value) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,4})$/.test(value))
    return;
  const [major, minor, patch] = value.split('.').map(Number);
  if (major <= 255 && minor <= 255 && patch <= 65535) return (major * 256 + minor) * 65536 + patch;
}

async function latest(fetchImpl, signal) {
  const response = await fetchImpl(api, {
    ...request,
    signal,
    headers: {
      'User-Agent': userAgent,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2026-03-10'
    }
  });
  if (response.status !== 200 || Number(response.headers.get('content-length')) > maxMetadata) {
    await response.body?.cancel();
    throw new Error('Release information unavailable.');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxMetadata) throw new Error('Release information is too large.');
    chunks.push(chunk);
  }
  const release = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const tag = release.tag_name;
  if (
    release.draft !== false ||
    release.prerelease !== false ||
    typeof tag !== 'string' ||
    !tag.startsWith('v') ||
    versionNumber(tag.slice(1)) === undefined
  )
    throw new Error('Invalid release.');
  // GitHub's API example omits the "tag" segment. Return the canonical link.
  const url = releases + '/tag/' + tag;
  if (release.html_url !== url && release.html_url !== releases + '/' + tag)
    throw new Error('Unexpected release URL.');
  const matches = release.assets.filter(asset => asset.name === filename);
  const asset = matches[0];
  const link = releases + '/download/' + tag + '/' + filename;
  if (
    matches.length !== 1 ||
    asset.state !== 'uploaded' ||
    asset.browser_download_url !== link ||
    !Number.isSafeInteger(asset.size) ||
    asset.size <= 0 ||
    asset.size > maxInstaller ||
    typeof asset.digest !== 'string' ||
    !/^sha256:[a-f0-9]{64}$/.test(asset.digest)
  )
    throw new Error('Unverified release asset.');
  return { version: tag.slice(1), url, link, size: asset.size, digest: asset.digest.slice(7) };
}

async function installerBody(fetchImpl, asset, signal) {
  let target = asset.link;
  for (let hop = 0; hop <= 2; hop++) {
    const response = await fetchImpl(target, {
      ...request,
      signal,
      headers: {
        'User-Agent': userAgent,
        Accept: 'application/octet-stream',
        'Accept-Encoding': 'identity'
      }
    });
    if (response.status === 200) {
      const length = response.headers.get('content-length');
      if (length === null || Number(length) === asset.size) return response.body;
    }
    await response.body?.cancel();
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const next = new URL(response.headers.get('location'));
    if (next.protocol !== 'https:' || !cdn.has(next.hostname) || next.port || next.username || next.password)
      break;
    target = next.href;
  }
  throw new Error('Invalid installer response.');
}

async function directDirectory(path) {
  return (await lstat(path)).isDirectory() && relative(path, await realpath(path)) === '';
}

// Windows Installer can still be using the last download when Buildsmith
// exits. Reclaim only our old, isolated payloads on a later download.
async function cleanStale(directory) {
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^Buildsmith-[a-zA-Z0-9]{6}$/.test(entry.name)) continue;
    const folder = join(directory, entry.name);
    try {
      if (!(await directDirectory(folder))) continue;
      const contents = await readdir(folder);
      if (contents.length !== 1 || ![filename, filename + '.part'].includes(contents[0])) continue;
      const path = join(folder, contents[0]);
      const info = await lstat(path);
      if (!info.isFile() || info.mtimeMs >= cutoff || relative(path, await realpath(path)) !== '') continue;
      await unlink(path);
      await rmdir(folder);
    } catch {
      /* Leave unverifiable or in-use downloads alone. */
    }
  }
}

async function stage(directory, asset, fetchImpl, signal) {
  if (!isAbsolute(directory) || (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(directory)))
    throw new Error('Invalid update folder.');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if (!(await directDirectory(directory))) throw new Error('Invalid update folder.');
  await cleanStale(directory).catch(() => {});
  const folder = await mkdtemp(join(directory, 'Buildsmith-'));
  const path = join(folder, filename);
  const partial = path + '.part';
  try {
    const body = await installerBody(fetchImpl, asset, signal);
    if (!body) throw new Error('Empty response.');
    const hash = createHash('sha256');
    let bytes = 0;
    async function* verify() {
      for await (const chunk of body) {
        bytes += chunk.length;
        if (bytes > asset.size) throw new Error('Unexpected installer size.');
        hash.update(chunk);
        yield chunk;
      }
    }
    await writeFile(partial, verify(), { flag: 'wx', mode: 0o600, signal });
    if (bytes !== asset.size || hash.digest('hex') !== asset.digest)
      throw new Error('Unexpected installer digest.');
    await rename(partial, path);
    return path;
  } catch (error) {
    await unlink(partial).catch(() => {});
    await rmdir(folder).catch(() => {});
    throw error;
  }
}

/** Select an installer from a verified release. Never accept a filename or command from the browser. */
export function createUpdater({
  version,
  directory,
  fetchImpl = fetch,
  checkTimeout = 6000,
  downloadTimeout = 300000
}) {
  const installed = versionNumber(version);
  if (installed === undefined) throw new Error('Invalid installed version.');
  let cached,
    expires = 0,
    available,
    checking,
    downloading,
    verified;
  async function refresh() {
    available = undefined;
    try {
      const release = await latest(fetchImpl, AbortSignal.timeout(checkTimeout));
      if (versionNumber(release.version) > installed) available = release;
      cached = Object.freeze({
        status: available ? 'available' : 'current',
        current: version,
        version: release.version,
        url: release.url,
        message: available
          ? 'Buildsmith ' + release.version + ' is ready to install.'
          : 'Buildsmith is up to date.'
      });
      expires = Date.now() + 60 * 60 * 1000;
    } catch {
      cached = Object.freeze({
        status: 'unavailable',
        current: version,
        version: null,
        url: releases + '/latest',
        message: 'Could not verify a Buildsmith release on GitHub. Try again later.'
      });
      expires = Date.now() + 60 * 1000;
    }
    return cached;
  }
  async function check({ force = false } = {}) {
    if (checking) return checking;
    if (downloading || (!force && Date.now() < expires)) return cached;
    checking = refresh().finally(() => {
      checking = undefined;
    });
    return checking;
  }
  async function download() {
    if (downloading) return downloading;
    if (!available || Date.now() >= expires)
      throw new Error('Check for updates before downloading an installer.');
    const asset = available;
    downloading = stage(directory, asset, fetchImpl, AbortSignal.timeout(downloadTimeout))
      .then(path => {
        verified = { path, digest: asset.digest };
        return path;
      })
      .catch(() => {
        throw new Error(
          'Could not download and verify the Buildsmith installer. Check your connection and free space, then try again.'
        );
      })
      .finally(() => {
        downloading = undefined;
      });
    return downloading;
  }
  return {
    check,
    download,
    digestFor: path => (verified && verified.path === path ? verified.digest : undefined)
  };
}
