import { randomUUID } from 'node:crypto';
import { check, fresh, str } from './build-profile.mjs';
import { addSource } from './build-sources.mjs';
import { campaignResearch } from './campaign-report.mjs';
import { importCharacter } from './character-import.mjs';

function experiment(parent) {
  check(parent?.news && !parent.archived, 'Choose a current news report.');
  const build = fresh({ ...parent, name: parent.name.slice(0, 85).toWellFormed() + ' · Experiment' });
  for (const field of ['news', 'discoveries', 'pastTechniques', 'futureTechniques', 'treePlan']) {
    if (parent[field]) build[field] = structuredClone(parent[field]);
  }
  // Experiments may try saved ideas, but cannot undo edits or sync the parent's save.
  delete build.news.planUpdate;
  if (parent.character) {
    build.character = { ...structuredClone(parent.character), source: 'file', key: randomUUID() };
  }
  return build;
}

function duplicate(parent) {
  check(parent, 'Choose a build to duplicate.');
  const build = fresh({ ...parent, name: parent.name.slice(0, 92).toWellFormed() + ' · Copy' });
  const ids = new Map();
  build.sources = parent.sources.map(source => {
    const id = randomUUID();
    ids.set(source.id, id);
    return { ...structuredClone(source), id };
  });
  if (parent.research) {
    const report = structuredClone(parent.research);
    report.profile = { ...report.profile, name: build.name };
    report.sourceIds = report.sourceIds.map(id => ids.get(id) ?? id);
    build.research = report;
  }
  return build;
}

function fromBackup(file) {
  check(
    file?.format === 'buildsmith-1' && file.build && Array.isArray(file.sources),
    'Choose a Buildsmith JSON export.'
  );
  const build = fresh(file.build);
  // Reparse each source instead of trusting derived fields from an external file.
  for (const source of [...file.sources].reverse()) addSource(build, source);
  return build;
}

function fromCharacter(snapshot, current, data) {
  const build = importCharacter(snapshot, current, data);
  const legacy = build.research?.origin === 'campaign' && !build.research.reviewVersion;
  if (legacy) delete build.research;
  if (data.mode === 'new' || legacy) campaignResearch(build);
  return build;
}

/** Create a detached build or refresh an existing character from a trusted snapshot. */
export function prepareBuild(current, data, snapshot) {
  switch (data.op) {
    case 'character':
      return fromCharacter(snapshot, current, data);
    case 'new':
      return fresh(data.build);
    case 'import':
      return fromBackup(data.file);
    case 'duplicate':
      return duplicate(current);
    case 'experiment':
      return experiment(current);
  }
}

/** Add a source to this build, or transfer it to a new build when requested. */
export function attachSource(current, data) {
  const source = addSource(current, data.source);
  if (data.asNew !== true) return current;
  current.sources.shift();
  const build = fresh({
    name: source.title.slice(0, 100).toWellFormed(),
    game: current.game,
    patch: str(data.patch, 80),
    ...source.fields
  });
  build.sources.push(source);
  return build;
}
