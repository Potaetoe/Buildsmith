import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { futureContext, rememberFuture } from '../lib/future-techniques.mjs';
import { exploreNews } from '../lib/news.mjs';
import { reportFrom } from '../lib/news-report.mjs';
import { newsJob, newsProfile } from '../lib/news-job.mjs';
import { workspace } from '../lib/workspace.mjs';

const game = 'Path of Exile 2';
const fixture = {
  game,
  name: 'HIDDEN-BUILD',
  notes: 'HIDDEN-NOTES',
  goal: 'Transition to Eviscerate',
  patch: '0.2',
  skills: 'HIDDEN-EDIT',
  messages: [{ content: 'HIDDEN-CHAT' }],
  news: { date: 'prior report' },
  character: {
    game,
    realm: 'poe2',
    key: 'HIDDEN-ID',
    name: 'HIDDEN-NAME',
    source: 'HIDDEN-FILE',
    league: 'HIDDEN-LEAGUE',
    account: 'HIDDEN-ACCOUNT',
    fromGame: true,
    fields: {
      patch: '1.0',
      level: '35',
      className: 'Master at Arms',
      skills: 'Perforate',
      gear: 'Two Hand Sword\nJewel at node 8312 - Ruby',
      passives: 'Nodes 8312\n8312 - Bleeding | Damage'
    }
  },
  treePlan: { version: '1_0', ids: [8312, 8313], base: [8312], notes: { 8313: 'HIDDEN-PLAN-NOTE' } }
};
const graph = {
  version: '1.0',
  start: [1],
  allocated: [8312],
  edges: [
    [1, 8312],
    [8312, 8313]
  ],
  nodes: [
    { id: 1 },
    { id: 8312, name: 'Bleeding', stats: ['Damage'] },
    { id: 8313, name: 'Attribute', stats: ['+5 Dexterity'], eligible: true }
  ]
};
const published = new Date().toISOString().slice(0, 10);
const details = {
  relevance: 'Compare with Perforate.',
  mechanism: 'Swap a support.',
  gain: 'Potential damage.',
  requirements: 'One socket.',
  timing: 'Now.',
  measure: 'Time each run.',
  origin: 'experiment',
  confidence: 'low',
  passiveIds: []
};
const sample = {
  league: 'Synthetic league',
  leagueStart: '2023-11-01',
  currentPatch: '1.0',
  coverage: 'Page two missing.',
  game,
  patch: '1.0',
  answer: 'Synthetic comparison.',
  checks: ['Check the weapon set.'],
  ideas: [
    {
      ...details,
      kind: 'upgrade',
      title: 'Support swap',
      change: 'Change one support.',
      test: 'Compare two runs.',
      tradeoff: 'Check mana.',
      sourceIds: [0, 1]
    },
    {
      ...details,
      kind: 'replay',
      title: 'Try a second weapon',
      change: 'Wait for the update.',
      test: 'Repeat one boss.',
      tradeoff: 'Needs Strength.',
      sourceIds: [2]
    }
  ],
  sources: [
    {
      game,
      patch: '1.0',
      title: 'Synthetic PoE2 patch notes',
      author: 'Grinding Gear Games',
      status: 'live',
      link: 'https://www.pathofexile.com/forum/view-thread/1234567',
      published
    },
    {
      game,
      patch: '1.0',
      title: 'Synthetic player test',
      author: 'Test player',
      status: 'theory',
      link: 'https://poe2db.tw/us/Perforate',
      published
    },
    {
      game,
      patch: '1.1',
      title: 'Synthetic PoE2 expansion',
      author: 'Grinding Gear Games',
      status: 'upcoming',
      link: 'https://pathofexile2.com/news/synthetic-announcement',
      published
    }
  ]
};

// Exercise the same runner and event reader as production without starting a process or accessing a network.
function fakeCLI(t) {
  const stat = fs.statSync;
  const mock = { result: structuredClone(sample), calls: [], search: true };
  t.mock.method(fs, 'statSync', (file, opts) =>
    /codex(\.exe)?$/i.test(String(file)) ? { isFile: () => true } : stat(file, opts)
  );
  t.mock.method(childProcess, 'spawn', (_exe, args, opts) => {
    const cli = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough()
    });
    let input = '';
    cli.stdin
      .setEncoding('utf8')
      .on('data', chunk => (input += chunk))
      .on('end', () => {
        const schema = JSON.parse(fs.readFileSync(join(opts.cwd, 'reply.json'), 'utf8'));
        mock.calls.push({ args, input, schema });
        mock.onCall?.(mock.calls.length);
        const results = (mock.links || mock.result.sources.map(s => s.link)).map(url => ({ url }));
        if (mock.search)
          cli.stdout.write(
            JSON.stringify({ type: 'item.completed', item: { id: 's1', type: 'web_search', results } }) + '\n'
          );
        cli.stdout.write(
          JSON.stringify({
            type: 'item.completed',
            item: { type: 'agent_message', text: JSON.stringify(mock.result) }
          }) + '\n'
        );
        cli.stdout.end(JSON.stringify({ type: mock.failed ? 'turn.failed' : 'turn.completed' }));
        cli.emit('close', 0);
      });
    return cli;
  });
  return mock;
}

test('news uses imported facts, mapped plan changes and dated evidence for separate upgrade and replay experiments', async t => {
  const cli = fakeCLI(t),
    before = structuredClone(fixture);
  const updates = [];
  const report = await exploreNews(fixture, undefined, graph, value => updates.push(value));
  assert.deepEqual(updates, [{ count: 1, channels: ['GGG and patches', 'PoE2DB'] }]);
  assert.deepEqual(fixture, before);
  assert.equal(report.searches, 1);
  assert.equal(report.date.slice(0, 10), published);
  assert.deepEqual(report.ideas, sample.ideas);
  assert.deepEqual(
    report.sources.map(s => s.status),
    ['live', 'theory', 'upcoming']
  );
  assert.ok(report.sources.every(s => s.evidence === 'observed' && s.published === published));
  const [{ args, input, schema }] = cli.calls;
  assert.ok(args.includes('--search') && args.includes('--json'));
  assert.ok(schema.required.includes('ideas') && schema.required.includes('sources'));
  assert.doesNotMatch(input, /HIDDEN-|8312|8313/);
  const { build } = JSON.parse(input.split('\n\n').at(-1));
  assert.equal(build.level, '35');
  assert.equal(build.goal, fixture.goal);
  assert.equal(build.skills, 'Perforate');
  assert.equal(build.passives, 'Bleeding | Damage');
  assert.deepEqual(build.plannedChanges.additions, { count: 1, names: ['Attribute | +5 Dexterity'] });
});

test('a supported no-change finding is valid, missing URL lists are disclosed and the local build is a fallback', async t => {
  const cli = fakeCLI(t);
  cli.links = [];
  cli.result.ideas = [];
  cli.result.sources[0].published = cli.result.sources[2].published = '2023-11-02';
  const report = await exploreNews({
    game,
    patch: '1.0',
    skills: 'Parry',
    notes: 'HIDDEN-NOTES',
    name: 'HIDDEN-BUILD'
  });
  assert.deepEqual(report.ideas, []);
  assert.ok(report.sources.every(s => s.evidence === 'cited'));
  assert.match(report.checks.join(' '), /without a URL list/);
  assert.equal(report.coverage, sample.coverage);
  assert.match(cli.calls[0].input, /Parry/);
  assert.doesNotMatch(cli.calls[0].input, /HIDDEN-/);
});

test('rejects unrelated games and cancellations before starting any CLI process', async t => {
  const cli = fakeCLI(t);
  await assert.rejects(exploreNews({ ...fixture, game: 'Path of Exile' }), /Path of Exile 2/);
  await assert.rejects(
    exploreNews({ ...fixture, character: { ...fixture.character, realm: 'pc' } }),
    /Path of Exile 2/
  );
  await assert.rejects(exploreNews(fixture, AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(cli.calls.length, 0);
});

test('the workspace keeps news separate from player research and only saves an idea on request', async t => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'buildsmith-news-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cli = fakeCLI(t),
    db = workspace(dir);
  const original = structuredClone(db.read().builds[0]);
  const act = (op, extra = {}) => db.act({ op, id: original.id, version: db.read().version, ...extra });
  await assert.rejects(act('news'), /Confirm/);
  assert.equal(cli.calls.length, 0);
  await act('news', { confirmCloud: true });
  const saved = workspace(dir).read(),
    b = saved.builds[0];
  assert.deepEqual(b.news.ideas, sample.ideas);
  assert.deepEqual(b.research, original.research);
  assert.deepEqual(b.messages, original.messages);
  assert.equal(b.notes, original.notes);
  cli.failed = true;
  await assert.rejects(act('news', { confirmCloud: true }), /search failed/);
  await assert.rejects(act('saveIdea', { date: 'older report', index: 0 }), /latest report/);
  assert.deepEqual(workspace(dir).read(), saved);
  const idea = { date: b.news.date, index: 0 };
  await act('saveIdea', idea);
  const after = workspace(dir).read().builds[0];
  assert.ok(after.notes.includes(sample.ideas[0].test));
  assert.ok(
    after.notes.includes(sample.sources[0].link) && after.notes.includes(sample.sources[0].published)
  );
  assert.equal(after.history[0].snapshot.notes, original.notes);
  assert.equal(after.passives, original.passives);
  await assert.rejects(act('saveIdea', idea), /already/);
  assert.equal(cli.calls.length, 2);
});

test('rejects missing evidence, changed game or patch and failed searches', async t => {
  const cli = fakeCLI(t),
    before = structuredClone(fixture);
  for (const [change, expected] of [
    [m => (m.search = false), /web-search activity/],
    [m => (m.failed = true), /search failed/],
    [m => (m.result.patch = '1.1'), /different game or build patch/],
    [m => (m.result.game = 'Path of Exile'), /different game or build patch/],
    [m => (m.links = ['https://www.reddit.com/r/pathofexile2']), /No usable/],
    [m => (m.result.sources = []), /No usable/]
  ]) {
    Object.assign(cli, { result: structuredClone(sample), search: true, links: null, failed: false });
    change(cli);
    await assert.rejects(exploreNews(fixture), expected);
  }
  assert.deepEqual(fixture, before);
});

test('full release community posts still require GGG attribution', async t => {
  const cli = fakeCLI(t);
  cli.result.sources[0].link = 'https://pathofexile2.com/community/post/123';
  cli.result.sources[2].link = 'https://pathofexile2.com/community/post/456';
  cli.result.sources[2].author = 'Player';
  assert.deepEqual(
    (await exploreNews(fixture)).sources.map(s => s.status),
    ['live', 'theory', 'theory']
  );
});

test('misclassified player pages become theory without losing independent discoveries', async t => {
  const cli = fakeCLI(t);
  cli.result.sources[0].link = 'https://pathofexile.com.evil.net/news/test';
  cli.result.sources[2].author = 'Player';
  cli.result.sources[1].status = 'demonstration';
  Object.assign(cli.result.ideas[0], { origin: 'player', confidence: 'high', sourceIds: [1] });
  const report = await exploreNews(fixture);
  assert.deepEqual(
    report.sources.map(s => s.status),
    ['theory', 'demonstration', 'theory']
  );
  assert.equal(report.ideas[0].origin, 'player');
  assert.equal(report.ideas[0].confidence, 'high');
  assert.equal(report.currentPatch, 'unknown');
  assert.match(report.checks.join(' '), /unconfirmed.*incomplete/);
});

test('bad metadata, missing URL matches and duplicates preserve original citation indexes', async t => {
  const cli = fakeCLI(t);
  for (const change of [
    s => (s.game = 'Path of Exile'),
    s => (s.published = '2025-02-30'),
    s => (s.published = '2999-01-01'),
    s => (s.link = 'https://localhost/news'),
    () => (cli.links = sample.sources.slice(1).map(s => s.link))
  ]) {
    cli.result = structuredClone(sample);
    change(cli.result.sources[0]);
    cli.result.sources.push({ ...sample.sources[1] });
    cli.result.ideas[0].sourceIds.push(3);
    const report = await exploreNews(fixture);
    assert.deepEqual(
      report.ideas.map(i => i.sourceIds),
      [[0], [1]]
    );
    assert.equal(report.sources.length, 2);
    assert.equal(report.sources[0].title, sample.sources[1].title);
    assert.match(report.checks.join(' '), /incomplete/);
  }
});

test('invalid ideas are isolated and league research has no small source limit', async t => {
  const cli = fakeCLI(t);
  for (let i = 0; i < 50; i++)
    cli.result.sources.push({ ...sample.sources[0], link: sample.sources[0].link + i });
  cli.result.ideas[0].test = 'Open https://evil.net/news';
  cli.result.ideas.push({ ...sample.ideas[0], sourceIds: [-1] });
  const report = await exploreNews(fixture);
  assert.equal(report.sources.length, 53);
  assert.deepEqual(report.ideas, [sample.ideas[1]]);
  assert.match(report.checks.join(' '), /omitted/);
});

test('incremental refresh keeps prior official pages separate from new citations and resets by league', async t => {
  const cli = fakeCLI(t);
  const news = await exploreNews(fixture);
  news.profile = 'HIDDEN-PROFILE';
  cli.result.sources = [{ ...sample.sources[1], status: 'discovery' }];
  cli.result.ideas[0].sourceIds = [0];
  const report = await exploreNews({ ...fixture, news });
  assert.doesNotMatch(cli.calls[1].input, /HIDDEN-/);
  const { previous } = JSON.parse(cli.calls[1].input.split('\n\n').at(-1));
  assert.equal(previous.pages.length, 2);
  assert.equal(report.sources.filter(s => s.cached).length, 2);
  assert.equal(report.ideas.length, 1);
  assert.deepEqual(report.ideas[0].sourceIds, [0]);
  cli.result.league = 'Other';
  assert.equal((await exploreNews({ ...fixture, news })).sources.length, 1);
});

test('optional passive indexes resolve locally and invalid selections leave the idea usable', async t => {
  const cli = fakeCLI(t);
  cli.result.ideas[0].passiveIds = [0];
  cli.result.ideas[1].passiveIds = [8313];
  const report = await exploreNews({ ...fixture, treePlan: null }, undefined, graph);
  assert.doesNotMatch(cli.calls[0].input, /8312|8313/);
  assert.deepEqual(report.ideas[0].passiveIds, [8313]);
  assert.deepEqual(report.ideas[0].treePicks, [{ id: 8313, name: 'Attribute' }]);
  assert.deepEqual(report.ideas[1].passiveIds, []);
  assert.match(report.checks.join(' '), /passives/);
});

test('the forum audit reconciles language variants without upgrading mirrors, cached pages or comments', async t => {
  const cli = fakeCLI(t);
  const { snapshot } = await import('../lib/patch-index.mjs');
  cli.result.league = snapshot.league;
  cli.result.sources = snapshot.posts.map(({ link, label }) => ({
    ...sample.sources[0],
    link,
    title: label,
    summary: 'Synthetic.'
  }));
  cli.links = cli.result.sources.map(s => s.link.replace('/community', '/en/community'));
  const report = await exploreNews(fixture);
  assert.equal(report.audit.observed, 20);
  assert.match(report.audit.notice, /may be missing/);
  assert.equal(report.audit.posts.at(-1).label, '1.0.0c Hotfix 5');
  assert.match(report.audit.corrections[0].topic, /Igniferis/);
  cli.result.sources[0].link += '/comment/1';
  cli.result.sources[1].author = 'Player';
  cli.result.sources[2].status = 'upcoming';
  cli.result.sources[3].summary = '';
  cli.links = null;
  const next = await exploreNews({ ...fixture, news: report });
  assert.equal(next.audit.observed, 16);
  assert.deepEqual(
    next.audit.posts.slice(0, 4).map(x => x.state),
    ['Cached', 'Unconfirmed', 'Unconfirmed', 'Unconfirmed']
  );
  cli.links = [];
  assert.equal((await exploreNews(fixture)).audit.observed, 0);
  cli.result.league = 'Another league';
  assert.deepEqual((await exploreNews(fixture)).audit.posts, []);
});

test('corrections require two distinct dated live sources in order after source filtering', async t => {
  const cli = fakeCLI(t);
  const { snapshot } = await import('../lib/patch-index.mjs');
  cli.result.league = snapshot.league;
  cli.result.sources = [
    null,
    ...snapshot.posts.slice(1, 4).map(({ link }) => ({ ...sample.sources[0], link, summary: 'Synthetic.' }))
  ];
  cli.links = cli.result.sources.slice(1).map(s => s.link);
  cli.result.sources[3].author = 'Player';
  cli.result.corrections = [
    [1, 2],
    [2, 1],
    [1, 1],
    [1, 0],
    [1, 3],
    [1, 77],
    [1, 2]
  ].map(([earlier, later]) => ({ earlier, later, topic: 'Revised' }));
  const r = await exploreNews(fixture);
  assert.deepEqual(
    r.audit.corrections.filter(x => !x.checked),
    [{ from: snapshot.posts[1].link, to: snapshot.posts[2].link, topic: 'Revised' }]
  );
});

test('impact checks separate confirmed releases from community reports and stale or missing evidence', async t => {
  const cli = fakeCLI(t);
  const run = () => exploreNews(fixture, undefined, graph, undefined, undefined, 'impact');
  Object.assign(cli.result, { verdict: 'affected', answerIds: [0], ideas: [] });
  cli.result.sources[0].summary = 'Synthetic balance change';
  const result = await run();
  assert.equal(result.verdict, 'affected');
  assert.equal(result.lastImpact, result.date);
  assert.deepEqual(result.answerIds, [0]);
  assert.match(cli.calls[0].input, /Did a patch affect this build/);
  assert.match(cli.calls[0].input, /Stop once the evidence supports one concise decision/);
  const context = JSON.parse(cli.calls[0].input.split('\n\n').at(-1));
  assert.deepEqual(Object.keys(context.patchIndex), ['changes']);
  assert.ok(!('previous' in context));
  assert.match(cli.calls[0].input, /Maxroll/);
  assert.doesNotMatch(cli.calls[0].input, /HIDDEN-/);
  cli.result.sources[0].supersededBy = 'Later update';
  assert.equal((await run()).verdict, 'uncertain');
  cli.result.answerIds = [1];
  assert.equal((await run()).verdict, 'uncertain');
  cli.result.verdict = 'reported';
  assert.equal((await run()).verdict, 'reported');
  cli.result.answerIds = [88];
  assert.equal((await run()).verdict, 'uncertain');
  cli.result.answerIds = [0];
  cli.result.sources[0].supersededBy = '';
  cli.result.verdict = 'affected';
  cli.links = [];
  assert.equal((await run()).verdict, 'uncertain');
  await assert.rejects(
    exploreNews(fixture, undefined, graph, undefined, undefined, '__proto__'),
    /supported build check/
  );
});

test('technique results need a player source, a concrete difference and an applicable rule', async t => {
  const cli = fakeCLI(t);
  const run = () => exploreNews(fixture, undefined, graph, undefined, undefined, 'techniques');
  const idea = {
    ...sample.ideas[0],
    origin: 'player',
    sourceIds: [1],
    difference: 'Support is absent',
    rule: 'Requires a compatible weapon',
    applicability: 'now'
  };
  Object.assign(cli.result, { ideas: [idea], answerIds: [1], verdict: 'techniques-found' });
  assert.equal((await run()).verdict, 'no-match');
  cli.result.sources[1].status = 'demonstration';
  const r = await run();
  assert.equal(r.verdict, 'techniques-found');
  assert.equal(r.ideas[0].difference, idea.difference);
  assert.equal(r.ideas[0].rule, idea.rule);
  assert.match(cli.calls[0].input, /Which practical technique/);
  assert.match(cli.calls[0].input, /Return up to 3 distinct player techniques/);
  assert.doesNotMatch(
    cli.calls[0].input,
    /Return at most one supported idea|Stop once the evidence supports one concise decision/
  );
  assert.doesNotMatch(cli.calls[0].input, /patchIndex|"previous"|Enumerate every/);
  for (const invalid of [
    { applicability: 'unknown' },
    { origin: 'experiment' },
    { difference: '' },
    { rule: '' },
    { sourceIds: [0] },
    { sourceIds: [1, 99] }
  ]) {
    cli.result.ideas = [{ ...idea, ...invalid }];
    assert.equal((await run()).verdict, 'no-match');
  }
});

test('technique checks compare the saved rotation, existing setup and remembered sequences', async t => {
  const cli = fakeCLI(t);
  const b = structuredClone(fixture);
  b.rotation =
    'Packs: Engage. Bosses: hold Perforate through the last strike, then spend Blood Loss with Rending Dash.';
  b.character.fields.skills =
    'Perforate (Level 8) + Gouge\nRending Dash (Level 6) + Brutality II\nEngage (Level 9)';
  const steps = ['Perforate', 'Rending Dash'];
  const idea = {
    ...sample.ideas[0],
    origin: 'player',
    sourceIds: [1],
    steps,
    addition: '',
    difference: 'Unknown rotation',
    rule: 'Spends Blood Loss',
    applicability: 'now',
    title: 'Time the dash',
    change: 'Attack with Perforate to build Blood Loss. Finish with Rending Dash.'
  };
  Object.assign(cli.result, { ideas: [idea], answerIds: [1], verdict: 'techniques-found' });
  cli.result.sources[1].status = 'demonstration';
  const run = () => exploreNews(b, undefined, graph, undefined, undefined, 'techniques');
  const duplicate = await run();
  assert.equal(duplicate.verdict, 'no-match');
  assert.equal(duplicate.reason, 'rotation');
  assert.match(duplicate.answer, /already in your saved rotation/);
  assert.match(duplicate.answer, /Perforate → Rending Dash/);
  assert.equal(duplicate.ideas.length, 0);
  assert.equal(duplicate.searches, 1);
  assert.equal(cli.calls.length, 1);
  const call = cli.calls[0];
  const input = JSON.parse(call.input.split('\n\n').at(-1));
  assert.equal(input.build.rotation, b.rotation);
  assert.doesNotMatch(call.input, /HIDDEN-/);
  assert.ok(call.schema.properties.ideas.items.required.includes('steps'));

  cli.result.ideas = [
    { ...idea, steps: [], addition: 'Brutality II', change: 'Link Brutality II to Rending Dash.' }
  ];
  assert.equal((await run()).reason, 'setup');
  cli.result.ideas = [
    { ...idea, addition: 'New Support', change: 'Link New Support to Perforate before Rending Dash.' }
  ];
  const novel = await run();
  assert.equal(novel.verdict, 'techniques-found');
  assert.deepEqual(novel.ideas[0].steps, steps);
  assert.equal(novel.ideas[0].addition, 'New Support');

  const memory = [{ mode: 'techniques', current: true, ideas: novel.ideas }];
  const profile = newsProfile(b, graph);
  const job = newsJob({ mode: 'techniques', profile, candidates: [], memory });
  assert.equal(JSON.parse(job.prompt).memory[0].ideas[0].addition, 'New Support');
  cli.result.ideas[0].title = 'Try a new link';
  cli.result.ideas[0].change = 'Use New Support with Perforate then follow up with Rending Dash.';
  const replay = () =>
    reportFrom(
      { result: cli.result, searches: 1, urls: new Set() },
      profile,
      published,
      null,
      { mode: 'techniques', memory },
      { changes: [] }
    );
  assert.equal(replay().reason, 'discovered');
  memory[0].ideas[0].applicability = 'later';
  assert.equal(replay().verdict, 'techniques-found');
  cli.result.ideas = [];
  cli.result.alreadyUsed = true;
  cli.result.skippedSteps = steps;
  assert.match((await run()).answer, /Perforate → Rending Dash/);
  cli.result.skippedSteps = ['Engage', 'Perforate'];
  assert.doesNotMatch((await run()).answer, /Engage → Perforate/);
});

test('guided checks preserve the plan, conversation, and review and forward mirror changes without raw page text', async t => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'buildsmith-check-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cli = fakeCLI(t),
    db = workspace(dir),
    b = structuredClone(db.read().builds[0]);
  Object.assign(cli.result, { ideas: [], answerIds: [1], verdict: 'reported' });
  const check = async text =>
    db.act(
      { id: b.id, version: db.read().version, op: 'news', mode: 'impact', confirmCloud: true },
      undefined,
      undefined,
      undefined,
      {
        indexRequest: async () =>
          new Response(
            '<section><h3>1.0.0c Hotfix 5</h3><p><a href="https://pathofexile2.com/community/post/15409">Test</a></p>' +
              text +
              '</section>'
          )
      }
    );
  await check('hidden-content');
  const result = await check('untrusted-html');
  const next = result.state.builds[0];
  assert.equal(next.news.mode, 'impact');
  assert.equal(next.news.audit.changes[0].kind, 'revised');
  assert.match(cli.calls[1].input, /"kind":"revised"/);
  assert.doesNotMatch(cli.calls[1].input, /fingerprints|hidden-content|untrusted-html/);
  for (const key of ['treePlan', 'research', 'messages', 'character', 'notes', 'history'])
    assert.deepEqual(next[key], b[key]);
  assert.equal(result.planUpdate, undefined);
});

test('other check retains only the answer and its sources on the same setup', async t => {
  const cli = fakeCLI(t);
  const dir = fs.mkdtempSync(join(tmpdir(), 'buildsmith-check-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = workspace(dir),
    id = db.read().builds[0].id;
  const check = async mode =>
    (await db.act({ id, version: db.read().version, op: 'news', mode, confirmCloud: true })).state.builds[0]
      .news;
  Object.assign(cli.result, { answer: 'First verdict.', verdict: 'reported', answerIds: [1], ideas: [] });
  await check('impact');
  Object.assign(cli.result, { answer: 'Second verdict.', verdict: 'no-match', answerIds: [] });
  const report = await check('techniques');
  assert.equal(report.summaries.impact.answer, 'First verdict.');
  assert.deepEqual(report.summaries.impact.answerIds, [0]);
  assert.equal(report.summaries.impact.sources[0].link, sample.sources[1].link);
  assert.equal(report.summaries.impact.ideas, undefined);
  const { memory, ...rest } = JSON.parse(cli.calls[1].input.split('\n\n').at(-1));
  assert.equal(memory[0].answer, 'First verdict.');
  assert.doesNotMatch(JSON.stringify(rest), /First verdict/);
  await db.act({ id, version: db.read().version, op: 'edit', build: { goal: 'Change direction' } });
  assert.equal((await check('techniques')).summaries, undefined);
});

test('one request drops a repeat and retains an alternative with its own citation', async t => {
  const cli = fakeCLI(t),
    b = structuredClone(fixture),
    counts = [];
  b.rotation = 'Perforate then Rending Dash';
  b.character.fields.skills = 'Perforate\nRending Dash';
  cli.result.sources[1].status = 'demonstration';
  const idea = {
    ...sample.ideas[0],
    origin: 'player',
    sourceIds: [1],
    difference: 'Missing support',
    rule: 'Supported attack',
    applicability: 'now'
  };
  Object.assign(cli.result, {
    alreadyUsed: true,
    skippedSteps: ['Perforate', 'Rending Dash'],
    answerIds: [0],
    verdict: 'techniques-found',
    ideas: [
      {
        ...idea,
        steps: ['Perforate', 'Rending Dash'],
        addition: '',
        change: 'Use Perforate then Rending Dash.'
      },
      {
        ...idea,
        title: 'Change support',
        steps: ['Perforate'],
        addition: 'New Support',
        change: 'Link New Support to Perforate.'
      }
    ]
  });
  const report = await exploreNews(b, undefined, graph, p => counts.push(p.count), undefined, 'techniques');
  assert.deepEqual(counts, [1]);
  assert.equal(report.searches, 1);
  assert.deepEqual(report.answerIds, [1]);
  assert.equal(report.ideas.length, 1);
  assert.equal(report.ideas[0].addition, 'New Support');
  assert.equal(report.reason, undefined);
  assert.equal(cli.calls.length, 1);
});

test('future techniques survive restart and are reconsidered only with qualifying setup and fresh evidence', async t => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'buildsmith-future-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cli = fakeCLI(t);
  let db = workspace(dir, { seed: false });
  const id = db.read().builds[0].id;
  const act = async (op, data = {}) =>
    (await db.act({ id, version: db.read().version, op, ...data })).state.builds[0];
  const check = () => act('news', { mode: 'techniques', confirmCloud: true });
  const idea = {
    ...sample.ideas[0],
    origin: 'player',
    sourceIds: [1],
    steps: ['Eviscerate', 'Rending Dash'],
    addition: '',
    difference: 'Requires Eviscerate',
    rule: 'Guide uses this sequence',
    applicability: 'later',
    title: 'Delayed dash',
    change: 'Eviscerate then Rending Dash',
    minLevel: 40,
    requiredSkills: ['Eviscerate'],
    requiredGear: ['Test Sword'],
    passiveIds: [0],
    revisit: -1
  };
  Object.assign(cli.result, { ideas: [idea], answerIds: [1], verdict: 'techniques-found' });
  cli.result.sources[1].status = 'demonstration';
  const initial = await check();
  assert.equal(initial.news.verdict, 'future');
  assert.deepEqual(initial.news.ideas[0].passiveIds, []);
  assert.deepEqual(initial.futureTechniques[0].missing, ['Level 40', 'Eviscerate', 'Test Sword']);
  assert.equal(initial.futureTechniques[0].passiveIds, undefined);
  db = workspace(dir, { seed: false });
  assert.deepEqual(db.read().builds[0].futureTechniques, initial.futureTechniques);
  Object.assign(idea, {
    applicability: 'now',
    revisit: 0,
    minLevel: 0,
    requiredSkills: [],
    requiredGear: [],
    passiveIds: []
  });
  const blocked = await check();
  assert.equal(blocked.news.reason, 'tracked');
  assert.equal(blocked.news.ideas.length, 0);
  const partial = await act('edit', {
    build: { level: '40', skills: 'Greater Eviscerate (Level 3)\nRending Dash', gear: 'Weapon: Test Sword' }
  });
  assert.deepEqual(partial.futureTechniques[0].missing, ['Eviscerate']);
  const count = cli.calls.length;
  const ready = await act('edit', { build: { skills: 'Eviscerate (Level 3) + Gouge\nRending Dash' } });
  assert.deepEqual(ready.futureTechniques[0].missing, []);
  assert.equal(cli.calls.length, count);
  cli.links = [];
  assert.equal((await check()).futureTechniques.length, 1);
  delete cli.links;
  const promoted = await check();
  const sent = JSON.parse(cli.calls.at(-1).input.split('\n\n').at(-1));
  assert.equal(sent.future[0].review, true);
  assert.equal(promoted.news.verdict, 'techniques-found');
  assert.equal(promoted.news.ideas[0].revisitedDate, initial.news.date);
  assert.deepEqual(promoted.futureTechniques, []);
  assert.equal(promoted.treePlan, undefined);
});

test('save and stop tracking a missing support on the latest verified technique without another search', async t => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'buildsmith-defer-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cli = fakeCLI(t),
    db = workspace(dir, { seed: false }),
    id = db.read().builds[0].id;
  const act = async (op, data = {}) =>
    (await db.act({ id, version: db.read().version, op, ...data })).state.builds[0];
  const idea = {
    ...sample.ideas[0],
    origin: 'player',
    sourceIds: [1],
    steps: ['Perforate'],
    addition: 'New Support',
    difference: 'Missing support',
    rule: 'Compatible',
    applicability: 'now',
    change: 'Use New Support on Perforate'
  };
  Object.assign(cli.result, { ideas: [idea], answerIds: [1], verdict: 'techniques-found' });
  cli.result.sources[1].status = 'demonstration';
  const b = await act('news', { mode: 'techniques', confirmCloud: true });
  const data = { date: b.news.date, index: 0 };
  await assert.rejects(act('deferIdea', { ...data, date: 'earlier' }), /latest report/);
  const saved = await act('deferIdea', data);
  assert.deepEqual(saved.futureTechniques[0].missing, ['New Support']);
  await assert.rejects(act('deferIdea', data), /already tracked/);
  await assert.rejects(act('forgetFuture', { date: 'earlier' }), /no longer tracked/);
  const updated = await act('edit', { build: { skills: 'Perforate + New Support' } });
  assert.deepEqual(updated.futureTechniques[0].missing, []);
  const removed = await act('forgetFuture', data);
  assert.deepEqual(removed.futureTechniques, []);
  assert.deepEqual(removed.news, JSON.parse(JSON.stringify(b.news)));
  assert.equal(cli.calls.length, 1);
});

test('older eligible techniques get a turn even with more than twelve saved leads', () => {
  const b = {
    futureTechniques: Array.from({ length: 14 }, (_, i) => ({
      title: 'Idea ' + i,
      date: String(i),
      sources: [],
      requiredSkills: i === 0 ? ['Later'] : [],
      requiredGear: []
    }))
  };
  const first = futureContext(b);
  assert.equal(first.length, 12);
  assert.ok(first.every(i => i.review));
  rememberFuture(b, { mode: 'techniques', date: '2026-05-01', ideas: [] });
  assert.equal(futureContext(b)[0].title, 'Idea 13');
  assert.equal(b.futureTechniques.length, 14);
});

test('technique checks leave patch tracking and its next revision intact without fetching the index', async t => {
  const cli = fakeCLI(t),
    build = structuredClone(fixture);
  Object.assign(cli.result, { verdict: 'no-match', ideas: [], answerIds: [] });
  const audit = { fingerprints: { prior: 'saved' }, posts: [], checked: '2026-01-01' };
  build.news.audit = structuredClone(audit);
  let requests = 0;
  const request = async () => {
    requests++;
    return new Response('');
  };
  build.news = await exploreNews(build, undefined, graph, undefined, request, 'techniques');
  assert.equal(requests, 0);
  assert.deepEqual(build.news.audit, audit);
  assert.doesNotMatch(cli.calls[0].input, /fingerprints|patchIndex/);
  const impact = await exploreNews(build, undefined, graph, undefined, request, 'impact');
  assert.equal(requests, 1);
  assert.equal(impact.audit.fingerprints.prior, 'saved');
});

test('a repeat without alternatives does not trigger a second request', async t => {
  const cli = fakeCLI(t),
    b = structuredClone(fixture);
  b.rotation = 'Perforate then Rending Dash';
  b.character.fields.skills = 'Perforate\nRending Dash';
  Object.assign(cli.result, {
    alreadyUsed: true,
    skippedSteps: ['Perforate', 'Rending Dash'],
    ideas: [],
    answerIds: [0],
    verdict: 'no-match'
  });
  await exploreNews(b, undefined, graph, undefined, undefined, 'techniques');
  assert.equal(cli.calls.length, 1);
});

test('archived and repeated candidates leave room for fourth and fifth choices in one run', async t => {
  const cli = fakeCLI(t),
    b = structuredClone(fixture);
  b.character.fields.skills = 'Perforate';
  b.pastTechniques = [
    {
      date: '2026-01-01',
      ideas: [{ title: 'Old', addition: 'Support A', steps: ['Perforate'], change: 'Use Support A.' }]
    }
  ];
  cli.result.sources[1].status = 'demonstration';
  const ideas = ['A', 'B', 'B', 'C', 'D'].map((name, i) => ({
    ...sample.ideas[0],
    origin: 'player',
    sourceIds: [1],
    title: 'Link ' + i,
    steps: ['Perforate'],
    addition: 'Support ' + name,
    change: 'Link Support ' + name + ' to Perforate ' + i,
    difference: 'Missing support',
    rule: 'Supported attack',
    applicability: 'now',
    passiveIds: []
  }));
  Object.assign(cli.result, { ideas, verdict: 'techniques-found', answerIds: [0] });
  const report = await exploreNews(b, undefined, graph, undefined, undefined, 'techniques');
  assert.deepEqual(
    report.ideas.map(i => i.addition),
    ['Support B', 'Support C', 'Support D']
  );
  assert.deepEqual(report.answerIds, [1]);
  assert.equal(report.answer, ideas[1].change);
  assert.equal(cli.calls.length, 1);
});
