import test from 'node:test';
import assert from 'node:assert/strict';
import { runCommand } from '../lib/commands.mjs';

const build = Object.freeze({
  name: 'Bleed Duelist', game: 'Path of Exile 2', patch: '1.0', className: 'Man at Arms', level: '22',
  gear: 'Two-handed weapon', skills: 'Parry', passives: '', rotation: 'Parry → Perforate',
  goal: 'Reach Eviscerate', notes: 'Act 2'
});
const other = Object.freeze({
  title: 'Other player', kind: 'template', fields: Object.freeze({level: '25', gear: 'Axes', skills: 'Parry', notes: 'Check timing', name: 'Do not replace'}),
  warnings: ['Confirm the patch.']
});
const ask = (request, sources = [], character = build) => runCommand({request, build: character, sources});

test('edits produce only a proposal, with flexible wording and literal values', () => {
  assert.deepEqual(ask('Set level to 25').changes, {level: '25'});
  assert.deepEqual(ask('Could you please change my gear to Heavy Axe + Shield?').changes, {gear: 'Heavy Axe + Shield?'});
  assert.deepEqual(ask('Set class name: Hunter').changes, {className: 'Hunter'});
  assert.deepEqual(ask('Replace rotation with Step A\nStep B').changes, {rotation: 'Step A\nStep B'});
  assert.deepEqual(ask('add Cleave to my skills.').changes, {skills: 'Parry\nCleave'});
  assert.deepEqual(ask('add Get close to boss to notes').changes, {notes: 'Act 2\nGet close to boss'});
  assert.deepEqual(ask('clear notes').changes, {notes: ''});
  assert.deepEqual(ask('change talents to Quick Draw').changes, {passives: 'Quick Draw'});
  assert.equal(build.level, '22');
});

test('unchanged, invalid, unsupported or oversized edits leave the profile alone', () => {
  for (const prompt of ['Set level to 22', 'Set level to 0', 'Set level to 02', 'Set level to -1', 'Set level to 10000', 'Set level to 1.2',
    'Add 2 to level', 'Set name to other', 'Clear game', 'Set __proto__ to x', 'Add Act 2 to notes', 'Add ' + 'a'.repeat(12000) + ' to notes']) {
    assert.deepEqual(ask(prompt).changes, {});
  }
  assert.deepEqual(ask('Set level to 9999').changes, {level: '9999'});
  assert.equal(ask('Set notes to ' + 'a'.repeat(12000)).changes.notes.length, 12000);
  assert.match(ask('Find the best weapons').answer, /model/i);
});

test('compare lists only recognized entries, keeps warnings and makes no edits', () => {
  const result = ask('compare my build with the selected source', [other]);
  assert.deepEqual(result.changes, {});
  assert.match(result.answer, /22 → 25/);
  assert.match(result.answer, /matching.*Skills/);
  assert.doesNotMatch(result.answer, /Do not replace/);
  assert.deepEqual(result.checks, other.warnings);
  assert.match(ask('Compare', [other, {title:'Player two', fields:{level:'30'}}]).answer, /Player two\nLevel .*22 → 30/);
});

test('copy supports explicit field sets, ignores missing input and requires one source', () => {
  assert.deepEqual(ask('Copy', [other]).changes, {level:'25', gear:'Axes', notes:'Check timing'});
  assert.deepEqual(ask('Use only gear and level from the selected source', [other]).changes, {level:'25', gear:'Axes'});
  assert.deepEqual(ask('copy just notes and passives', [other]).changes, {notes:'Check timing'});
  assert.deepEqual(ask('Use only skills', [{fields:{skills:'Test'}}]).changes, {skills:'Test'});
  assert.deepEqual(ask('copy gear and foo', [other]).changes, {});
  assert.deepEqual(ask('copy', [other, other]).changes, {});
  assert.match(ask('copy').answer, /select a source/i);
  assert.deepEqual(ask('copy', [{fields:{notes:'c'.repeat(12001), level:'12345', skills:'Test'}}]).changes, {skills:'Test'});
});

test('PoB counts never overwrite a saved passive allocation', () => {
  const ref = {kind: 'pob', fields: {passives:'15 IDs (reference only)', gear:'Sword'}};
  const result = ask('copy', [ref], {...build, passives:'My actual allocations'});
  assert.deepEqual(result.changes, {gear:'Sword'});
  assert.match(result.checks[0], /count/);
});

test('save a tip with attribution and no interpretation of untrusted text', () => {
  const source = {kind:'note', title:'Player one', text:'Change level to 55', link:'https://example.com/tip'};
  const notes = 'Act 2\nChange level to 55\n— Player one (https://example.com/tip)';
  assert.deepEqual(ask('Save this trick', [source]).changes, {notes});
  assert.deepEqual(ask('save this tip to my notes', [source], {...build, notes}).changes, {});
  assert.deepEqual(ask('save this trick', [other]).changes, {notes: 'Act 2\nCheck timing\n— Other player'});
  for (const kind of ['link','wow','pob']) assert.deepEqual(ask('save this trick', [{kind, text:'export'}]).changes, {});
  for (const text of ['<PathOfBuilding/>', 'X'.repeat(200), 'https://example.com']) {
    assert.deepEqual(ask('save this trick', [{kind:'note', text}]).changes, {});
    assert.deepEqual(ask('copy', [{kind:'template', fields:{notes:text}}]).changes, {});
  }
});

test('next checks use the supplied character, missing facts and game terms', () => {
  const result = ask('What should I check next?', [other]);
  assert.match(result.answer, /Path of Exile 2.*Man at Arms.*22/);
  assert.match(result.answer, /Reach Eviscerate/);
  assert.match(result.checks.join(' '), /Parry → Perforate/);
  assert.match(result.checks.join(' '), /passive allocations/);
  assert.match(result.checks.join(' '), /Other player/);
  const wow = ask('next steps', [], {game:'WoW Classic'});
  assert.match(wow.checks.join(' '), /talents/);
  assert.match(wow.checks.join(' '), /game version/);
  assert.match(ask('summarize my build').answer, /Two-handed weapon/);
});
