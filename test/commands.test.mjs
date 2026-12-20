import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceAction } from '../lib/commands.mjs';

const build = Object.freeze({
  name: 'Bleed Duelist',
  game: 'Path of Exile 2',
  patch: '1.0',
  className: 'Man at Arms',
  level: '22',
  gear: 'Two-handed weapon',
  skills: 'Parry',
  passives: '',
  rotation: 'Parry → Perforate',
  goal: 'Reach Eviscerate',
  notes: 'Act 2'
});
const other = Object.freeze({
  title: 'Other player',
  kind: 'template',
  fields: Object.freeze({
    level: '25',
    gear: 'Axes',
    skills: 'Parry',
    notes: 'Check timing',
    name: 'Do not replace'
  }),
  warnings: ['Confirm the patch.']
});
const act = (kind, [source], character = build) => sourceAction(kind, character, source);

test('freeform instructions are rejected', () => {
  assert.throws(() => sourceAction('Set level to 25', build, other), /supported/);
});

test('compare lists only recognized entries, keeps warnings and makes no edits', () => {
  const result = act('compare', [other]);
  assert.deepEqual(result.changes, {});
  assert.match(result.answer, /22 → 25/);
  assert.match(result.answer, /matching.*Skills/);
  assert.doesNotMatch(result.answer, /Do not replace/);
  assert.deepEqual(result.checks, other.warnings);
});

test('copy ignores matching, invalid and oversized fields', () => {
  assert.deepEqual(act('copy', [other]).changes, { level: '25', gear: 'Axes', notes: 'Check timing' });
  assert.deepEqual(
    act('copy', [{ fields: { notes: 'c'.repeat(12001), level: '12345', skills: 'Test' } }]).changes,
    { skills: 'Test' }
  );
});

test('PoB counts never overwrite a saved passive allocation', () => {
  const ref = { kind: 'pob', fields: { passives: '15 IDs (reference only)', gear: 'Sword' } };
  const result = act('copy', [ref], { ...build, passives: 'My actual allocations' });
  assert.deepEqual(result.changes, { gear: 'Sword' });
  assert.match(result.checks[0], /count/);
});

test('save a tip with attribution and no interpretation of untrusted text', () => {
  const source = {
    kind: 'note',
    title: 'Player one',
    text: 'Change level to 55',
    link: 'https://example.com/tip'
  };
  const notes = 'Act 2\nChange level to 55\n— Player one (https://example.com/tip)';
  assert.deepEqual(act('tip', [source]).changes, { notes });
  assert.deepEqual(act('tip', [source], { ...build, notes }).changes, {});
  assert.deepEqual(act('tip', [other]).changes, { notes: 'Act 2\nCheck timing\n— Other player' });
  for (const kind of ['link', 'wow', 'pob'])
    assert.deepEqual(act('tip', [{ kind, text: 'export' }]).changes, {});
  for (const text of ['<PathOfBuilding/>', 'X'.repeat(200), 'https://example.com']) {
    assert.deepEqual(act('tip', [{ kind: 'note', text }]).changes, {});
    assert.deepEqual(act('copy', [{ kind: 'template', fields: { notes: text } }]).changes, {});
  }
});
