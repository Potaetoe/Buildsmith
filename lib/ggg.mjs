import { createHash, randomBytes } from 'node:crypto';
import buildsmith from '../package.json' with { type: 'json' };

const scope = 'account:characters';
const oauth = 'https://www.pathofexile.com/oauth/';
const characters = 'https://api.pathofexile.com/character';
const newSecret = () => randomBytes(32).toString('base64url');
const failure = (status, message) => Object.assign(new Error(message), { status });

function characterURL(realm) {
  if (!['pc', 'poe2', 'xbox', 'sony'].includes(realm))
    throw failure(400, 'Choose a supported Path of Exile realm.');
  return characters + (realm === 'pc' ? '' : '/' + realm);
}

function validName(name) {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name.length <= 256 &&
    name.isWellFormed() &&
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Exclude control bytes from file names.
    !/[\x00-\x1f\x7f/\\]/.test(name) &&
    name !== '.' &&
    name !== '..'
  );
}

// GGG reports separate hit counts and penalties per rule and time window.
// Use a single conservative hold across endpoints, even after reconnecting.
function waitSeconds(response) {
  const header = key => response.headers.get(key) || '';
  const retry = header('retry-after');
  let delay = /^\d+$/.test(retry) ? Number(retry) : 0;
  const triples = key =>
    header(key)
      .split(',')
      .map(s => s.trim())
      .filter(s => /^\d+:\d+:\d+$/.test(s))
      .map(s => s.split(':').map(Number));
  for (const rule of header('x-rate-limit-rules')
    .split(',')
    .map(s => s.trim())) {
    if (!/^[a-z0-9-]+$/i.test(rule)) continue;
    const key = 'x-rate-limit-' + rule;
    const limits = triples(key);
    for (const [hits, seconds, penalty] of triples(key + '-state')) {
      if (penalty) delay = Math.max(delay, penalty);
      else if (limits.some(([limit, window]) => window === seconds && hits >= limit))
        delay = Math.max(delay, seconds);
    }
  }
  return delay || (response.status === 429 ? 60 : 0);
}

/** Create a session-scoped OAuth prototype without storing credentials. Excluded from desktop builds. */
export function createGGG({ origin, clientId, contact, fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  const redirectUri = origin ? origin + '/ggg/callback' : '';
  const configured =
    typeof origin === 'string' &&
    /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin) &&
    URL.canParse(origin) &&
    typeof clientId === 'string' &&
    /^[a-z0-9._-]{1,128}$/i.test(clientId) &&
    typeof contact === 'string' &&
    /^[\x20-\x7e]{1,254}$/.test(contact) &&
    !/[()\\]/.test(contact) &&
    !!contact.trim();
  const userAgent = 'OAuth ' + clientId + '/' + buildsmith.version + ' (contact: ' + contact + ') Buildsmith';
  let pending,
    session,
    active,
    resumeAt = 0;
  const rosters = new Map();

  function disconnect() {
    pending = undefined;
    session = undefined;
    rosters.clear();
    active?.abort();
    active = undefined;
  }

  function status() {
    const time = now();
    if (pending && time >= pending.until) pending = undefined;
    if (session && time >= session.expiresAt) disconnect();
    for (const cache of rosters.values()) if (time >= cache.until) cache.rows = undefined;
    const result = { configured, connected: !!session, redirectUri };
    if (session) result.expiresAt = session.expiresAt;
    if (resumeAt > time) result.retryAfter = Math.ceil((resumeAt - time) / 1000);
    return result;
  }

  function checkLimit() {
    const { retryAfter } = status();
    if (retryAfter) throw failure(429, 'GGG request limit reached. Try again in ' + retryAfter + ' seconds.');
  }

  function authorize() {
    if (!configured) throw failure(503, 'Set up a registered GGG public client ID and contact first.');
    checkLimit();
    disconnect();
    const verifier = newSecret(),
      state = newSecret();
    pending = { verifier, state, until: now() + 300_000 };
    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      scope,
      state,
      redirect_uri: redirectUri,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256'
    });
    return oauth + 'authorize?' + params;
  }

  // One in-flight request prevents bursts before rate headers arrive. Commit
  // synchronously after the final abort check so stale replies cannot log back in.
  async function request(url, form, commit, signal) {
    checkLimit();
    if (!form && !session) throw failure(401, 'Reconnect your Path of Exile account.');
    if (active) throw failure(409, 'A GGG request is already in progress.');
    const controller = new AbortController();
    const timeout = AbortSignal.timeout(15_000);
    const stop = AbortSignal.any([controller.signal, timeout, ...(signal ? [signal] : [])]);
    const headers = { 'User-Agent': userAgent, Accept: 'application/json' };
    if (form) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    else headers.Authorization = 'Bearer ' + session.token;
    const assertActive = () => {
      if (timeout.aborted) throw failure(504, 'GGG took too long to respond. Please try again.');
      if (stop.aborted) throw failure(409, 'The GGG request was cancelled.');
      if (!form && !status().connected) throw failure(401, 'Reconnect your Path of Exile account.');
    };
    active = controller;
    try {
      assertActive();
      let response;
      try {
        response = await fetchImpl(url, {
          method: form ? 'POST' : 'GET',
          headers,
          body: form?.toString(),
          signal: stop,
          redirect: 'error',
          credentials: 'omit',
          cache: 'no-store'
        });
      } catch {
        assertActive();
        throw failure(502, 'Could not reach GGG. Check your connection and try again.');
      }
      assertActive();
      resumeAt = Math.max(resumeAt, now() + 1000 * waitSeconds(response));
      if (!response.ok || response.redirected) {
        response.body?.cancel().catch(() => {});
        if (response.status === 429) checkLimit();
        if (!form && [401, 403].includes(response.status)) {
          disconnect();
          throw failure(401, 'GGG authorization expired or was revoked. Reconnect your account.');
        }
        if (response.status === 404) throw failure(404, 'Character unavailable. Refresh the character list.');
        throw failure(
          502,
          form
            ? 'GGG declined the sign-in. Start a new connection.'
            : 'GGG could not load character data. Try again later.'
        );
      }
      let data;
      try {
        data = await response.json();
      } catch {
        assertActive();
        throw failure(502, 'GGG returned an unreadable response.');
      }
      assertActive();
      return commit(data);
    } finally {
      if (active === controller) active = undefined;
    }
  }

  async function callback(params) {
    status();
    if (!pending || params.getAll('state').length !== 1 || pending.state !== params.get('state'))
      throw failure(400, 'Invalid or expired GGG sign-in state. Start a new connection.');
    const { verifier } = pending;
    pending = undefined;
    if (params.has('error')) throw failure(400, 'GGG sign-in was declined or cancelled.');
    const code = params.get('code');
    if (!code || params.getAll('code').length !== 1)
      throw failure(400, 'Missing or invalid GGG authorization code.');
    const started = now();
    const form = new URLSearchParams({
      client_id: clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      scope,
      code_verifier: verifier
    });
    await request(oauth + 'token', form, data => {
      const { access_token: token, expires_in: seconds, token_type: type } = data || {};
      const expiresAt = started + seconds * 1000;
      if (
        typeof token !== 'string' ||
        !/^[a-zA-Z0-9._~+/-]+=*$/.test(token) ||
        typeof type !== 'string' ||
        type.toLowerCase() !== 'bearer' ||
        data.scope !== scope ||
        !Number.isSafeInteger(seconds) ||
        !Number.isSafeInteger(expiresAt) ||
        expiresAt <= now()
      )
        throw failure(502, 'GGG did not return valid character access. Reconnect your account.');
      session = { token, expiresAt };
    });
  }

  async function list(realm, { refresh = false, signal } = {}) {
    const url = characterURL(realm);
    if (!status().connected) throw failure(401, 'Connect your Path of Exile account first.');
    if (signal?.aborted) throw failure(409, 'The GGG request was cancelled.');
    const cached = rosters.get(realm);
    if (!refresh && cached?.rows) return structuredClone(cached.rows);
    return request(
      url,
      null,
      data => {
        if (!Array.isArray(data?.characters) || !data.characters.every(c => validName(c?.name)))
          throw failure(502, 'GGG returned an invalid character list.');
        // Retain only names and IDs for existing UI selections after cache expiry.
        const names = new Map(data.characters.map(c => [c.name, c.id]));
        rosters.set(realm, { names, rows: data.characters, until: now() + 60_000 });
        return structuredClone(data.characters);
      },
      signal
    );
  }

  async function get(realm, name, { signal } = {}) {
    const url = characterURL(realm);
    if (!status().connected) throw failure(401, 'Connect your Path of Exile account first.');
    // The last roster remains the selection allowlist until replaced or disconnected.
    const names = rosters.get(realm)?.names;
    if (!names?.has(name)) throw failure(400, 'Choose a listed character for this realm first.');
    const selectedId = names.get(name);
    return request(
      url + '/' + encodeURIComponent(name),
      null,
      data => {
        const character = data?.character;
        if (
          !character ||
          character.name !== name ||
          (selectedId != null && character.id != null && selectedId !== character.id)
        )
          throw failure(409, 'Character changed or unavailable. Refresh the character list.');
        return character;
      },
      signal
    );
  }

  return { status, authorize, callback, disconnect, list, get };
}
