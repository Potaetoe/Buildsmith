import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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
    writeFileSync(staged, bytes, { flag: 'wx', mode: 0o600, flush: true });
    written = true;
    beforeRename?.();
    renameSync(staged, path);
  } catch (error) {
    if (written || error.code !== 'EEXIST') rmSync(staged, { force: true });
    throw error;
  }
}

function validBuild(build) {
  return (
    build &&
    typeof build.id === 'string' &&
    build.id &&
    typeof build.name === 'string' &&
    build.game === 'Path of Exile 2' &&
    Array.isArray(build.sources) &&
    Array.isArray(build.history) &&
    Array.isArray(build.messages) &&
    (!build.treePlan || Array.isArray(build.treePlan.ids)) &&
    (!build.character || (build.character.fields && typeof build.character.fields === 'object'))
  );
}

function decode(bytes) {
  let state;
  try {
    state = JSON.parse(bytes);
  } catch {}
  const builds = state?.builds;
  if (
    !Number.isSafeInteger(state?.version) ||
    state.version < 1 ||
    state.version >= Number.MAX_SAFE_INTEGER ||
    !Array.isArray(builds) ||
    !builds.length ||
    !builds.every(validBuild) ||
    new Set(builds.map(b => b.id)).size !== builds.length
  ) {
    throw new Error('This library could not be read. The original files have been left intact.');
  }
  return state;
}

function readBackup(path) {
  const file = lstatSync(path, { throwIfNoEntry: false });
  if (!file?.isFile() || file.size > maxBytes)
    throw new Error('No usable previous library is available yet.');
  const bytes = readFileSync(path);
  return { state: decode(bytes), bytes, savedAt: file.mtime.toISOString() };
}

/** Open a versioned local store with detached reads and one recoverable previous save. */
export function openLibrary(directory, initial) {
  mkdirSync(directory, { recursive: true });
  const path = join(directory, 'builds.json');
  let saved = readExisting(path);
  const backupPath = path + '.bak';
  const created = saved === null && !lstatSync(backupPath, { throwIfNoEntry: false });
  let state, rescue;
  if (created) state = initial();
  else
    try {
      state = decode(saved);
    } catch (error) {
      // A damaged primary must never replace the only good backup at startup.
      try {
        rescue = readBackup(backupPath);
        state = rescue.state;
      } catch {
        throw error;
      }
    }
  let version = state.version;

  function assertCurrent(expected) {
    const current = readExisting(path);
    const unchanged = saved === null ? current === null : current?.equals(saved);
    if (expected !== version || !unchanged) {
      throw Object.assign(
        new Error('Your library changed in another window. Reopen Buildsmith to get the latest version.'),
        { status: 409 }
      );
    }
  }

  if (created) {
    const bytes = encode(state);
    replace(path, bytes, () => assertCurrent(version));
    saved = bytes;
  }

  const tokenFor = bytes => createHash('sha256').update(String(version)).update(bytes).digest('hex');
  function backupChanged() {
    throw Object.assign(new Error('The backup changed. Preview it again before restoring.'), { status: 409 });
  }
  function verifyBackup(token) {
    const backup = readBackup(backupPath);
    if (token !== tokenFor(backup.bytes) || (rescue && !backup.bytes.equals(rescue.bytes))) backupChanged();
    return backup;
  }
  function commit(next, restoreBytes) {
    const expected = next.version;
    const bytes = encode({ ...next, version: expected + 1 });
    const checkBackup = () => {
      if (restoreBytes && !readExisting(backupPath)?.equals(restoreBytes)) backupChanged();
    };
    replace(path, bytes, () => {
      assertCurrent(expected);
      if (rescue) {
        if (saved)
          writeFileSync(path + '.damaged-' + randomUUID(), saved, { flag: 'wx', mode: 0o600, flush: true });
        checkBackup();
      } else {
        replace(backupPath, saved, () => {
          assertCurrent(expected);
          checkBackup();
        });
      }
      assertCurrent(expected);
    });
    saved = bytes;
    rescue = null;
    next.version = ++version;
  }
  function writable() {
    if (rescue) throw new Error('Restore the previous library before making changes.');
  }

  // Each caller gets a detached snapshot, including during long-running research.
  return {
    created,
    read: () => (rescue ? { ...JSON.parse(rescue.bytes), recoveryRequired: true } : JSON.parse(saved)),
    previewBackup(expected) {
      assertCurrent(expected);
      const { state, bytes, savedAt } = readBackup(backupPath);
      return {
        token: tokenFor(bytes),
        version: state.version,
        savedAt,
        builds: state.builds.map(b => ({
          name: b.name,
          level: b.level,
          archived: !!b.archived,
          points: b.treePlan?.ids.length ?? 0
        }))
      };
    },
    restoreBackup(expected, token) {
      assertCurrent(expected);
      const { state, bytes } = verifyBackup(token);
      state.version = expected;
      commit(state, bytes);
      return state;
    },
    begin(expected) {
      writable();
      assertCurrent(expected);
      return JSON.parse(saved);
    },
    commit(next) {
      writable();
      commit(next);
    }
  };
}
