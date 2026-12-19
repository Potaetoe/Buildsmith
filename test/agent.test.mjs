import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { join } from 'node:path';
import { runCodex } from '../lib/agent.mjs';
import { researchJob } from '../lib/research.mjs';

const answer = {answer:'Test'};
function run(gear='', signal=new AbortController().signal) {
  const job=researchJob({build:{gear}});
  return runCodex(job.prompt,signal,job.system,job.schema);
}

function fakeCodex(t, { code = 0, diagnostic = '', onInput } = {}) {
  const call = {};
  t.mock.method(fs, 'statSync', () => ({ isFile: () => true }));
  t.mock.method(childProcess, 'spawn', (exe, args, opts) => {
    Object.assign(call, { exe, args, opts, input: '', schema: JSON.parse(fs.readFileSync(join(opts.cwd, 'reply.json'))) });
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin.setEncoding('utf8').on('data', str => { call.input += str; });
    child.stdin.once('end', () => {
      onInput?.();
      child.stdout.end(JSON.stringify(answer));
      child.stderr.end(diagnostic);
      child.emit('close', code);
    });
    return child;
  });
  return call;
}

test('Codex passes untrusted input on stdin, uses a temporary schema and removes its directory', async t => {
  const call = fakeCodex(t);
  const request = '$(echo untrusted) & "quoted"';
  assert.deepEqual(JSON.parse(await run(request)), answer);
  assert.equal(call.opts.shell, false);
  assert.ok(call.args.includes('read-only') && call.args.includes('--ephemeral') && call.args.includes('--ignore-user-config'));
  assert.ok(!call.args.join(' ').includes('untrusted'));
  assert.equal(JSON.parse(call.input.split('\n\n').at(-1)).build.gear, request);
  assert.ok(call.schema.properties.changes.required.includes('rotation'));
  assert.ok(!fs.existsSync(call.opts.cwd));
});

test('Codex errors do not expose CLI diagnostics or leave the schema behind', async t => {
  const call = fakeCodex(t, { code: 1, diagnostic: '401 sign in now - secret prompt' });
  await assert.rejects(run(), e => /login/.test(e.message) && !e.message.includes('secret'));
  assert.ok(!fs.existsSync(call.opts.cwd));
});

test('cancelling in flight discards model results and removes the temporary schema', async t => {
  const controller = new AbortController();
  const call = fakeCodex(t, { onInput: () => controller.abort() });
  await assert.rejects(run('',controller.signal), { name: 'AbortError' });
  assert.equal(call.opts.signal.aborted, true);
  assert.ok(!fs.existsSync(call.opts.cwd));
});
