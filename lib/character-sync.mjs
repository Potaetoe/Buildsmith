import { modifiedAt } from './pob-saves.mjs';

function syncState(db, version) {
  const state = db.syncState();
  if (state.version !== version) {
    throw Object.assign(new Error('Your library changed. Reload Buildsmith to sync.'), { status: 409 });
  }
  return state;
}

async function collectSnapshots(builds, { recent, linkedEntries, load }, signal) {
  const game = await recent();
  const snapshots = game ? [game] : [];
  const links = builds.filter(b => !b.archived && b.character?.source === 'pob' && !b.character.fromGame);
  const entries = await linkedEntries(links);
  const loaded = new Set();
  let skipped = 0;
  for (const { character } of links) {
    signal?.throwIfAborted();
    const { key, modified } = character;
    if (loaded.has(key)) continue;
    const current = await modifiedAt(entries.get(key));
    if (!current) {
      skipped++;
      continue;
    }
    // Another link to this save can still need a refresh even if this one is up to date.
    if (current === modified) continue;
    loaded.add(key);
    try {
      snapshots.push(await load({ source: 'pob', realm: 'poe2', key }));
    } catch {
      // A missing or partially written XML must not prevent other saves from syncing.
      skipped++;
    }
  }
  return { snapshots, skipped };
}

function upToDate(previous, snapshot) {
  return (
    previous.modified === snapshot.modified &&
    (!snapshot.tree || previous.tree) &&
    (!snapshot.pobTotals || previous.pobTotals === snapshot.pobTotals)
  );
}

/** Refresh only unedited links, preserving archived identities and reporting conflicts to the caller. */
export async function syncCharacters(version, db, signal, sources) {
  signal?.throwIfAborted();
  let state = syncState(db, version);
  const { snapshots, skipped } = await collectSnapshots(state.builds, sources, signal);
  let updated = 0,
    conflicts = 0,
    latest;

  async function apply(snapshot, command) {
    signal?.throwIfAborted();
    const data = { op: 'character', version: state.version, ...command };
    latest = await db.act(data, signal, undefined, snapshot);
    state = syncState(db, latest.state.version);
    updated++;
  }

  for (const snapshot of snapshots) {
    const matching = state.builds.filter(b => b.character?.key === snapshot.key);
    if (!matching.length && snapshot.fromGame) {
      const starter = state.builds.find(b => !b.archived && b.starter && b.game === snapshot.game);
      await apply(snapshot, { id: starter?.id, mode: 'new', keepGoal: false });
      continue;
    }
    for (const build of matching) {
      if (build.archived || upToDate(build.character, snapshot)) continue;
      if (build.edited || Date.parse(build.character.modified) > Date.parse(snapshot.modified)) {
        conflicts++;
        continue;
      }
      await apply(snapshot, { id: build.id, mode: 'refresh' });
    }
  }
  return { updated, conflicts, skipped, ...(latest ? { state: latest.state, id: latest.id } : {}) };
}
