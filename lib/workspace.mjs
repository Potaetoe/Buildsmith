import { runBuildAction } from './build-actions.mjs';
import { check, now } from './build-profile.mjs';
import { hasPlanEdits } from './character-import.mjs';
import { remember } from './discoveries.mjs';
import { rememberFuture } from './future-techniques.mjs';
import { openLibrary } from './library-store.mjs';
import { initialLibrary, upgradeStarter } from './starter.mjs';

// Keep the original workspace API available to existing tools and fixtures.
export { profile } from './build-profile.mjs';
export { preview } from './build-sources.mjs';
export { hasPlanEdits };
export { loadCapture } from './research-records.mjs';
export { reviewInput, isCharacterReview } from './build-review.mjs';

function syncIndex(state) {
  // Frequent sync checks need only identity, revision and edit status.
  const builds = state.builds.map(build => {
    const { id, game, archived, character } = build;
    return Object.freeze({
      id,
      game,
      archived,
      starter: build.research?.origin === 'starter',
      edited: Boolean(character?.fields) && hasPlanEdits(build),
      character:
        character &&
        Object.freeze({
          key: character.key,
          source: character.source,
          fromGame: character.fromGame,
          modified: character.modified,
          tree: Boolean(character.tree),
          pobTotals: character.pobTotals
        })
    });
  });
  return Object.freeze({ version: state.version, builds: Object.freeze(builds) });
}

/** Open a local library with detached reads, immutable sync metadata and versioned writes. */
export function workspace(directory, { seed = true } = {}) {
  const library = openLibrary(directory, () => initialLibrary(seed));
  const state = library.read();
  if (seed && !library.created && upgradeStarter(state)) library.commit(state);
  let links = syncIndex(state);

  function read() {
    const snapshot = library.read();
    for (const build of snapshot.builds) {
      if (build.futureTechniques?.length) rememberFuture(build);
    }
    return snapshot;
  }

  /** Keep trusted captures, PoB2 snapshots and server context separate from command data. */
  async function act(data, signal, sessionCapture, snapshot, context = {}) {
    if (data.op === 'previewBackup') return { backup: library.previewBackup(data.version) };
    if (data.op === 'restoreBackup') {
      signal?.throwIfAborted();
      const restored = library.restoreBackup(data.version, data.token);
      links = syncIndex(restored);
      const active = restored.builds.find(build => !build.archived) ?? restored.builds[0];
      return { state: restored, id: active?.id };
    }

    const next = library.begin(data.version);
    const { build, planUpdate } = await runBuildAction(next, data, {
      signal,
      sessionCapture,
      snapshot,
      context
    });
    check(!signal?.aborted, 'Request stopped.');
    remember(build, data.op);
    build.updated = now();
    library.commit(next);
    // A cancelled request or a failed commit must never advance the sync index.
    links = syncIndex(next);
    return { state: next, id: build.id, ...(planUpdate ? { planUpdate } : {}) };
  }

  return { read, syncState: () => links, act };
}
