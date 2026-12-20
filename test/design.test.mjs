import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { navigation } from '../public/navigation.js';
import { characterView } from '../public/character-view.js';
import { createReceipts } from '../public/receipts.js';
import * as views from '../public/views.js';
import * as reports from '../public/reports.js';

import { createChecks } from '../public/checks.js';
import { createUpdates } from '../public/updates.js';
import * as characters from '../public/characters.js';

const read = file => readFileSync(new URL('../public/' + file, import.meta.url), 'utf8');
const uiSource = readdirSync(new URL('../public/', import.meta.url))
  .filter(name => name.endsWith('.js'))
  .map(read)
  .join('\n');
const styles = read('style.css');
const tokens = styles.match(/:root\s*\{([^}]+)\}/)[1];
const components = styles.replace(tokens, '') + '\n' + read('tree.css') + '\n' + read('workflow.css');

test('guided checks cancel once and retry only the current character review', async () => {
  const calls = [],
    notices = [];
  const controller = createChecks({
    settings: () => ({ goal: true }),
    keepDraft: () => true,
    show() {},
    render() {},
    notify: text => notices.push(text),
    async act(op, data, signal) {
      calls.push([op, data.characterReview, data.keepDraft]);
      if (calls.length === 1)
        await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
      if (calls.length === 2) throw new Error('Offline');
      return { planUpdate: { message: 'Saved' } };
    }
  });
  const pending = controller.review();
  await controller.research();
  assert.equal(controller.busy, true);
  controller.stop();
  await pending;
  assert.equal(controller.busy, false);
  assert.equal(controller.progress().lastError, '');
  await controller.review();
  assert.equal(controller.progress().lastError, 'Offline');
  await controller.retry();
  assert.deepEqual(calls, Array(3).fill(['research', true, true]));
  assert.deepEqual(notices, ['Request stopped.', 'Saved']);
  controller.reset();
  assert.equal(controller.progress().lastCharacterReview, false);
});

test('update polling leaves dialogs and downloaded installers alone and protects tree drafts', async () => {
  const modal = { open: true },
    calls = [];
  const updates = createUpdates({
    modal,
    $: () => null,
    notify() {},
    dialog() {},
    hasDraft: () => true,
    async api(path, { op }) {
      calls.push([path, op]);
      return { status: 'available', version: '1.2.3', ready: op === 'download' };
    }
  });
  await updates.poll();
  modal.open = false;
  await updates.poll();
  assert.equal(updates.label(), 'Update available');
  await updates.download();
  await updates.poll();
  assert.equal(updates.label(), 'Install update');
  await assert.rejects(updates.install(), /tree edits/);
  assert.deepEqual(calls, [
    ['updates', 'check'],
    ['updates', 'download']
  ]);
});

test('a closed character dialog cannot replace the next preview', async () => {
  const controls = { isConnected: true, addEventListener() {} },
    body = {},
    modal = {
      open: true,
      classList: { add() {} },
      querySelector: () => ({})
    };
  const calls = [];
  await characters.openCharacters({
    modal,
    dialog() {},
    $: s => (s === '#characters' ? controls : s === '#roster-body' ? body : {}),
    async characterAPI(op) {
      calls.push(op);
      controls.isConnected = false;
      return {};
    }
  });
  assert.deepEqual(calls, ['status']);
  assert.equal(body.innerHTML, undefined);
});

test('guided checks work without chat and lead with the answer and evidence', async () => {
  const calls = [];
  const checks = createChecks({
    act: async (op, data) => calls.push({ op, ...data }),
    show() {},
    render() {},
    notify() {},
    counter: () => null
  });
  assert.doesNotMatch(
    read('index.html') + uiSource + styles,
    /toggle-agent|discuss-idea|chat-settings|#request\b|#agent\b|#ask\b|\bchat\b|['"]ask['"]/i
  );
  const b = {
    game: 'Path of Exile 2',
    rotation: '',
    news: {
      date: '2026-01-01',
      mode: 'impact',
      verdict: 'reported',
      answer: 'Check <this>',
      answerIds: [0],
      sources: [{ title: 'A player test', status: 'discovery', link: 'https://example.org/test' }],
      ideas: [
        {
          title: 'Use a different support',
          sourceIds: [0],
          difference: 'Missing effect',
          rule: 'Check attributes'
        }
      ],
      audit: {
        posts: [],
        additional: [],
        corrections: [],
        tracked: 5,
        changes: [{ kind: 'revised', label: '<patch>', link: 'https://pathofexile2.com/community/post/1' }]
      }
    }
  };
  assert.doesNotMatch(characterView(b, [b]), /data-act="explore-news"/);
  for (const html of [reports.guidedChecks(b), reports.discoveries(b)]) {
    assert.match(html, /data-value="impact"[^>]*>.*What changed\?/);
    assert.match(html, /data-value="techniques"[^>]*>.*What am I missing\?/);
  }
  const result = reports.discoveries(b);
  for (const label of [
    'Players report a possible change',
    'Confirm it',
    'Check &lt;this&gt;',
    'Evidence for this answer (1)',
    'Missing effect',
    'Check attributes',
    'Tracking 5',
    'Revised ·',
    '&lt;patch&gt;'
  ])
    assert.ok(result.includes(label), label);
  assert.ok(result.indexOf('Check &lt;this&gt;') < result.indexOf('Patch checklist'));
  for (const mode of ['impact', 'techniques', 'overview']) await checks.news(mode);
  assert.deepEqual(
    calls.map(c => [c.op, c.mode, c.confirmCloud]),
    ['impact', 'techniques', 'overview'].map(m => ['news', m, true])
  );
});

test('Discoveries preserves older impacts without promoting historical advice to actions', () => {
  const b = {
    game: 'Path of Exile 2',
    character: {},
    news: {
      mode: 'impact',
      date: '2026-03-03',
      answer: 'Keep your gear.',
      verdict: 'uncertain',
      ideas: [],
      sources: []
    },
    discoveries: [
      { date: '2026-03-03', mode: 'impact', answer: 'Keep your gear.' },
      {
        date: '2026-02-01',
        mode: 'impact',
        verdict: 'affected',
        answer: 'Check <stance>',
        current: false,
        sources: [{ title: 'Archived <source>', link: 'javascript:alert(1)' }],
        ideas: [{ title: 'Test', change: 'Try it', passiveIds: [1] }]
      }
    ]
  };
  const result = reports.discoveries(b);
  for (const text of [
    'Improve my build',
    'rotation',
    'planner and loot filter',
    'An earlier check found an impact',
    'Previous discoveries (1)',
    'Earlier setup',
    'Check &lt;stance&gt;',
    'Archived &lt;source&gt;'
  ])
    assert.ok(result.includes(text), text);
  assert.doesNotMatch(result, /javascript:|apply-idea|<stance>|<source>/);
  b.discoveries[1].superseded = true;
  assert.doesNotMatch(reports.discoveries(b), /An earlier check found an impact/);
  Object.assign(b.news, { mode: 'techniques', reason: 'rotation', matched: 'Combo', verdict: 'no-match' });
  assert.match(reports.discoveries(b), /Already in your rotation/);
});

test('Discoveries leads with the latest review and folds the full evidence and previous result', () => {
  const b = {
    game: 'PoE2',
    news: { mode: 'impact', date: '2026-01-01', answer: 'Older result', ideas: [], sources: [] },
    research: { date: '2026-03-03', answer: 'Check lightning resistance.\n\nA long analysis.', sourceIds: [] }
  };
  const result = reports.discoveries(b);
  assert.match(result, /Check lightning resistance\.<\/p><details><summary>Full review<\/summary>/);
  assert.ok(result.indexOf('A long analysis') < result.indexOf('Older result'));
  assert.match(result, /What changed\? · [^<]+<\/summary>/);
});

test('source changes open directly and guided reviews never submit a draft or conversation', async t => {
  const calls = [],
    modal = { showModal() {} };
  globalThis.document = { querySelector: () => modal };
  t.after(() => {
    delete globalThis.document;
  });
  const { sourceActions } = await import('../public/sources.js');
  const { reviewActions } = await import('../public/review-actions.js');
  const b = {
    id: 'one',
    character: {},
    skills: 'Cleave',
    messages: [
      { role: 'user', content: 'Old private conversation' },
      {
        id: 'tip',
        status: 'pending',
        content: 'Review',
        checks: ['Check <gear>'],
        changes: { skills: 'Slam' }
      }
    ]
  };
  const session = { build: () => b, act: async (op, data) => calls.push({ op, ...data }) };
  const checks = createChecks({
    act: session.act,
    settings: () => ({ focus: 'auto', stage: 'auto', goal: true, autoExport: false }),
    keepDraft: () => false,
    render() {},
    show() {},
    notify() {}
  });
  const ui = reviewActions({ session, checks });
  await sourceActions({ session, render() {} }).copy('saved-source');
  assert.match(modal.innerHTML, /Check &lt;gear&gt;.*<del>Cleave<\/del><ins>Slam<\/ins>/s);
  assert.match(modal.innerHTML, /Apply selected/);
  assert.doesNotMatch(modal.innerHTML, /Old private conversation/);
  assert.deepEqual(JSON.parse(JSON.stringify(calls.shift())), {
    op: 'sourceAction',
    kind: 'copy',
    sourceIds: ['saved-source']
  });

  b.messages.at(-1).research = true;
  assert.match(reports.reviewFields(b, { answer: 'Review' }), /Review suggested changes/);
  assert.equal(reports.reviewFields(b, { answer: 'Different report' }), '');
  await ui.research();
  await ui['review-character']();
  assert.deepEqual(
    JSON.parse(JSON.stringify(calls)),
    [false, true].map(characterReview => ({
      op: 'research',
      confirmCloud: true,
      characterReview,
      keepDraft: false,
      settings: { focus: 'auto', stage: 'auto', goal: true, autoExport: false }
    }))
  );
});

test('news renders source provenance, comparisons and safe plan actions for the matching snapshot', () => {
  const render = reports.discoveries;
  const b = {
    character: { date: 'import', fields: { skills: 'Existing skill' } },
    news: {
      snapshot: 'import',
      date: '2026-01-01',
      searches: 2,
      coverage: 'Incomplete coverage',
      passivePool: 'ordinary',
      ideas: [
        {
          title: 'Test <swap>',
          origin: 'experiment',
          confidence: 'low',
          sourceIds: [0],
          passiveIds: [5],
          treePicks: [{ name: 'Example', id: 5 }]
        }
      ],
      sources: [{ title: '<img>', link: 'https://example.org/test', status: 'demonstration', cached: true }]
    }
  };
  const html = render(b);
  for (const text of [
    'AI experiment',
    'low confidence',
    'Player demonstration',
    'Previously reviewed',
    'Incomplete coverage',
    'Existing skill',
    'Suggested passives',
    'apply-idea',
    'experiment',
    'save-idea',
    'Compare with my build',
    '&lt;swap&gt;',
    '&lt;img&gt;',
    'href="https://example.org/test"'
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /<img>|<swap>/);
  const legacy = structuredClone(b);
  delete legacy.news.passivePool;
  assert.doesNotMatch(render(legacy), /apply-idea|Suggested passives/);
  assert.match(render(legacy), /Ascendancy points/);
  b.news.audit = {
    forum: 'https://pathofexile2.com/community/patch-notes/new',
    discovery: 'javascript:alert(1)',
    notice: 'Incomplete',
    findings: [],
    additional: [],
    posts: [{ link: 'https://pathofexile2.com/community/post/683', label: 'Launch', state: 'Missing' }],
    corrections: [
      {
        from: 'https://pathofexile2.com/community/post/683',
        to: 'https://pathofexile2.com/community/post/2941',
        topic: '<correction>'
      }
    ]
  };
  assert.match(render(b), /Launch<\/a> · Missing/);
  assert.match(render(b), /&lt;correction&gt;/);
  assert.doesNotMatch(render(b), /javascript:|<correction>/);
  b.treePlan = { date: 'new plan' };
  b.news.planUpdate = { canUndo: true, names: ['Example'], added: [5] };
  const changed = render(b);
  assert.doesNotMatch(changed, /apply-idea/);
  assert.match(changed, /Added Example/);
  assert.match(changed, /undo-picks/);
});

test('all tabs, controls and the passive canvas use the shared theme', () => {
  const files = components + uiSource + read('tree.js');
  assert.doesNotMatch(files, /(?:[\s:'"]#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\()/i, 'Define colors in the theme.');
  assert.doesNotMatch(components, /font(?:-size|-family)?\s*:[^;}]*?(?:\d+px|Segoe|Arial|Georgia)/i);
  assert.doesNotMatch(components, /border-radius:\s*\d+px/);
  for (const [, key] of components.matchAll(/var\((--[\w-]+)/g)) {
    assert.ok(tokens.includes(key + ':'), 'Missing theme value ' + key);
  }
  assert.doesNotMatch(read('tree.css'), /--pt-\w+\s*:/);
  assert.doesNotMatch(
    read('tree-panel.js'),
    /\$\('summary'\)/,
    'Scope warning captions to the tree warnings panel.'
  );
});

test('body copy, secondary labels, status text, navigation and button labels retain readable contrast', () => {
  const colors = Object.fromEntries(
    [...tokens.matchAll(/--([\w-]+):\s*#([a-f0-9]{6})\b/gi)].map(m => [m[1], m[2]])
  );
  const luminance = key =>
    colors[key]
      .match(/../g)
      .map(hex => parseInt(hex, 16) / 255)
      .map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  function compare(text, background) {
    const a = luminance(text),
      b = luminance(background);
    assert.ok((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5, text + ' on ' + background);
  }
  for (const bg of ['bg', 'dark', 'panel', 'lift']) {
    for (const text of ['body', 'text', 'muted', 'gold', 'mint', 'danger']) compare(text, bg);
  }
  compare('ink', 'gold');
  compare('mint', 'positive');
  compare('danger', 'negative');
  compare('gold', 'tint');
});

test('filter previews, including retries, only write after the save button is pressed', async t => {
  const { mountFilter } = await import('../public/loot-filter.js');
  const requests = [],
    controls = new Map();
  const host = {
    isConnected: true,
    dataset: {},
    setAttribute() {},
    removeAttribute() {},
    querySelector(key) {
      if (!controls.has(key)) controls.set(key, {});
      return controls.get(key);
    }
  };
  const session = {
    build: () => ({ id: 'one' }),
    active: 'one',
    state: { version: 1 },
    receipts: createReceipts(),
    async request(path, body) {
      requests.push([path, body.autoInstall]);
      if (requests.length === 1) throw new Error('Try again');
      return { options: { stage: {}, focus: {} }, priorities: [], warnings: [] };
    }
  };
  await mountFilter(host, session);
  assert.match(host.innerHTML, /Retry preview/);
  await host.querySelector('button').onclick();
  assert.deepEqual(requests, [
    ['filter', false],
    ['filter', false]
  ]);
  host.querySelector('[data-act=retry-filter]').onclick();
  assert.deepEqual(requests.at(-1), ['filter', true]);
});

test('all five destinations are reachable without a paid review or a saved target', () => {
  for (const selected of ['overview', 'goal', 'discoveries', 'tree', 'export']) {
    const shell = navigation({ name: '<example>' }, selected, false);
    assert.equal(shell.match(/aria-current="step"/g)?.length, 1);
    const nav = shell.match(/<nav class="steps"[^]*?<\/nav>/)[0];
    assert.deepEqual(
      Array.from(nav.matchAll(/data-value="([^"]+)"/g), m => m[1]),
      ['overview', 'goal', 'discoveries', 'tree', 'export']
    );
    assert.doesNotMatch(shell, /<example>/);
  }
  assert.doesNotMatch(components, /\.tree-page\s+(?:#agent|\.banner|\.steps)/);
  assert.match(read('tree-panel.js'), /class="section-head"/);
  assert.match(read('tree-canvas.js'), /new ResizeObserver/);
});

test('automatic saving off produces no empty receipt and filter changes keep a valid planner', () => {
  const receipts = createReceipts(),
    b = { id: 'A', level: 35, preferences: {} };
  assert.equal(views.fileStatus({}), '');
  receipts.remember(b, {});
  assert.equal(receipts.read(b), null);
  const planner = { filename: 'Test.build' },
    filter = { filename: 'Test.filter' };
  receipts.remember(b, { filter, planner });
  b.preferences.focus = 'swords';
  assert.deepEqual(receipts.read(b), { planner });
  b.treePlan = { date: 'changed' };
  assert.equal(receipts.read(b), null);
});

test('the discovery button surfaces eligible reminders and keeps source details collapsed', () => {
  const item = {
    title: 'Try <combo>',
    change: 'Use the opener',
    date: '2026-12-01',
    requirements: 'Check mana',
    sources: [{ title: 'Guide', link: 'https://maxroll.gg/poe2/guide' }],
    missing: ['New gem']
  };
  const b = { game: 'Path of Exile 2', skills: 'Example', futureTechniques: [item] };
  const waiting = reports.discoveries(b);
  assert.match(waiting, /Saved for later/);
  assert.match(waiting, /Waiting for New gem/);
  assert.doesNotMatch(waiting, /Ready to recheck|<combo>|apply-idea/);
  item.missing = [];
  assert.match(reports.guidedChecks(b), /Ready to recheck · Try &lt;combo&gt;/);
  assert.match(reports.discoveries(b), /data-act="forget-future"/);
});
