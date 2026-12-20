import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareBuild } from '../lib/build-creation.mjs';
import { initialLibrary, upgradeStarter } from '../lib/starter.mjs';

test('only an untouched sample acquires the included report on upgrade', () => {
  const sample = initialLibrary(false);
  for (const changed of [
    { ...sample, recoveryRequired: true },
    { ...sample, version: 2 },
    { ...sample, builds: [{ ...sample.builds[0], goal: 'A different goal' }] }
  ]) {
    assert.equal(upgradeStarter(changed), false);
    assert.equal(changed.builds[0].research, undefined);
  }
  assert.equal(upgradeStarter(sample), true);
  assert.deepEqual(sample.builds[0].research.profile, initialLibrary(true).builds[0].research.profile);
  assert.equal(upgradeStarter(sample), false);
});

test('a duplicate has independent source identities and no shared nested report data', () => {
  const original = {
    id: 'fixture',
    name: 'Duelist',
    game: 'Path of Exile 2',
    sources: [{ id: 'source', research: { author: 'Someone' } }],
    research: { profile: { name: 'Duelist' }, sourceIds: ['source'], changes: { skills: 'Perforate' } }
  };
  const before = structuredClone(original);
  const copy = prepareBuild(original, { op: 'duplicate' });
  assert.notEqual(copy.id, original.id);
  assert.equal(copy.research.profile.name, copy.name);
  assert.deepEqual(
    copy.research.sourceIds,
    copy.sources.map(source => source.id)
  );
  for (const id of copy.research.sourceIds) assert.ok(!original.research.sourceIds.includes(id));
  copy.sources[0].research.author = 'Example';
  copy.research.changes.skills = 'Test skill';
  assert.deepEqual(original, before);
});
