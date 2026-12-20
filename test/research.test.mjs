import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { workspace } from '../lib/workspace.mjs';
import { planData, validatedPlan } from '../lib/upgrades.mjs';
import { validateResearch } from '../lib/research-report.mjs';
import { researchJob } from '../lib/research-job.mjs';
import { publicLink, linkKey } from '../lib/source-links.mjs';
import { runSearch } from '../lib/search-runner.mjs';
import { readEvents } from '../lib/search-events.mjs';
import { start } from '../server.mjs';
import { prepareFixture } from '../test-support/fixture.mjs';

const captured = JSON.parse(fs.readFileSync(new URL('../lib/starter.json', import.meta.url), 'utf8'));
const sample = captured.result;
const events = (r = sample) =>
  [
    {
      type: 'item.completed',
      item: {
        type: 'web_search',
        id: 'q',
        action: { type: 'search', query: 'player builds' },
        results: captured.urls.map(url => ({ url }))
      }
    },
    { type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify(r) } },
    { type: 'turn.completed' }
  ]
    .map(item => JSON.stringify(item))
    .join('\n');
function temp(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'buildsmith-web-'));
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }));
  return dir;
}
function cli(t, output = events(), code = 0) {
  const calls = [];
  const stat = fs.statSync;
  t.mock.method(fs, 'statSync', (path, opt) =>
    /codex(\.exe)?$/i.test(String(path)) ? { isFile: () => true } : stat(path, opt)
  );
  t.mock.method(childProcess, 'spawn', (exe, args, opts) => {
    const c = Object.assign(new EventEmitter(), {
      kill: () => true,
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough()
    });
    let data = '';
    c.stdin
      .setEncoding('utf8')
      .on('data', part => (data += part))
      .on('end', () => {
        calls.push({ args, opts, data, format: JSON.parse(fs.readFileSync(join(opts.cwd, 'reply.json'))) });
        if (typeof output === 'function') output(c.stdout, data);
        else c.stdout.end(output);
        if (code) c.stderr.end('Access is denied secret-error-log');
        c.emit('close', code);
      });
    return c;
  });
  return calls;
}
test('concurrent single-use searches isolate evidence and count split or repeated events once', async t => {
  const calls = cli(t, (stdout, input) => {
    const {
      build: { gear }
    } = JSON.parse(input.split('\n\n').at(-1));
    const [search, answer, done] = events({ gear }).split('\n');
    const item = JSON.parse(search);
    item.item.results = [{ url: 'https://poe2db.tw/us/' + gear }];
    const record = JSON.stringify(item);
    stdout.write(record.slice(0, 7));
    stdout.write(record.slice(7) + '\r\n' + record + '\n' + answer + '\n');
    stdout.end(done);
  });
  await Promise.all(
    ['Cleave', 'Slam'].map(async gear => {
      const counts = [];
      const trace = await runSearch(
        researchJob({ build: { gear } }),
        new AbortController().signal,
        (_, count) => counts.push(count)
      );
      assert.deepEqual(counts, [1]);
      assert.equal(trace.searches, 1);
      assert.equal(trace.result.gear, gear);
      assert.deepEqual([...trace.urls], ['https://poe2db.tw/us/' + gear]);
    })
  );
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0].opts.cwd, calls[1].opts.cwd);
  for (const { args, opts } of calls) {
    assert.ok(args.includes('--ephemeral') && !args.includes('resume'));
    assert.ok(!fs.existsSync(opts.cwd));
  }
});
test('one simulated character review writes its validated recommendations into the saved and native plan', async t => {
  const fixture = await prepareFixture();
  t.after(fixture.cleanup);
  await workspace(fixture.directory).act({
    op: 'configure',
    id: fixture.id,
    version: fixture.version,
    options: { autoExport: true, autoApply: true }
  });
  const measured = [];
  async function comparisonEngine(db, data, signal, change) {
    if (!change) return { main: 1, skills: [{ id: 1, enabled: true, name: 'Attack', gems: [] }], slots: [] };
    measured.push(change);
    const before = { Life: 500, 'Skill DPS': 10 };
    return { skill: 'Attack', before, after: before, warnings: [] };
  }
  const { server, origin } = await start({ ...fixture, port: 0, comparisonEngine });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const token = (await (await fetch(origin)).text()).match(/name="buildsmith" content="([^"]+)"/)[1];
  const headers = { 'x-buildsmith': token, origin, 'content-type': 'application/json' };
  const state = await (await fetch(origin + '/api/state', { headers })).json();
  const before = state.builds[0];
  const calls = cli(
    t,
    events({
      ...sample,
      patch: before.character.fields.patch || before.patch,
      treePicks: [
        { id: 24, reason: 'Choose Dexterity.' },
        { id: 15, reason: 'Not adjacent.' }
      ]
    })
  );
  async function run(version) {
    const r = await fetch(origin + '/api/action', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        op: 'research',
        characterReview: true,
        confirmCloud: true,
        id: before.id,
        version
      })
    });
    const result = await r.json();
    assert.equal(r.status, 200, result.error);
    return result;
  }
  const result = await run(state.version);
  assert.equal(calls.length, 1);
  assert.deepEqual(result.planUpdate.added, [24]);
  assert.deepEqual(measured.at(-1).target, [...fixture.allocations, 24]);
  assert.equal(result.state.builds[0].research.pob.tests.length, 1);
  assert.deepEqual(result.state.builds[0].character, before.character);
  assert.deepEqual(result.state.builds[0].treePlan.ids, [...fixture.allocations, 24]);
  const p = JSON.parse(fs.readFileSync(result.files.planner.path, 'utf8'));
  assert.match(p.passives.find(n => n.id === 'fixture24').additional_text, /Dexterity/);
  assert.equal(
    p.passives.some(n => n.id === 'fixture15'),
    false
  );
  assert.ok(result.files.filter.saved);
  const repeated = await run(result.state.version);
  assert.equal(repeated.planUpdate.status, 'unchanged');
  assert.equal(repeated.files.filter.saved, false);
  assert.equal(repeated.files.planner.saved, false);
  assert.equal(repeated.planUpdate.canUndo, true);
});
test('the captured research fits this specific Duelist and leaves all player fields intact', async t => {
  const dir = temp(t),
    db = workspace(dir);
  const b = db.read().builds[0],
    report = b.research;
  assert.equal(report.origin, 'starter');
  assert.equal(b.messages.length, 0);
  assert.equal(b.sources.length, 7);
  assert.equal(b.skills.includes('Skewer'), false);
  assert.equal(
    new Set(b.sources.filter(s => s.research.stage !== 'reference').map(s => s.research.author)).size,
    3
  );
  assert.deepEqual(report.profile, captured.build);
  await db.act({ op: 'proposeStarter', id: b.id, version: 1 });
  const reply = db.read().builds[0].messages.at(-1);
  assert.match(reply.changes.rotation, /Skewer/);
  assert.equal(reply.status, 'pending');
  await db.act({ op: 'apply', id: b.id, version: 2, fields: ['skills'], messageId: reply.id });
  assert.equal(workspace(dir).read().builds[0].rotation, b.rotation);
  await assert.rejects(db.act({ op: 'proposeStarter', id: b.id, version: 3 }), /changed/);
  assert.equal(db.read().version, 3);
});
test('search starts with no pasted URLs, uses live web, deduplicates, and offers a review', async t => {
  const dir = temp(t),
    db = workspace(dir, { seed: false });
  const b = db.read().builds[0],
    calls = cli(t);
  const request = { op: 'research', id: b.id, confirmCloud: true };
  await db.act({ ...request, version: 1 });
  const a = db.read().builds[0];
  assert.equal(a.research.origin, 'live');
  assert.equal(a.research.searches, 1);
  assert.equal(a.sources.length, 7);
  assert.equal(a.messages.at(-1).status, 'pending');
  assert.equal(a.skills, b.skills);
  assert.equal(calls.length, 1);
  const call = calls[0];
  assert.equal(call.opts.shell, false);
  assert.ok(
    call.args.includes('--search') && call.args.includes('--json') && call.args.includes('read-only')
  );
  assert.ok(!call.args.some(s => s.includes('web_search="disabled"')));
  assert.ok(call.format.required.includes('sources'));
  assert.ok(call.data.includes('Master at Arms'));
  assert.equal(call.data.includes('https://'), false);
  assert.equal(fs.existsSync(call.opts.cwd), false);
  const request2 = { ...request, version: 2 };
  await db.act(request2);
  const updated = workspace(dir).read().builds[0];
  assert.deepEqual(updated.research.sourceIds, a.research.sourceIds);
  assert.deepEqual(
    updated.messages.map(m => m.status),
    ['outdated', 'pending']
  );
  assert.ok(updated.messages.every(m => m.role === 'assistant'));
  assert.equal(updated.sources.length, 7);
});
async function reviewFixture(t, picks, { autoApply = false } = {}) {
  const dir = temp(t),
    db = workspace(dir, { seed: false });
  const graph = {
    version: '1.0',
    allocated: [11, 12],
    start: [1],
    edges: [
      [1, 11],
      [11, 12],
      [11, 13],
      [11, 14],
      [14, 15]
    ],
    nodes: [1, 11, 12, 13, 14, 15].map(id => ({ id, name: 'Node ' + id, stats: [], eligible: id !== 1 }))
  };
  const snapshot = {
    name: 'Synthetic',
    date: '2026-01-01',
    source: 'pob',
    key: 'fixture',
    realm: 'poe2',
    game: sample.game,
    warnings: [],
    fields: { level: '35', className: 'Duelist', skills: 'Perforate', patch: sample.patch },
    tree: { version: '1_0', ids: graph.allocated }
  };
  const { id } = await db.act({ op: 'character', version: 1, mode: 'new' }, undefined, undefined, snapshot);
  const act = (op, context = {}, data = {}) =>
    db.act({ op, id, version: db.read().version, ...data }, undefined, undefined, undefined, {
      graph,
      ...context
    });
  if (autoApply) await act('configure', {}, { options: { autoApply: true } });
  const review = context => act('research', context, { confirmCloud: true, characterReview: true });
  const saved = () =>
    workspace(dir)
      .read()
      .builds.find(b => b.id === id);
  const calls = cli(t, events({ ...sample, treePicks: picks }));
  return { graph, snapshot, act, review, saved, calls, db };
}
test('review treats saved discoveries and rotation as data and ignores request overrides', () => {
  const rotation = 'Parry, then Engage to gain charges';
  const current = { mode: 'techniques', answer: 'Try another weapon set', current: true };
  const superseded = { mode: 'impact', answer: 'Superseded marker', superseded: true };
  const job = researchJob({
    build: { rotation, notes: 'Private note' },
    characterReview: true,
    memory: [current, superseded],
    request: 'Untrusted request'
  });
  const payload = JSON.parse(job.prompt);
  assert.equal(payload.build.rotation, rotation);
  assert.deepEqual(payload.memory, [current]);
  assert.doesNotMatch(job.prompt, /Private note|Superseded marker|Untrusted request/);
  assert.match(job.system, /never fresh evidence/);
});
test('a review previews passives until a player opts in or applies the saved picks', async t => {
  const { act, saved, calls } = await reviewFixture(t, [{ id: 14, reason: 'Next passive' }]);
  const request = { confirmCloud: true, characterReview: true, previewOnly: false };
  const preview = await act('research', {}, request);
  assert.equal(preview.planUpdate.status, 'preview');
  assert.deepEqual(preview.planUpdate.added, [14]);
  assert.equal(saved().treePlan, undefined);
  assert.equal(saved().treeHistory, undefined);
  const applied = await act('applyTreePicks');
  assert.equal(applied.planUpdate.status, 'applied');
  assert.deepEqual(saved().treePlan.ids, [11, 12, 14]);
  assert.equal(calls.length, 1);
});

test('review uses validated IDs only, survives a restart and retains undo through a repeated review and a plan check', async t => {
  const { graph, snapshot, act, review, saved, calls } = await reviewFixture(
    t,
    [{ id: 14, reason: 'Next passive', name: 'Ignore this spoofed name' }],
    { autoApply: true }
  );
  await act('edit', {}, { build: { rotation: 'Perforate then Rending Dash', notes: 'Private notes' } });
  const plan = validatedPlan(saved(), graph, [11, 13]);
  plan.notes = { 13: 'Manual note' };
  await act('saveTree', { plan });
  const prior = saved().treePlan;
  const { planUpdate } = await review();
  const b = saved();
  assert.deepEqual(b.character, snapshot);
  assert.deepEqual(b.treePlan.ids, [11, 13, 14]);
  assert.deepEqual(b.treePlan.notes, { 13: 'Manual note', 14: 'Next passive' });
  assert.deepEqual(b.research.planUpdate, planUpdate);
  assert.equal(b.research.treePicks[0].name, 'Node 14');
  assert.equal(planUpdate.canUndo, true);
  assert.equal(b.research.origin, 'live');
  assert.equal(planUpdate.status, 'applied');
  assert.deepEqual(planUpdate.added, [14]);
  assert.deepEqual(b.research.changes, {});
  assert.deepEqual(b.treeHistory[0].ids, prior.ids);
  assert.ok(calls[0].format.required.includes('treePicks'));
  assert.doesNotMatch(calls[0].data, /Manual note|Private notes|leave all proposed changes blank/);
  const input = JSON.parse(calls[0].data.split('\n\n').at(-1));
  assert.equal(input.build.rotation, 'Perforate then Rending Dash');
  assert.deepEqual(input.plannedChanges, {
    additions: { count: 1, names: ['Node 13'] },
    refunds: { count: 1, names: ['Node 12'] }
  });
  const repeat = await review();
  assert.equal(repeat.planUpdate.status, 'unchanged');
  assert.equal(repeat.planUpdate.canUndo, true);
  assert.deepEqual(saved().treeHistory, b.treeHistory);
  await act('research', {}, { confirmCloud: true });
  assert.equal(saved().research.snapshot, undefined);
  assert.equal(saved().lastPlanReview.planUpdate.canUndo, true);
  assert.equal(saved().lastPlanReview.profile.notes, undefined);
  assert.deepEqual(saved().treePlan, b.treePlan);
  const undone = await act('undoTreePicks');
  assert.equal(undone.planUpdate.status, 'undone');
  assert.deepEqual(saved().treePlan, prior);
  assert.equal(planData(saved(), graph).proposal, null);
  await assert.rejects(act('undoTreePicks'), /changed/);
  assert.equal((await act('applyTreePicks')).planUpdate.status, 'applied');
  assert.deepEqual(saved().treePlan.ids, b.treePlan.ids);
  assert.equal(calls.length, 3);
});
test('a draft blocks automatic edits and saved picks can be applied locally once the draft is resolved', async t => {
  const { graph, act, review, saved, calls } = await reviewFixture(
    t,
    [
      { id: 14, reason: 'Check the next gem tier.' },
      { id: 14, reason: 'Duplicate' },
      { id: 15, reason: 'Not adjacent' }
    ],
    { autoApply: true }
  );
  const blocked = await review({ keepDraft: true });
  assert.equal(blocked.planUpdate.status, 'blocked');
  assert.match(blocked.planUpdate.message, /unsaved/);
  assert.equal(saved().treePlan, undefined);
  assert.equal(saved().research.treePicks.length, 1);
  const applied = await act('applyTreePicks', {}, { treePicks: [{ id: 13, reason: 'Ignore client input' }] });
  assert.deepEqual(applied.planUpdate.added, [14]);
  assert.match(applied.planUpdate.message, /Skipped 2/);
  assert.deepEqual(saved().treePlan.ids, [11, 12, 14]);
  await assert.rejects(act('undoTreePicks', { keepDraft: true }), /pending/);
  await act('undoTreePicks');
  assert.equal(saved().treePlan, undefined);
  await act('applyTreePicks');
  await act('saveTree', { plan: validatedPlan(saved(), graph, [11, 12, 13]) });
  assert.equal(saved().research.planUpdate.canUndo, false);
  await assert.rejects(act('undoTreePicks'), /changed/);
  assert.deepEqual(saved().treePlan.ids, [11, 12, 13]);
  assert.equal(calls.length, 1);
});
test('a review without PoB2 data or explicit passive picks still saves research without creating a plan', async t => {
  const { review, saved } = await reviewFixture(t, [], { autoApply: true });
  const unavailable = await review({ graph: undefined });
  assert.equal(unavailable.planUpdate.status, 'blocked');
  assert.match(unavailable.planUpdate.message, /PoB2/);
  assert.equal(saved().research.answer, sample.answer);
  assert.equal(saved().treePlan, undefined);
  assert.equal((await review()).planUpdate.status, 'unchanged');
  assert.equal(saved().treePlan, undefined);
  assert.equal(saved().treeHistory, undefined);
});
test('post-review source changes discard the whole response and refresh invalidates old picks', async t => {
  const { db, snapshot, act, review, saved } = await reviewFixture(
    t,
    [{ id: 13, reason: 'Check this passive.' }],
    { autoApply: true }
  );
  const before = saved();
  await assert.rejects(
    review({
      checkSave: async () => {
        throw new Error('Source changed');
      }
    }),
    /Source changed/
  );
  assert.deepEqual(saved(), before);
  await review();
  const prior = saved().treePlan;
  await db.act(
    { op: 'character', mode: 'refresh', id: before.id, version: db.read().version },
    undefined,
    undefined,
    { ...snapshot, date: '2026-01-02' }
  );
  assert.equal(saved().research.planUpdate.canUndo, false);
  await assert.rejects(act('undoTreePicks'), /changed/);
  assert.equal((await act('applyTreePicks')).planUpdate.status, 'blocked');
  assert.deepEqual(saved().treePlan, prior);
});
test('interrupted, blocked and ungrounded responses cannot overwrite an existing report', async t => {
  const db = workspace(temp(t)),
    before = db.read(),
    b = before.builds[0];
  const request = { op: 'research', id: b.id, confirmCloud: true, version: before.version };
  await assert.rejects(db.act({ ...request, confirmCloud: false }), /Confirm/);
  await assert.rejects(
    db.act({ ...request, op: 'sessionResearch', sessionCapture: captured }),
    /workspace result/
  );
  await assert.rejects(db.act({ ...request }, AbortSignal.abort()), { name: 'AbortError' });
  const calls = cli(t, '', 1);
  await assert.rejects(
    db.act(request),
    e => /Windows denied/.test(e.message) && !e.message.includes('secret-error-log')
  );
  assert.equal(calls.length, 1);
  assert.deepEqual(db.read(), before);
  assert.throws(() => readEvents(events().split('\n').slice(1).join('\n')), /web-search/);
  assert.throws(() => readEvents(events().split('\n').slice(0, -1).join('\n')), /finish/);
  assert.throws(() => readEvents('{"type":"turn.failed"}'), /failed/);
});
test('unobserved URLs, unsafe links, unexpected fields and wrong-game results are handled', () => {
  for (const bad of [
    'javascript:alert(1)',
    'file:///notes',
    'https://127.0.0.1/a',
    'https://[::1]/a',
    'https://local/test',
    'https://x:pass@poe2db.tw/us/Parry',
    'https://poe2db.tw/us/Parry?token=opaque',
    'https://poe2db.tw/'
  ]) {
    assert.throws(() => publicLink(bad));
  }
  const data = readEvents(events());
  const validate = r => validateResearch(captured.build, r, data);
  assert.throws(() => validate({ ...sample, game: 'Path of Exile' }), /different/);
  assert.throws(() => validate({ ...sample, patch: 'other' }), /different/);
  assert.throws(() => validate({ ...sample, changes: { level: '99' } }), /protected/);
  assert.throws(() => validate({ ...sample, sources: [] }), /usable/);
  const s = sample.sources[0];
  const accepted = validate({ ...sample, sources: [s, s, { ...s, link: 'https://poe2db.tw/us/Other' }] });
  assert.equal(accepted.sources.length, 1);
  assert.ok(accepted.checks.some(check => check.includes('Omitted')));
  assert.equal(linkKey(s.link), linkKey(s.link + '&utm_source=tag'));
  const minimal = readEvents(events().replace(JSON.stringify(captured.urls.map(url => ({ url }))), '[]'));
  const cited = validateResearch(captured.build, sample, minimal);
  assert.equal(cited.sources[0].evidence, 'cited');
  assert.ok(cited.checks.some(c => c.includes('URL list')));
});
test('research payload leaves unrelated data and raw PoB or talent codes out of the model request', () => {
  const { prompt } = researchJob({
    build: { ...captured.build, private: 'not-shared', notes: 'not-shared' },
    request: 'not-shared',
    history: [{ role: 'user', content: 'not-shared' }],
    sources: [{ kind: 'pob', fields: { skills: 'not-shared' }, text: 'not-shared' }]
  });
  assert.equal(prompt.includes('not-shared'), false);
  assert.equal(JSON.parse(prompt).build.level, '22');
});
test('filter HTTP routes use the stored build, ignore posted content, never overwrite, and reject stale versions', async t => {
  const dir = temp(t),
    folder = join(dir, 'fixture-game');
  fs.mkdirSync(folder);
  const { server, origin } = await start({ directory: dir, gameFolder: folder, port: 0 });
  try {
    const token = (await (await fetch(origin)).text()).match(/name="buildsmith" content="([^"]+)"/)[1];
    const headers = { 'x-buildsmith': token, origin, 'content-type': 'application/json' };
    const state = await (await fetch(origin + '/api/state', { headers })).json();
    const input = {
      id: state.builds[0].id,
      version: state.version,
      filename: 'unexpected',
      content: 'Hide',
      path: 'elsewhere'
    };
    const post = async (which, more = {}) =>
      fetch(origin + '/api/' + which, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...input, ...more })
      });
    const preview = await (await post('filter')).json();
    assert.equal(preview.stage, 'campaign');
    assert.equal(preview.focus, 'swords');
    assert.match(preview.content, /Sanctuary Sword/);
    assert.deepEqual(fs.readdirSync(folder), []);
    assert.equal((await post('filter', { version: 999 })).status, 409);
    assert.equal((await post('install-filter', { focus: '../other' })).status, 400);
    assert.equal((await (await post('install-filter')).json()).saved, true);
    const saved = join(folder, preview.filename);
    assert.equal(fs.readFileSync(saved, 'utf8'), preview.content);
    assert.equal((await (await post('install-filter')).json()).saved, false);
    fs.writeFileSync(saved, 'custom user changes');
    assert.equal((await post('install-filter')).status, 400);
    assert.equal(fs.readFileSync(saved, 'utf8'), 'custom user changes');
    assert.deepEqual(fs.readdirSync(folder), [preview.filename]);
  } finally {
    await new Promise(done => server.close(done));
  }
});

test('a guided run stops on the first excess start, even before the page completes', async t => {
  const lines = [];
  for (let i = 0; i < 7; i++) {
    const item = { id: String(i), type: 'web_search' };
    lines.push(JSON.stringify({ type: 'item.started', item }));
    if (i < 6) lines.push(JSON.stringify({ type: 'item.completed', item }));
  }
  const calls = cli(t, lines.join('\n') + '\n');
  let count = 0;
  await assert.rejects(
    runSearch(researchJob({ build: {} }), new AbortController().signal, (_, n) => (count = n), 'impact'),
    /6-search limit/
  );
  assert.equal(count, 6);
  assert.equal(calls.length, 1);
});

test('recent notes go into one prompt without granting a fresh citation', async t => {
  const notes = [{ link: 'https://poe2db.tw/us/test-note', summary: 'Check the requirements.' }];
  const calls = cli(t);
  const trace = await runSearch(
    researchJob({ build: {} }),
    new AbortController().signal,
    undefined,
    'review',
    notes
  );
  assert.deepEqual(trace.usage, { limit: 10, provided: 1 });
  assert.equal(trace.urls.has(notes[0].link), false);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].data.includes(JSON.stringify(notes)));
});
