import {randomUUID} from 'node:crypto';
import {mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const maxBytes = 32 * 1024 * 1024;

function readExisting(path) {
  try {
    return readFileSync(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

function encode(state) {
  const bytes = Buffer.from(JSON.stringify(state));
  if (bytes.length > maxBytes) {
    throw new Error('Storage reached 32 MB. Export a backup before removing any source files.');
  }
  return bytes;
}

// Stage beside the destination so publication never crosses volumes.
function replace(path, bytes, beforeRename) {
  const staged = path + '.' + randomUUID() + '.tmp';
  let written = false;
  try {
    writeFileSync(staged, bytes, {flag:'wx', mode:0o600, flush:true});
    written = true;
    beforeRename?.();
    renameSync(staged, path);
  } catch (error) {
    if (written || error.code !== 'EEXIST') rmSync(staged, {force:true});
    throw error;
  }
}

export function openLibrary(directory, initial) {
  mkdirSync(directory, {recursive:true});
  const path = join(directory, 'builds.json');
  let saved = readExisting(path);
  const created = saved === null;
  const state = created ? initial() : JSON.parse(saved);
  if (!Array.isArray(state?.builds) || !Number.isSafeInteger(state.version)) {
    throw new Error('Check the data file. The current copy has been left intact.');
  }
  let version = state.version;

  function assertCurrent(expected) {
    const current = readExisting(path);
    const unchanged = saved === null ? current === null : current?.equals(saved);
    if (expected !== version || !unchanged) {
      throw Object.assign(new Error('Your library changed in another window. Reopen Buildsmith to get the latest version.'), {status:409});
    }
  }

  if (created) {
    const bytes = encode(state);
    replace(path, bytes, () => assertCurrent(version));
    saved = bytes;
  }

  // Each caller gets a detached snapshot, including during long-running research.
  return {
    created,
    read: () => JSON.parse(saved),
    begin(expected) {
      assertCurrent(expected);
      return JSON.parse(saved);
    },
    commit(next) {
      const expected = next.version;
      const bytes = encode({...next, version:expected + 1});
      replace(path, bytes, () => {
        assertCurrent(expected);
        replace(path + '.bak', saved);
        assertCurrent(expected);
      });
      saved = bytes;
      version += 1;
      next.version = version;
    }
  };
}
