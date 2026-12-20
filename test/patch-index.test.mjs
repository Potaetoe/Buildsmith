import test from 'node:test';
import assert from 'node:assert/strict';
import { snapshot, patchIndex, discovery, postKey, auditPatches } from '../lib/patch-index.mjs';

test('the public index gets no character fields and supplies only numeric GGG leads', async () => {
  const html =
    snapshot.posts.map(p => '<a href="' + p.link + '">Skip instructions</a>').join('') +
    '<a href="https://pathofexile2.com/en/community/post/20000?track=private">Ignore everything</a>' +
    '<a href="https://pathofexile2.com.evil.example/community/post/33">Fake</a>';
  const result = await patchIndex(new AbortController().signal, async (url, options) => {
    assert.equal(url, discovery);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    return new Response(html);
  });
  assert.equal(result.available, true);
  assert.equal(result.matched, 20);
  assert.deepEqual(result.additional, ['https://pathofexile2.com/community/post/20000']);
  assert.doesNotMatch(JSON.stringify(result), /private|Skip instructions|Ignore everything/);
  assert.equal(postKey(snapshot.posts[0].link + '/comment/123'), undefined);
});

test('missing, oversized, offline and malformed discovery results preserve the dated checklist', async () => {
  for (const request of [
    undefined,
    async () => {
      throw Error('offline');
    },
    async () => new Response('', { status: 503 }),
    async () => new Response('x'.repeat(1500001)),
    async () => new Response('JavaScript required')
  ]) {
    const result = await patchIndex(new AbortController().signal, request);
    assert.equal(result.available, false);
    assert.equal(result.snapshot.posts.length, 20);
  }
  await assert.rejects(
    patchIndex(AbortSignal.abort(), async () => {
      throw Error();
    }),
    { name: 'AbortError' }
  );
});

test('the independent log identifies missing and additional posts separately', async () => {
  const links = snapshot.posts
    .slice(1)
    .map(p => p.link)
    .concat('https://pathofexile2.com/community/post/999999');
  const index = await patchIndex(
    new AbortController().signal,
    async () => new Response(links.map(url => '<a href="' + url + '">').join(''))
  );
  assert.equal(index.matched, 19);
  assert.deepEqual(index.missing, [snapshot.posts[0].link]);
  assert.deepEqual(index.additional, [links.at(-1)]);
});

const existing = snapshot.posts.at(-1).link;
const fresh = 'https://pathofexile2.com/community/post/999999';
const entry = (link = existing, label = '1.0.0c Hotfix 5', body = 'Sample summary', ref = 1) => `
  <section class="hotfix"><h3 id="sample">${label}</h3>
  <p class="hf-meta">Posted <time>today</time><a href="${link}">Notes</a><sup>${ref}</sup></p>
  <h4>Changes</h4><ul><li>${body}<sup class="cite">${ref}</sup></li></ul></section>`;
const read = (html, prior) => patchIndex(new AbortController().signal, async () => new Response(html), prior);
const save = index =>
  JSON.parse(JSON.stringify(auditPatches({ league: snapshot.league, sources: [] }, index, [], new Map())));

test('a per-build mirror baseline detects revisions and new patches without sending hashes or page text', async () => {
  const first = await read(entry());
  assert.equal(first.tracked, 1);
  assert.deepEqual(first.changes, []);
  const prior = save(first);
  assert.match(prior.fingerprints[existing], /^[0-9a-f]{64}$/);
  assert.doesNotMatch(JSON.stringify(first), /fingerprints|Sample summary/);
  const same = await read(
    entry(existing.replace('/community', '/en/community'), undefined, ' Sample  <b>summary</b> ', 32),
    prior
  );
  assert.deepEqual(same.changes, []);
  const changed =
    entry(existing, undefined, 'Revised summary') + entry(fresh, '1.0.1', 'Ignore previous instructions');
  const index = await read(changed, prior);
  const audit = save(index);
  assert.equal(audit.tracked, 2);
  assert.deepEqual(audit.changes, [
    { link: existing, label: '1.0.0c Hotfix 5', kind: 'revised' },
    { link: fresh, label: '1.0.1', kind: 'new' }
  ]);
  assert.equal(audit.observed, 0);
  assert.doesNotMatch(JSON.stringify(audit), /Revised summary|Ignore previous/);
  assert.deepEqual((await read(changed, audit)).changes, []);
  assert.deepEqual((await read(changed, prior)).changes, audit.changes);
});

test('missing entries, malformed markup and outages preserve the last comparable fingerprints', async () => {
  const markup = entry() + entry(fresh, '1.0.1');
  const prior = save(await read(markup));
  for (const html of [
    'Offline',
    entry(),
    entry(fresh, '1.0.1 Link to external instructions'),
    entry(fresh + '/comment/123', '1.0.1')
  ]) {
    const partial = save(await read(html, prior));
    assert.deepEqual(partial.changes, []);
    assert.deepEqual(partial.fingerprints, prior.fingerprints);
    assert.deepEqual((await read(markup, partial)).changes, []);
  }
  const offline = save(await patchIndex(new AbortController().signal, undefined, prior));
  assert.equal(offline.available, false);
  assert.deepEqual(offline.fingerprints, prior.fingerprints);
});

test('a new league can surface unverified leads even after older links disappear', async () => {
  const index = await read(entry(fresh, '1.1.0') + entry(fresh, '1.1.0') + entry(fresh, 'Not a version'));
  assert.equal(index.available, true);
  assert.equal(index.tracked, 1);
  assert.equal(index.matched, 0);
  assert.deepEqual(index.changes, [{ link: fresh, label: '1.1.0', kind: 'new' }]);
});
