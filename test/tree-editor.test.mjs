import test from 'node:test';
import assert from 'node:assert/strict';
import { createTreePlan, hasTreeDraft } from '../public/tree-plan.js';
import { createViewport, edgePaths } from '../public/tree-layout.js';
import { createNodeSearch } from '../public/tree-search.js';
import { bindTreeControls } from '../public/tree-controls.js';
import { validateIds } from '../lib/upgrades.mjs';

function graph() {
  const node = (id, extra = {}) => ({
    id,
    name: 'Passive ' + id,
    x: id * 100,
    y: 0,
    type: 'normal',
    stats: [],
    eligible: true,
    ...extra
  });
  return {
    version: '1_0',
    start: [0, 10],
    allocated: [1, 2],
    offTree: [77],
    nodes: [
      node(0, { type: 'start', eligible: false }),
      node(1, { name: 'Power', stats: ['[Strength|Strength] +5'] }),
      node(2, { name: 'Quick blade' }),
      node(3, { name: 'Power', choiceGroup: 2 }),
      node(4, { choiceGroup: 2 }),
      node(5, { eligible: false }),
      node(6),
      node(7, { attribute: true }),
      node(8, { x: NaN }),
      node(9, { type: 'mastery' }),
      node(10, { type: 'ascendancyStart', eligible: false }),
      node(11, { ascendancy: 'Warrior' })
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 3],
      [2, 4],
      [2, 5],
      [3, 6],
      [1, 7],
      [1, 8],
      [10, 11]
    ]
  };
}

test('edits require explicit, connected choices and preserve the import and planning order', () => {
  const source = graph();
  const before = structuredClone(source);
  const build = { id: 'edits' };
  const plan = createTreePlan(source, { build });
  const node = id => plan.byId.get(id);
  assert.deepEqual(
    plan.usable.map(n => n.id),
    [0, 1, 2, 3, 4, 5, 6, 7, 10, 11]
  );
  assert.match(plan.edit(node(1), true), /dependent/);
  assert.match(plan.edit(node(0), false), /fixed/);
  assert.match(plan.edit(node(6), false), /adjacent/);
  assert.match(plan.edit(node(5), false), /unavailable/);
  assert.equal(hasTreeDraft(build.id), false);
  assert.match(plan.edit(node(11), false), /Ascendancy/);
  assert.equal(hasTreeDraft(build.id), false);
  assert.equal(plan.edit(node(3), false), '');
  assert.match(plan.edit(node(4), false), /choice/);
  assert.equal(plan.edit(node(6), false), '');
  assert.equal(plan.edit(node(7), false), '');
  assert.equal(plan.view.canSave, true);
  assert.equal(plan.view.canExport, true);
  assert.match([...plan.view.warnings].join(' '), /attribute/);
  assert.deepEqual(plan.view.added, [3, 6, 7]);
  assert.deepEqual(validateIds(source, [...plan.view.target]), [1, 2, 3, 6, 7]);
  assert.deepEqual(source, before);
  plan.acceptSave([...plan.view.target]);
  assert.equal(plan.view.canSave, false);
  assert.equal(hasTreeDraft(build.id), false);
  assert.equal(plan.edit(node(6), true), '');
  plan.discard();
  assert.deepEqual(plan.view.added, [3, 6, 7]);
});

test('Ascendancy refunds can be reassigned but ordinary refunds never fund Ascendancy nodes', () => {
  const source = graph();
  const template = source.nodes.find(n => n.id === 11);
  source.nodes.push(
    { ...template, id: 12 },
    { ...template, id: 13 },
    { ...template, id: 14, free: true, eligible: false },
    { ...template, id: 15, choiceGroup: 11 }
  );
  source.edges.push([11, 12], [10, 13], [10, 14], [11, 15]);
  source.allocated.push(11, 12, 14);
  const plan = createTreePlan(source, { build: { id: 'ascendancy' } });
  const node = id => plan.byId.get(id);
  assert.equal(plan.ascendancyLimit, 2);
  assert.equal(plan.view.ascendancyUsed, 2);
  assert.equal(plan.edit(node(2), true), '');
  assert.match(plan.unavailable(node(13)), /Ascendancy/);
  assert.match(plan.edit(node(13), false), /Ascendancy/);
  assert.equal(plan.edit(node(15), false), '');
  assert.equal(plan.view.ascendancyUsed, 2);
  assert.match(plan.edit(node(11), true), /dependent/);
  assert.equal(plan.edit(node(12), true), '');
  assert.equal(plan.view.ascendancyUsed, 1);
  assert.equal(plan.edit(node(13), false), '');
  assert.equal(plan.view.ascendancyUsed, 2);
  assert.equal(plan.view.canSave, true);
  assert.equal(plan.view.canExport, true);
  assert.deepEqual(validateIds(source, [...plan.view.target]), [1, 11, 14, 15, 13]);
  plan.discard();
  assert.deepEqual([...plan.view.target], source.allocated);
});

test('over-budget comparisons remain inspectable but cannot be saved or exported', () => {
  const source = graph();
  for (const external of [true, false]) {
    const plan = createTreePlan(source, {
      build: { id: 'over-' + external },
      external,
      proposal: { ids: [1, 2, 11] }
    });
    assert.equal(plan.view.mode, 'proposal');
    assert.match([...plan.view.warnings].join(' '), /Ascendancy/);
    assert.equal(plan.view.canSave, false);
    assert.equal(plan.view.canExport, false);
    plan.switchMode('plan');
    assert.equal(plan.view.canExport, true);
    assert.deepEqual([...plan.view.target], source.allocated);
  }
});

test('an incompatible saved plan can be replaced with the unchanged import only by explicit save', () => {
  const source = graph();
  const warning = 'Saved plan exceeds the imported Ascendancy limit.';
  source.warnings = [warning, 'Other warning'];
  const plan = createTreePlan(source, {
    build: { id: 'legacy' },
    warning,
    plannedIds: source.allocated,
    proposal: { ids: [1, 2, 7] }
  });
  assert.equal(plan.view.mode, 'plan');
  assert.equal(plan.view.dirty, false);
  assert.deepEqual([...plan.view.target], source.allocated);
  assert.equal(plan.view.canSave, true);
  plan.discard();
  assert.equal(plan.view.conflict, warning);
  plan.acceptSave([...plan.view.target]);
  assert.equal(plan.view.canSave, false);
  assert.equal(plan.view.conflict, '');
  assert.deepEqual([...plan.view.warnings], ['Other warning']);
});

test('a planner comparison cannot overwrite a recovered draft or edit history', () => {
  const source = graph();
  const build = { id: 'draft' };
  const plan = createTreePlan(source, { build });
  assert.equal(plan.edit(plan.byId.get(2), true), '');
  const other = createTreePlan(source, { build: { id: 'other' } });
  assert.equal(other.view.dirty, false);
  const comparison = createTreePlan(source, {
    build,
    external: true,
    proposal: { ids: [1, 2, 3] },
    history: [{ ids: [1] }]
  });
  assert.equal(comparison.view.mode, 'proposal');
  assert.equal(comparison.view.canSave, false);
  assert.match(comparison.edit(comparison.byId.get(6), false), /pending/);
  comparison.switchMode('history-0');
  assert.equal(comparison.view.canSave, false);
  assert.equal(comparison.view.canExport, false);
  assert.match(comparison.edit(comparison.byId.get(2), true), /previous import/);
  comparison.switchMode('plan');
  assert.deepEqual(comparison.view.removed, [2]);
  assert.equal(hasTreeDraft(build.id), true);
  const refreshed = createTreePlan(source, { build, plannedIds: [1, 2, 4] });
  assert.equal(hasTreeDraft(build.id), false);
  assert.deepEqual(refreshed.view.added, [4]);
  assert.match([...refreshed.view.warnings].join(' '), /changed/);
});

test('comparison validation blocks missing mappings and matches server connectivity checks', () => {
  const source = graph();
  const compare = ids =>
    createTreePlan(source, { build: { id: 'compare' }, external: true, proposal: { ids } });
  const missing = compare([1, 2, 3, 97]);
  assert.equal(missing.view.canSave, false);
  assert.equal(missing.view.canExport, false);
  assert.match(missing.edit(missing.byId.get(3), true), /missing passive IDs/);
  assert.equal(compare([1, 2, 3, 77]).view.canSave, true);
  for (const ids of [[2], [1, 2, 3, 4], [1, 2, 5], [1, 6]]) {
    assert.throws(() => validateIds(source, ids));
    const rejected = compare(ids);
    assert.equal(rejected.view.canSave, false);
    assert.equal(rejected.view.canExport, false);
  }
  source.allocated.push(6);
  const legacyGap = compare([1, 2, 6, 7]);
  assert.deepEqual(validateIds(source, [...legacyGap.view.target]), [1, 2, 6, 7]);
  assert.equal(legacyGap.view.canSave, true);
});

test('search follows the active allocation, handles exact IDs, and ignores PoB2 stat markup', () => {
  const plan = createTreePlan(graph(), { build: { id: 'search' } });
  const search = createNodeSearch(plan.usable, plan.active);
  assert.equal(search(' '), null);
  assert.equal(search('#11')[0].id, 11);
  assert.deepEqual(
    search('strength +5').map(n => n.id),
    [1]
  );
  assert.deepEqual(
    search('Power').map(n => n.id),
    [1, 3]
  );
  assert.deepEqual(
    search('Warrior').map(n => n.id),
    [11]
  );
  assert.deepEqual(search('Passive 9'), []);
});

test('projection preserves hit tests at the zoom anchor and across high DPI changes', () => {
  const { usable, byId } = createTreePlan(graph(), { build: { id: 'zoom' } });
  const viewport = createViewport(usable);
  const node = byId.get(1);
  viewport.resize(900, 600, 2);
  viewport.fit(usable);
  const x = viewport.sx(node),
    y = viewport.sy(node);
  assert.equal(viewport.hit(x, y), node);
  viewport.zoom(2, x, y);
  assert.equal(viewport.hit(x, y), node);
  viewport.pan(80, -80);
  assert.equal(viewport.hit(x - 80, y + 80), node);
  viewport.locate(node);
  viewport.resize(900, 600, 1.5);
  assert.equal(viewport.hit(450, 300), node);
  viewport.resize(12000, 8000, 3);
  assert.ok(viewport.pixel * viewport.width <= 8192);
  assert.ok(viewport.pixel ** 2 * viewport.width * viewport.height <= 16000000);
  const paths = edgePaths(
    [
      [0, 1, 50, 0],
      [1, 2, 0, 0],
      [1, 99]
    ],
    byId
  );
  assert.equal(paths.length, 2);
  assert.equal(paths[0].radius, 50);
  assert.equal(paths[1].radius, undefined);
});

test('keyboard commands edit once, ignore open dialogs and stop when the tree is removed', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const document = new EventTarget();
  let modal = null;
  document.querySelector = () => modal;
  document.matches = () => false;
  document.style = {};
  Object.defineProperty(globalThis, 'document', { value: document, configurable: true });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else delete globalThis.document;
  });
  const plan = createTreePlan(graph(), { build: { id: 'keys' } });
  const focus = { selected: plan.byId.get(3) };
  const controller = new AbortController();
  const panel = { canvas: document, pop: {}, button: () => ({}), root: {}, select() {} };
  const calls = [];
  const edit = (n, refund) => calls.push([n.id, refund]);
  bindTreeControls(panel, plan, { viewport: createViewport(plan.usable), draw() {} }, focus, {
    edit,
    signal: controller.signal
  });
  const key = (value, repeat = false) =>
    document.dispatchEvent(Object.assign(new Event('keydown'), { key: value, repeat }));
  key('Enter');
  key('Enter', true);
  key('Delete');
  modal = {};
  key('Enter');
  modal = null;
  controller.abort();
  key('Enter');
  assert.deepEqual(calls, [
    [3, false],
    [3, true]
  ]);
});

test('late save completion leaves a reopened editor intact and a changed import invalidates it', () => {
  const source = graph();
  const build = { id: 'late-save', character: { date: 'first' } };
  const initial = createTreePlan(source, { build });
  initial.edit(initial.byId.get(3), false);
  const request = [...initial.view.target];
  const reopened = createTreePlan(source, { build });
  reopened.edit(reopened.byId.get(6), false);
  initial.acceptSave(request);
  assert.equal(hasTreeDraft(build.id), true);
  assert.deepEqual(createTreePlan(source, { build }).view.added, [3, 6]);
  const changed = createTreePlan(source, { build: { ...build, character: { date: 'second' } } });
  assert.equal(changed.view.dirty, false);
  assert.equal(hasTreeDraft(build.id), false);
  assert.match([...changed.view.warnings].join(' '), /changed/);
});
