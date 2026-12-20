import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { join } from 'node:path';
import { runCodex } from '../lib/agent.mjs';
import { researchJob } from '../lib/research-job.mjs';

const answer = { answer: 'Test' };
function run(gear = '', signal = new AbortController().signal) {
  const job = researchJob({ build: { gear } });
  let output = '';
  return runCodex(job, signal, chunk => {
    output += chunk;
  }).then(() => output);
}

function fakeCodex(t, { code = 0, diagnostic = '', onInput, output = JSON.stringify(answer) } = {}) {
  const call = {};
  t.mock.method(fs, 'statSync', () => ({ isFile: () => true }));
  t.mock.method(childProcess, 'spawn', (exe, args, opts) => {
    Object.assign(call, {
      exe,
      args,
      opts,
      input: '',
      schema: JSON.parse(fs.readFileSync(join(opts.cwd, 'reply.json')))
    });
    const child = new EventEmitter();
    child.kill = signal => {
      call.killed = signal;
    };
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin.setEncoding('utf8').on('data', str => {
      call.input += str;
    });
    child.stdin.once('end', () => {
      onInput?.();
      child.stdout.end(output);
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
  assert.ok(
    call.args.includes('read-only') &&
      call.args.includes('--ephemeral') &&
      call.args.includes('--ignore-user-config')
  );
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
  await assert.rejects(run('', controller.signal), { name: 'AbortError' });
  assert.equal(call.opts.signal.aborted, true);
  assert.ok(!fs.existsSync(call.opts.cwd));
});

test('oversized output is bounded in UTF-8 bytes before it reaches a consumer', async t => {
  const call = fakeCodex(t, { output: '🎮'.repeat(3 * 1024 * 1024) });
  let delivered = false;
  const job = researchJob({ build: {} });
  await assert.rejects(
    runCodex(job, new AbortController().signal, () => {
      delivered = true;
    }),
    /could not complete/
  );
  assert.equal(delivered, false);
  assert.equal(call.killed, 'SIGKILL');
  assert.ok(!fs.existsSync(call.opts.cwd));
});
