import { basename, dirname } from 'node:path';
import { createUpdater } from './updates.mjs';

/**
 * Accept only named update actions. Signal installation after a verified download and explicit
 * confirmation.
 */
export function desktopUpdates({ version, directory, fetchImpl, send = message => console.log(message) }) {
  const updater = createUpdater({ version, directory, fetchImpl });
  let staging, ready;
  return async function handle({ op, version: requested, confirm } = {}) {
    if (op === 'check' || op === 'refresh') {
      const report = await updater.check({ force: op === 'refresh' });
      if (report.status !== 'available' || report.version !== ready?.version) ready = undefined;
      return { ...report, ready: !!ready };
    }
    if (op === 'download') {
      if (staging) throw new Error('An update is already downloading.');
      staging = true;
      try {
        const report = await updater.check();
        if (report.status !== 'available' || report.version !== requested)
          throw new Error('Check for updates again before downloading.');
        const file = await updater.download();
        const folder = basename(dirname(file)),
          digest = updater.digestFor(file);
        if (!/^Buildsmith-[a-zA-Z0-9]{6}$/.test(folder) || !/^[0-9a-f]{64}$/.test(digest))
          throw new Error('Could not verify the update.');
        ready = { folder, digest, version: requested };
        return { ...report, ready: true };
      } finally {
        staging = false;
      }
    }
    if (op === 'install' && confirm === true && ready && requested === ready.version && !staging) {
      const { folder, digest } = ready;
      ready = undefined;
      send('BUILDSMITH_UPDATE ' + folder + ' ' + digest);
      return { accepted: true };
    }
    throw new Error('Download and verify an update before installing it.');
  };
}
