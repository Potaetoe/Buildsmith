import test from 'node:test';
import assert from 'node:assert/strict';
import { planChanges } from '../lib/calc-input.mjs';
import { passiveOptions } from '../lib/news-profile.mjs';
import { updateTree, undoTree } from '../lib/plan-history.mjs';
import { mergeTreePicks, planData, reviewCandidates, validatedPlan } from '../lib/upgrades.mjs';
import { planSummary } from '../public/plan-summary.js';

function fixture() {
  const build = {
    goal: 'Eviscerate',
    character: { date: 'today', fields: { level: '35', className: 'Duelist / Master at Arms' } },
    research: {
      origin: 'live',
      searches: 1,
      snapshot: 'today',
      treePicks: [13, 14].map(id => ({ id, reason: 'Example recommendation' }))
    }
  };
  const graph = {
    version: '1.0',
    start: [1, 10],
    allocated: [2, 11, 12],
    edges: [
      [1, 2],
      [2, 3],
      [3, 4],
      [10, 11],
      [11, 12],
      [11, 13],
      [10, 14],
      [11, 15]
    ],
    nodes: [1, 2, 3, 4, 10, 11, 12, 13, 14, 15].map(id => ({
      id,
      name: id === 14 ? 'Attack Speed' : 'Node ' + id,
      type: id === 10 ? 'ascendancyStart' : id === 1 ? 'start' : 'normal',
      stats: [],
      eligible: ![1, 10].includes(id),
      ascendancy: id >= 10 ? 'Master at Arms' : '',
      choiceGroup: id === 15 ? 11 : null
    }))
  };
  return { build, graph };
}

test('both guided searches offer ordinary nodes only, including after a saved edit', () => {
  const { build, graph } = fixture();
  for (const candidates of [reviewCandidates, passiveOptions]) {
    assert.deepEqual(
      candidates(build, graph).map(n => n.id),
      [3]
    );
  }
  build.treePlan = validatedPlan(build, graph, [2, 11, 12, 3]);
  assert.deepEqual(
    passiveOptions(build, graph).map(n => n.id),
    [4]
  );
  assert.deepEqual(
    reviewCandidates(build, graph).map(n => [n.id, !!n.planned]),
    [
      [3, true],
      [4, false]
    ]
  );
  build.treePlan = validatedPlan(build, graph, [11, 12]);
  assert.deepEqual(reviewCandidates(build, graph), []);
});

test('two extra Ascendancy picks cannot enter previews, automatic plans or PoB2 trials', () => {
  for (const previewOnly of [true, false]) {
    const { build, graph } = fixture();
    const result = updateTree(build, { graph, previewOnly });
    assert.equal(result.status, 'blocked');
    assert.deepEqual(result.skipped, [13, 14]);
    assert.deepEqual(result.added, []);
    assert.equal(build.treePlan, undefined);
    const target = [...graph.allocated, 13, 14];
    assert.throws(() => planChanges({ target }, build, graph), /Ascendancy/);
    assert.throws(() => validatedPlan(build, graph, target), /Ascendancy/);
  }
});

test('a mixed older report keeps only its legal ordinary passive and preserves the imported tree', () => {
  const { build, graph } = fixture();
  build.research.treePicks.push({ id: 3, reason: 'Ordinary passive' });
  const result = mergeTreePicks(build, graph);
  assert.deepEqual(result.added, [3]);
  assert.deepEqual(result.skipped, [13, 14]);
  assert.deepEqual(result.plan.ids, [2, 11, 12, 3]);
  assert.deepEqual(graph.allocated, [2, 11, 12]);
});

test('Ascendancy points may be reassigned but free options and ordinary refunds do not increase the limit', () => {
  const { build, graph } = fixture();
  graph.allocated.push(15);
  const ids = [2, 11, 13, 15];
  assert.deepEqual(validatedPlan(build, graph, ids).ids, ids);
  assert.throws(() => validatedPlan(build, graph, [11, 12, 13]), /2 spent Ascendancy points/);
  graph.allocated = [2];
  build.character.fields.level = '100';
  assert.throws(() => validatedPlan(build, graph, [2, 11]), /0 spent Ascendancy points/);
});

test('a conflicting legacy plan keeps undo and never replays a stale recommendation', () => {
  const { build, graph } = fixture();
  const base = graph.allocated;
  build.treePlan = { version: graph.version, base, ids: [...base, 13, 14] };
  build.research.planUpdate = { status: 'applied', added: [13, 14], canUndo: true };
  build.treeHistory = [{ version: graph.version, date: '2026-12-19', ids: base, previous: null }];
  const view = planData(build, graph);
  assert.match(view.warning, /Ascendancy/);
  assert.deepEqual(view.plannedIds, base);
  assert.deepEqual(reviewCandidates(build, graph), []);
  assert.deepEqual(passiveOptions(build, graph), []);
  const fake = { receipts: { read: () => null }, keepDraft: () => false };
  const summary = planSummary(build, fake, 'discoveries');
  assert.match(summary, /undo-picks/);
  assert.match(summary, /Ascendancy/);
  assert.doesNotMatch(summary, /apply-picks|Example recommendation/);
  assert.equal(undoTree(build, { graph }).status, 'undone');
  assert.equal(build.treePlan, undefined);
  assert.equal(planData(build, graph).warning, '');
  assert.doesNotMatch(planSummary(build, fake, 'discoveries'), /apply-picks/);
});
