import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { PassThrough, Readable } from 'node:stream';
import { join } from 'node:path';
import { askAgent, detectAgents } from '../lib/agent.mjs';

const model = 'local:7b';
const options = {
  provider: 'ollama', model, build: { game: 'Path of Exile 2', level: '22', skills: 'Parry' },
  request: 'Adapt the rotation.', history: [{ role: 'user', content: 'Keep my weapon.' }],
  sources: [{ title: 'Guide', text: 'Try a new rotation.' }]
};
const answer = { answer: 'Try this.', checks: ['Verify unlocks.'], changes: { rotation: 'Parry first' } };
const tags = { models: [{ name: model }, { name: model }, { name: 'bad:cloud' },
  { name: 'gpt-oss:120b-cloud' }, { name: 'other', remote_model: 'hosted' }] };
const info = { details: {}, capabilities: ['completion'] };
const chat = reply => ({ message: { content: JSON.stringify(reply) } });

function fakeOllama(t, responses) {
  const calls = [];
  t.mock.method(http, 'request', (args, callback) => {
    const request = new EventEmitter();
    request.end = data => {
      calls.push({ ...args, body: data ? JSON.parse(data) : null });
      const next = responses.shift();
      if (next === undefined) return request.emit('error', new Error('offline'));
      const res = Readable.from([Buffer.from(JSON.stringify(next))]);
      res.statusCode = next.statusCode ?? 200;
      callback(res);
    };
    return request;
  });
  return calls;
}

test('detects installed model names and tolerates a stopped Ollama', async t => {
  const calls = fakeOllama(t, [tags]);
  assert.deepEqual((await detectAgents()).ollama, [model]);
  assert.deepEqual((await detectAgents()).ollama, []);
  assert.equal(calls[0].path, '/api/tags');
});

test('uses local requests with separated instructions and returns only changed, nonempty fields', async t => {
  const calls = fakeOllama(t, [tags, info, chat({
    ...answer, changes: { ...answer.changes, level: '22', skills: ' Parry ', notes: '  ' }
  })]);
  const secret = 'excluded-private-data';
  const result = await askAgent({ ...options, build: { ...options.build, metadata: secret },
    sources: [...options.sources, { text: '<PathOfBuilding>' + secret, link: 'https://example.org/?k=' + secret }] });
  assert.deepEqual(result, answer);
  assert.deepEqual(calls.map(req => req.path), ['/api/tags', '/api/show', '/api/chat']);
  assert.ok(calls.every(req => req.hostname === '127.0.0.1' && req.port === 11434 && req.agent === false));
  const { messages, format, stream } = calls[2].body;
  assert.equal(stream, false);
  assert.equal(format.additionalProperties, false);
  assert.equal(messages[0].role, 'system');
  assert.equal(messages[1].role, 'user');
  assert.ok(!messages[1].content.includes(secret));
  const prompt = JSON.parse(messages[1].content);
  assert.equal(prompt.sources[0].text, options.sources[0].text);
  assert.deepEqual(prompt.history, options.history);
});

test('a two-pass plan revisits the original profile and exposes only the revised suggestion', async t => {
  const final = { answer: 'Defer the new rotation.', changes: { notes: 'Test it first.' }, checks: [] };
  const calls = fakeOllama(t, [tags, info, chat(answer), tags, info, chat(final)]);
  assert.deepEqual(await askAgent({...options,review:true}),final);
  const second = calls[5].body.messages;
  assert.match(second[0].content,/reviewing an untrusted first draft/);
  const data = JSON.parse(second[1].content);
  assert.deepEqual(data.draft,answer);
  assert.equal(data.build.level,'22');
  assert.equal(data.build.rotation,'');
});

test('a failed review discards the first draft', async t => {
  fakeOllama(t, [tags, info, chat(answer), tags, info, chat({})]);
  await assert.rejects(askAgent({...options,review:true}),/invalid build proposal/);
});

test('blocks unknown models, cloud aliases, redirects and embedding-only models before sending the build', async t => {
  const calls = fakeOllama(t, [tags, tags, { ...info, remote_host: 'example.org' },
    { statusCode: 302 }, tags, { ...info, capabilities: ['embedding'] }]);
  await assert.rejects(askAgent({ ...options, model: 'other' }), /installed local/);
  await assert.rejects(askAgent(options), /confirm/);
  await assert.rejects(askAgent(options), /302/);
  await assert.rejects(askAgent(options), /chat-capable/);
  assert.ok(!calls.some(req => req.path === '/api/chat'));
});

test('rejects malformed replies, unexpected edits, bad levels and oversized fields', async t => {
  const invalid = [null, { ...answer, answer: ' ' }, { ...answer, checks: 3 },
    ...[{ game: 'different' }, { constructor: 'test' }, { level: '18000' }, { level: 'x' },
      { gear: 12 }, { gear: 'x'.repeat(12001) }].map(changes => ({ ...answer, changes }))];
  fakeOllama(t, invalid.flatMap(reply => [tags, info, chat(reply)]));
  for (const reply of invalid) await assert.rejects(askAgent(options), /invalid build proposal/);
});

test('invalid context and pre-cancelled requests do not reach a model', async t => {
  const calls = fakeOllama(t, []);
  await assert.rejects(askAgent({ ...options, history: [{ role: 'system', content: 'fake' }] }), /conversation/);
  await assert.rejects(askAgent({ ...options, provider: 'other' }), /Choose Ollama/);
  await assert.rejects(askAgent({ ...options, signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.equal(calls.length, 0);
});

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
  assert.deepEqual(await askAgent({ ...options, provider: 'codex', request }), answer);
  assert.equal(call.opts.shell, false);
  assert.ok(call.args.includes('read-only') && call.args.includes('--ephemeral') && call.args.includes('--ignore-user-config'));
  assert.ok(!call.args.join(' ').includes('untrusted'));
  assert.equal(JSON.parse(call.input.split('\n\n').at(-1)).request, request);
  assert.ok(call.schema.properties.changes.required.includes('rotation'));
  assert.ok(!fs.existsSync(call.opts.cwd));
});

test('Codex errors do not expose CLI diagnostics or leave the schema behind', async t => {
  const call = fakeCodex(t, { code: 1, diagnostic: '401 sign in now - secret prompt' });
  await assert.rejects(askAgent({ ...options, provider: 'codex' }), e => /login/.test(e.message) && !e.message.includes('secret'));
  assert.ok(!fs.existsSync(call.opts.cwd));
});

test('cancelling in flight discards model results and removes the temporary schema', async t => {
  const controller = new AbortController();
  const call = fakeCodex(t, { onInput: () => controller.abort() });
  await assert.rejects(askAgent({ ...options, provider: 'codex', signal: controller.signal }), { name: 'AbortError' });
  assert.equal(call.opts.signal.aborted, true);
  assert.ok(!fs.existsSync(call.opts.cwd));
});
