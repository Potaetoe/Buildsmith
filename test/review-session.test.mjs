import assert from 'node:assert/strict';
import test from 'node:test';
import { createReviewSession } from '../lib/review-session.mjs';

test('the current check owns its progress until cancellation, including during local actions', async () => {
  const requests = [];
  let started = Promise.withResolvers();
  const db = {
    act(data, signal, capture, snapshot, context) {
      if (data.op === 'edit') return { id: 'edit' };
      const pending = Promise.withResolvers();
      signal.addEventListener('abort', () => pending.reject(signal.reason), { once: true });
      requests.push({ ...pending, progress: context.progress });
      started.resolve();
      return pending.promise;
    }
  };
  const session = createReviewSession({ db });
  const ctrl = new AbortController();
  const run = signal => session.run({ op: 'research', confirmCloud: true }, signal);
  const first = run(ctrl.signal);
  await started.promise;
  requests[0].progress({ count: 2, channels: ['guides'] });
  assert.deepEqual(await session.run({ op: 'edit' }, ctrl.signal), { id: 'edit' });
  assert.equal(session.busy, true);
  assert.equal(session.progress.count, 2);
  for (const op of ['news', 'research', 'restoreBackup']) {
    await assert.rejects(session.run({ op }, ctrl.signal), { status: 409 });
  }
  assert.equal(requests.length, 1);

  ctrl.abort();
  await assert.rejects(first, { name: 'AbortError' });
  assert.equal(session.busy, false);
  assert.deepEqual(session.progress, { count: 0, channels: [] });

  started = Promise.withResolvers();
  const second = run(new AbortController().signal);
  await started.promise;
  requests[1].progress({ count: 1, channels: ['patches'] });
  requests[0].progress({ count: 10, channels: ['old'] });
  assert.deepEqual(session.progress, { count: 1, channels: ['patches'] });
  requests[1].resolve({ id: 'retry' });
  assert.deepEqual(await second, { id: 'retry' });
  assert.equal(session.busy, false);
  assert.equal(session.progress.count, 0);
});

test('a cancelled PoB2 check cannot start a comparison, save a review or write files', async () => {
  const ctrl = new AbortController();
  const session = createReviewSession({
    roster: { checkSave: () => ctrl.abort() },
    compare: () => assert.fail('Unexpected comparison'),
    files: { exportSaved: () => assert.fail('Unexpected export') },
    db: {
      read: () => ({ builds: [{ id: 'fixture', character: { source: 'pob' } }] }),
      act: () => assert.fail('Unexpected write')
    }
  });
  await assert.rejects(
    session.run(
      {
        id: 'fixture',
        op: 'research',
        characterReview: true,
        confirmCloud: true
      },
      ctrl.signal
    ),
    { name: 'AbortError' }
  );
  assert.equal(session.busy, false);
  assert.equal(session.progress.count, 0);
});
