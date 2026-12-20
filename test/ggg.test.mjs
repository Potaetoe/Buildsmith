import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createGGG } from '../lib/ggg.mjs';

const origin = 'http://127.0.0.1:48173',
  redirectUri = origin + '/ggg/callback';
const clientId = 'test-buildsmith',
  contact = 'test@example.org';
const scope = 'account:characters';
const grant = { access_token: 'example-only', token_type: 'bearer', expires_in: 3600, scope };
const character = { id: 'f'.repeat(64), name: 'Rêve_빙하', class: 'Mercenary' };
const roster = { characters: [character] };
const json = (data, headers, status = 200) => Response.json(data, { headers, status });
const callbackParams = (state, code = 'fixture code') => new URLSearchParams({ state, code });

function fixture(overrides = {}) {
  let clock = 1000;
  const calls = [],
    queue = [];
  const client = createGGG({
    origin,
    clientId,
    contact,
    now: () => clock,
    fetchImpl: async (url, options) => {
      calls.push({ url, ...options });
      if (!queue.length) throw Error('Unexpected request');
      return await queue.shift();
    },
    ...overrides
  });
  const begin = () => new URL(client.authorize()).searchParams.get('state');
  async function connect() {
    queue.push(json(grant));
    await client.callback(callbackParams(begin()));
  }
  return { client, calls, queue, advance: ms => (clock += ms), begin, connect };
}

test('unconfigured and unsafe clients cannot initiate OAuth', async () => {
  assert.equal(createGGG().status().configured, false);
  for (const options of [
    { clientId: undefined },
    { contact: '' },
    { origin: 'https://example.org' },
    { origin: origin + '/outside' },
    { origin: origin + '@example.org' },
    { clientId: 'x\r\nfoo' },
    { contact: 'x\nfoo' }
  ]) {
    const { client, calls } = fixture(options);
    assert.equal(client.status().configured, false);
    assert.throws(() => client.authorize(), { status: 503 });
    await assert.rejects(client.list('poe2'), { status: 401 });
    assert.equal(calls.length, 0);
  }
});

test('public PKCE, exact redirect and scope, no secret, no session data in status', async () => {
  const { client, calls, queue, advance } = fixture();
  const url = new URL(client.authorize()),
    params = url.searchParams;
  assert.equal(url.origin + url.pathname, 'https://www.pathofexile.com/oauth/authorize');
  assert.equal(params.get('response_type'), 'code');
  assert.equal(params.get('client_id'), clientId);
  assert.equal(params.get('redirect_uri'), redirectUri);
  assert.equal(params.get('scope'), scope);
  assert.equal(params.get('code_challenge_method'), 'S256');
  assert.equal(params.has('code_verifier'), false);
  const state = params.get('state');
  assert.match(state, /^[\w-]{43}$/);
  queue.push(json({ ...grant, refresh_token: 'ignore', username: 'ignore' }));
  assert.equal(await client.callback(callbackParams(state)), undefined);
  const [{ url: tokenURL, headers, body, method, redirect, credentials }] = calls;
  assert.equal(tokenURL, 'https://www.pathofexile.com/oauth/token');
  assert.equal(method, 'POST');
  assert.equal(redirect, 'error');
  assert.equal(credentials, 'omit');
  assert.equal(headers.Authorization, undefined);
  assert.match(headers['User-Agent'], /^OAuth test-buildsmith\/[\d.]+ \(contact: test@example.org\)/);
  assert.equal(headers['Content-Type'], 'application/x-www-form-urlencoded');
  const form = new URLSearchParams(body),
    verifier = form.get('code_verifier');
  assert.match(verifier, /^[\w-]{43}$/);
  assert.notEqual(verifier, state);
  assert.equal(createHash('sha256').update(verifier).digest('base64url'), params.get('code_challenge'));
  assert.deepEqual(Object.fromEntries(form), {
    client_id: clientId,
    grant_type: 'authorization_code',
    code: 'fixture code',
    redirect_uri: redirectUri,
    scope,
    code_verifier: verifier
  });
  assert.deepEqual(client.status(), { configured: true, connected: true, expiresAt: 3601000, redirectUri });
  advance(3600000);
  assert.deepEqual(client.status(), { configured: true, connected: false, redirectUri });
  await assert.rejects(client.list('poe2'), { status: 401 });
  assert.equal(calls.length, 1);
});

test('state is unique, unambiguous, time-limited and consumed exactly once', async () => {
  const { client, calls, begin, queue, advance } = fixture();
  const old = begin(),
    fresh = begin();
  assert.notEqual(old, fresh);
  await assert.rejects(client.callback(callbackParams(old)), /state/);
  const duplicate = callbackParams(fresh);
  duplicate.append('state', fresh);
  await assert.rejects(client.callback(duplicate), /state/);
  advance(300000);
  await assert.rejects(client.callback(callbackParams(fresh)), /expired/);
  const denied = begin();
  await assert.rejects(
    client.callback(new URLSearchParams({ state: denied, error: 'private-error' })),
    /declined/
  );
  await assert.rejects(client.callback(callbackParams(denied)), /state/);
  const missing = begin();
  await assert.rejects(client.callback(callbackParams(missing, '')), /code/);
  await assert.rejects(client.callback(callbackParams(missing)), /state/);
  const valid = callbackParams(begin());
  queue.push(json(grant));
  const login = client.callback(valid);
  await assert.rejects(client.callback(valid), /state/);
  await login;
  assert.equal(calls.length, 1);
});

test('rejects excessive scopes, bad tokens and invalid expiry without echoing GGG data', async () => {
  for (const bad of [
    { scope: 'account:characters account:profile' },
    { scope: undefined },
    { token_type: 'other' },
    { expires_in: 0 },
    { expires_in: 'x' },
    { access_token: 'private-error\r\nunsafe' }
  ]) {
    const { client, queue, begin } = fixture();
    queue.push(json({ ...grant, ...bad }));
    await assert.rejects(client.callback(callbackParams(begin())), {
      status: 502,
      message: /^GGG did not return valid character access/
    });
    assert.equal(client.status().connected, false);
  }
});

test('realm-specific authorized list and Unicode details use documented paths', async () => {
  const { client, calls, queue, connect } = fixture();
  await connect();
  for (const realm of ['poe2', 'pc', 'sony', 'xbox']) {
    const base = 'https://api.pathofexile.com/character' + (realm === 'pc' ? '' : '/' + realm);
    await assert.rejects(client.get(realm, character.name), { status: 400 });
    queue.push(json(roster), json({ character }));
    assert.deepEqual(await client.list(realm), roster.characters);
    assert.deepEqual(await client.get(realm, character.name), character);
    assert.equal(calls.at(-2).url, base);
    assert.equal(calls.at(-1).url, base + '/' + encodeURIComponent(character.name));
    for (const request of calls.slice(-2)) {
      assert.equal(request.method, 'GET');
      assert.equal(request.headers.Authorization, 'Bearer ' + grant.access_token);
      assert.equal(request.headers['User-Agent'], calls[0].headers['User-Agent']);
      assert.equal(request.redirect, 'error');
      assert.equal(request.credentials, 'omit');
      assert.equal(request.cache, 'no-store');
    }
  }
  for (const realm of ['../', 'PC', '', null, 'https://example.org']) {
    await assert.rejects(client.list(realm), { status: 400 });
    await assert.rejects(client.get(realm, character.name), { status: 400 });
  }
  assert.equal(calls.length, 9);
});

test('list cache isolation, manual refresh, expiry and detail identity checks', async () => {
  const { client, calls, queue, advance, connect } = fixture();
  await connect();
  queue.push(json(roster));
  const list = await client.list('poe2');
  list[0].name = 'changed';
  advance(59999);
  assert.deepEqual(await client.list('poe2'), roster.characters);
  for (const name of ['changed', '../', 'unknown', character.name.toLowerCase()]) {
    await assert.rejects(client.get('poe2', name), { status: 400 });
  }
  assert.equal(calls.length, 2);
  advance(1);
  queue.push(json(roster));
  await client.list('poe2');
  assert.equal(calls.length, 3);
  for (const mismatch of [null, { ...character, id: 'other' }, { ...character, name: 'other' }]) {
    queue.push(json({ character: mismatch }));
    await assert.rejects(client.get('poe2', character.name), { status: 409 });
  }
  queue.push(json({ characters: [] }));
  assert.deepEqual(await client.list('poe2', { refresh: true }), []);
  await assert.rejects(client.get('poe2', character.name), { status: 400 });
  queue.push(json({ characters: [{ name: '..' }] }));
  await assert.rejects(client.list('poe2', { refresh: true }), { status: 502 });
});

test('GGG limit windows, active penalties, Retry-After, and fallback never cause auto-retries', async () => {
  const { client, calls, queue, advance, connect } = fixture();
  await connect();
  queue.push(
    json(roster, {
      'X-Rate-Limit-Rules': 'ip, client',
      'X-Rate-Limit-Ip': '5:2:10',
      'X-Rate-Limit-Ip-State': '1:2:0',
      'X-Rate-Limit-Client': '10:5:10,20:60:60',
      'X-Rate-Limit-Client-State': '10:5:0,19:60:0'
    })
  );
  await client.list('poe2');
  assert.equal(client.status().retryAfter, 5);
  await client.list('poe2');
  await assert.rejects(client.list('pc'), { status: 429 });
  await assert.rejects(client.list('poe2', { refresh: true }), { status: 429 });
  assert.equal(calls.length, 2);
  advance(5000);
  queue.push(
    json(
      {},
      { 'X-Rate-Limit-Rules': 'account', 'X-Rate-Limit-Account-State': '2:10:12', 'Retry-After': '8' },
      429
    )
  );
  await assert.rejects(client.list('pc'), { status: 429 });
  assert.equal(client.status().retryAfter, 12);
  advance(11999);
  assert.equal(client.status().retryAfter, 1);
  client.disconnect();
  assert.throws(() => client.authorize(), { status: 429 });
  advance(1);
  await connect();
  queue.push(json({}, { 'Retry-After': '15' }, 429), json({}, {}, 429));
  await assert.rejects(client.list('pc'), { status: 429 });
  assert.equal(client.status().retryAfter, 15);
  advance(15000);
  await assert.rejects(client.list('pc'), { status: 429 });
  assert.equal(client.status().retryAfter, 60);
  assert.equal(calls.length, 6);
});

test('disconnect aborts in-flight exchange and rejects a stale success after new login', async () => {
  const { client, calls, queue, begin, connect } = fixture();
  const pending = Promise.withResolvers();
  queue.push(pending.promise);
  const old = client.callback(callbackParams(begin()));
  client.disconnect();
  assert.equal(calls[0].signal.aborted, true);
  await connect();
  pending.resolve(json({ ...grant, access_token: 'stale' }));
  await assert.rejects(old, { status: 409 });
  queue.push(json(roster));
  await client.list('poe2');
  assert.equal(calls.at(-1).headers.Authorization, 'Bearer ' + grant.access_token);
});

test('logout during character load clears roster and prevents stale data reuse', async () => {
  const { client, calls, queue, connect } = fixture();
  await connect();
  const pending = Promise.withResolvers();
  queue.push(pending.promise);
  const old = client.list('poe2');
  await assert.rejects(client.list('poe2'), { status: 409 });
  assert.equal(calls.length, 2);
  client.disconnect();
  assert.equal(calls.at(-1).signal.aborted, true);
  pending.resolve(json(roster));
  await assert.rejects(old, { status: 409 });
  await connect();
  await assert.rejects(client.get('poe2', character.name), { status: 400 });
});

test('caller cancellation, redirects and token expiration cannot return character data', async () => {
  const { client, calls, queue, connect, advance } = fixture();
  await connect();
  queue.push(json(roster));
  await client.list('poe2');
  const cancel = new AbortController(),
    pending = Promise.withResolvers();
  queue.push(pending.promise);
  const detail = client.get('poe2', character.name, { signal: cancel.signal });
  cancel.abort();
  assert.equal(calls.at(-1).signal.aborted, true);
  pending.resolve(json({ character }));
  await assert.rejects(detail, { status: 409 });
  await assert.rejects(client.list('poe2', { signal: cancel.signal }), { status: 409 });
  queue.push(Response.redirect('https://example.org/elsewhere'));
  await assert.rejects(client.get('poe2', character.name), { status: 502 });
  assert.equal(calls.length, 4);
  advance(60_000);
  queue.push(json({ character }));
  assert.deepEqual(await client.get('poe2', character.name), character);
  queue.push(json({ character }));
  const expired = client.get('poe2', character.name);
  advance(3_540_000);
  await assert.rejects(expired, { status: 401 });
  assert.equal(client.status().connected, false);
});

test('errors hide upstream data, and revoked access requires a new sign-in', async () => {
  for (const status of [401, 403]) {
    const { client, calls, queue, connect } = fixture();
    await connect();
    const secret = 'sensitive-upstream-value';
    queue.push(
      { then: (_done, reject) => reject(new Error(secret)) },
      new Response(secret),
      json({ error: secret }, {}, status)
    );
    for (const expected of [502, 502, 401]) {
      await assert.rejects(client.list('pc'), e => e.status === expected && !e.message.includes(secret));
    }
    assert.equal(client.status().connected, false);
    assert.equal(calls.length, 4);
  }
});
