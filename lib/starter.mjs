import { readFileSync } from 'node:fs';
import { fresh, keys } from './build-profile.mjs';
import { loadCapture } from './research-records.mjs';

function readStarter() {
  return JSON.parse(readFileSync(new URL('./starter.json', import.meta.url), 'utf8'));
}

/** Start with one sample. A test library can omit its recorded research. */
export function initialLibrary(seed) {
  const capture = readStarter();
  const build = fresh(capture.build);
  if (seed) loadCapture(build, capture, 'starter');
  return { version: 1, builds: [build] };
}

/** Attach the included report only to an untouched sample from an older installation. */
export function upgradeStarter(state) {
  if (state.recoveryRequired || state.version !== 1 || state.builds.length !== 1) return false;
  const [build] = state.builds;
  if (
    build.archived ||
    build.research ||
    build.sources.length ||
    build.messages.length ||
    build.history.length
  ) {
    return false;
  }
  const capture = readStarter();
  if (!keys.every(key => build[key] === capture.build[key])) return false;
  loadCapture(build, capture, 'starter');
  return true;
}
