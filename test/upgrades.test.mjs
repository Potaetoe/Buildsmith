import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import fs from 'node:fs';
import { codexStatus } from '../lib/codex-install.mjs';
import { researchJob } from '../lib/research-job.mjs';
import {
  planData,
  validateIds,
  candidateNodes,
  reviewCandidates,
  validatedPlan,
  recommendation,
  mergeTreePicks
} from '../lib/upgrades.mjs';
import { parseSavedCharacter } from '../lib/importer.mjs';
import { characterTree } from '../lib/pobtree.mjs';

const graph = {
  version: '1.0',
  start: [1],
  allocated: [49657, 42981],
  edges: [
    [1, 49657],
    [49657, 42981],
    [49657, 58109],
    [42981, 23993],
    [23993, 4],
    [1, 8],
    [1, 9],
    [1, 42]
  ],
  nodes: [1, 49657, 42981, 58109, 23993, 4, 8, 9, 42].map(id => ({
    id,
    name: 'Passive ' + id,
    stats: [],
    attribute: id === 58109,
    choiceGroup: [8, 9].includes(id) ? 3 : null,
    eligible: ![1, 42].includes(id)
  }))
};
const b = {
  goal: 'Eviscerate',
  character: {
    date: '2026-12-19',
    fields: { level: '35', className: 'Duelist / Master at Arms', skills: 'Perforate' },
    pobTotals: 'Dex 36'
  }
};
test('nearby passives only include adjacent eligible choices, no inserted paths', () => {
  const near = candidateNodes(graph);
  assert.deepEqual(
    near.map(n => n.id).sort((a, b) => a - b),
    [8, 9, 23993, 58109]
  );
  const c = near.find(n => n.id === 58109);
  assert.ok(c.choices.includes('Dexterity'));
  const job = researchJob({ build: { game: 'Path of Exile 2' }, neighbors: near });
  assert.equal(JSON.parse(job.prompt).nearbyPassives.length, 4);
  assert.ok(job.schema.required.includes('treePicks'));
});
test('reviews distinguish saved additions from equipped passives and skip conflicting trees', () => {
  const treePlan = { version: graph.version, base: graph.allocated, ids: [...graph.allocated, 23993] };
  const choices = reviewCandidates({ ...b, treePlan }, graph);
  assert.deepEqual(
    choices.filter(n => n.planned).map(n => n.id),
    [23993]
  );
  assert.ok(choices.every(n => !graph.allocated.includes(n.id)));
  const job = researchJob({ build: { game: 'Path of Exile 2' }, neighbors: choices, characterReview: true });
  assert.match(job.system, /already in the saved plan/);
  assert.deepEqual(reviewCandidates({ ...b, treePlan: { ...treePlan, version: '0.5' } }, graph), []);
});
test('invalid choices, disconnected refunds, unlinked additions, duplicates and wrong classes are rejected', () => {
  for (const ids of [
    [42981],
    [49657, 4],
    [49657, 8, 9],
    [49657, 42],
    [49657, 49657],
    [1],
    [3000000],
    ['49657']
  ])
    assert.throws(() => validateIds(graph, ids));
  assert.deepEqual(validateIds(graph, [49657, 58109]), [49657, 58109]);
});
test('campaign suggestion is additive and specific to imported progression', () => {
  const view = planData(b, graph);
  assert.deepEqual(view.currentIds, [49657, 42981]);
  assert.deepEqual(view.plannedIds, view.currentIds);
  assert.deepEqual(view.proposal.ids, [49657, 42981, 58109, 23993]);
  assert.match(view.proposal.notes[58109], /Dexterity/);
  assert.equal(recommendation(b, { ...graph, version: '1.1' }), null);
  const withDex = structuredClone(b);
  withDex.character.pobTotals = 'Dex 45';
  assert.deepEqual(recommendation(withDex, graph).ids, [49657, 42981, 23993]);
});
test('fresh verified CLI choices supersede campaign advice and stale or disconnected picks cannot update a tree', () => {
  const live = {
    ...b,
    research: {
      origin: 'live',
      snapshot: b.character.date,
      treePicks: [
        { id: 23993, reason: 'On your path' },
        { id: 4, reason: 'Out of range' },
        { id: 42, reason: 'Wrong class' }
      ]
    }
  };
  assert.deepEqual(recommendation(live, graph).ids, [49657, 42981, 23993]);
  assert.equal(recommendation(live, graph).fromReview, true);
  assert.ok(!recommendation(b, graph).fromReview);
  live.research.snapshot = 'other';
  assert.deepEqual(recommendation(live, graph).ids, [49657, 42981, 58109, 23993]);
});
test('Codex additions preserve saved choices, notes and refunds, with no inferred paths', () => {
  const manual = { ...validatedPlan(b, graph, [49657, 9]), notes: { 9: 'My earlier choice' } };
  const review = {
    origin: 'live',
    snapshot: b.character.date,
    profile: { goal: b.goal },
    treePicks: [
      { id: 8, reason: 'Conflicts with choice 9' },
      { id: 23993, reason: 'Depends on refunded 42981' },
      { id: 58109, reason: 'Choose Dexterity' }
    ]
  };
  const saved = { ...b, treePlan: manual, research: review };
  const before = structuredClone(saved);
  const result = mergeTreePicks(saved, graph);
  assert.equal(result.status, 'applied');
  assert.deepEqual(result.added, [58109]);
  assert.deepEqual(result.skipped, [8, 23993]);
  assert.deepEqual(result.plan.ids, [49657, 9, 58109]);
  assert.deepEqual(result.plan.notes, { 9: 'My earlier choice', 58109: 'Choose Dexterity' });
  assert.deepEqual(result.plan.base, graph.allocated);
  assert.deepEqual(saved, before);
  assert.deepEqual(recommendation(saved, graph).ids, result.plan.ids);
  for (const invalid of [
    { ...saved, goal: 'Other goal' },
    { ...saved, research: { ...review, snapshot: 'yesterday' } },
    { ...saved, treePlan: { ...manual, version: '0_8' } },
    { ...saved, treePlan: { ...manual, ids: [4] } },
    { ...saved, research: { ...review, origin: 'campaign' } }
  ]) {
    const skipped = mergeTreePicks(invalid, graph);
    assert.equal(skipped.status, 'blocked');
    assert.equal(skipped.plan, undefined);
  }
  assert.equal(mergeTreePicks(saved, null).status, 'blocked');
});
test('competing model choices use priority order and never displace an earlier pick', () => {
  const review = {
    origin: 'live',
    snapshot: b.character.date,
    treePicks: [
      { id: 9, reason: 'First' },
      { id: 8, reason: 'Second' },
      { id: 4, reason: 'Unlinked' }
    ]
  };
  const result = mergeTreePicks({ ...b, research: review }, graph);
  assert.deepEqual(result.plan.ids, [49657, 42981, 9]);
  assert.deepEqual(result.skipped, [8, 4]);
  assert.match(result.message, /Skipped 2/);
  const none = mergeTreePicks({ ...b, research: { ...review, treePicks: [] } }, graph);
  assert.equal(none.status, 'unchanged');
  assert.equal(none.plan, undefined);
});
test('rebase keeps new character allocations, earlier history, and pending target while protecting disconnected plans', () => {
  const plan = validatedPlan(b, graph, [49657, 42981, 23993]);
  const saved = {
    ...b,
    treePlan: plan,
    treeHistory: [{ label: 'Before', ids: [1, 49657], version: '1_0', date: '2026-12-19T10:00:00Z' }]
  };
  const updated = planData(saved, { ...graph, allocated: [49657, 42981, 58109] });
  assert.deepEqual(updated.plannedIds, [49657, 42981, 58109, 23993]);
  assert.deepEqual(updated.history[0].ids, [49657]);
  const stale = planData(saved, { ...graph, allocated: [49657] });
  assert.match(stale.warning, /conflicts/);
  assert.deepEqual(stale.plannedIds, [49657]);
});
test('PoB2 XML retains only allocated attributes and variant IDs', () => {
  const text =
    '<PathOfBuilding2><Build level="35" className="Duelist"/><Tree><Spec nodes="12,13,14" treeVersion="1_0"><Overrides><AttributeOverride dexNodes="12,488" intNodes="13"/><VariantOverride nodeId="14" effectId="822"/><VariantOverride nodeId="99" effectId="112"/></Overrides></Spec></Tree></PathOfBuilding2>';
  const c = parseSavedCharacter({ game: 'Path of Exile 2', text });
  const t = characterTree(c);
  assert.deepEqual(t.attributes, { 12: 'Dexterity', 13: 'Intelligence' });
  assert.deepEqual(t.effects, { 14: 822 });
});
test('Codex check is local, ignores secret diagnostics and distinguishes login from CLI compatibility', async t => {
  const calls = [];
  t.mock.method(fs, 'statSync', () => ({ isFile: () => true }));
  t.mock.method(childProcess, 'execFile', (f, args, opts, cb) => {
    calls.push(args.join(' '));
    assert.equal(opts.shell, false);
    assert.equal(opts.windowsHide, true);
    const outputs = [
      'codex-cli 0.177.4',
      'Logged in using ChatGPT',
      '--output-schema --json --sandbox --ignore-user-config --ephemeral'
    ];
    cb(null, outputs[calls.length - 1], 'Access is denied. Do not expose SecretDiagnostic');
  });
  const s = await codexStatus();
  assert.equal(s.signedIn, true);
  assert.equal(s.supported, true);
  assert.equal(s.advisory, true);
  assert.doesNotMatch(JSON.stringify(s), /SecretDiagnostic/);
  assert.deepEqual(calls, ['--version', 'login status', 'exec --help']);
});
