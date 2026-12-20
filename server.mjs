import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createApi } from './lib/api.mjs';
import { desktopAccess } from './lib/desktop-access.mjs';
import { desktopUpdates } from './lib/desktop-updates.mjs';
import { localGameFolder } from './lib/game-files.mjs';
import { defaultInstall } from './lib/roster.mjs';
import { treeAsset } from './lib/tree-map.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const scripts = [
  'app.js',
  'build-editor.js',
  'character-view.js',
  'characters.js',
  'checks.js',
  'coach.js',
  'compare.js',
  'comparison-result.js',
  'dialogs.js',
  'equipment.js',
  'game-files.js',
  'goal.js',
  'history.js',
  'item-stats.js',
  'library.js',
  'local-checks.js',
  'loot-filter.js',
  'navigation.js',
  'passive-editor.js',
  'passive-rules.js',
  'plan-summary.js',
  'planner.js',
  'preferences.js',
  'receipts.js',
  'report-checks.js',
  'report-evidence.js',
  'report-history.js',
  'report-ideas.js',
  'report-measurements.js',
  'report-news.js',
  'report-review.js',
  'reports.js',
  'review-actions.js',
  'rotation-costs.js',
  'rotation.js',
  'session.js',
  'settings.js',
  'sources.js',
  'sync.js',
  'tree-canvas.js',
  'tree-controls.js',
  'tree-layout.js',
  'tree-panel.js',
  'tree-plan.js',
  'tree-search.js',
  'tree.js',
  'updates.js',
  'views.js',
  'workflow.js'
];
const assets = {
  '/': 'text/html',
  '/style.css': 'text/css',
  '/workflow.css': 'text/css',
  '/tree.css': 'text/css',
  '/ridge.svg': 'image/svg+xml',
  '/mark.svg': 'image/svg+xml',
  ...Object.fromEntries(scripts.map(name => ['/' + name, 'text/javascript']))
};
const treeImage = /^\/api\/tree-asset\/(\d{1,2}_\d{1,2})\/([a-z0-9_-]{1,60}\.webp)$/i;
const maxBodyBytes = 34 * 1024 * 1024;

async function readCommand(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBodyBytes) throw Object.assign(new Error('File too large.'), { status: 413 });
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
  } catch {
    throw new Error('The submitted data is invalid.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Expected a Buildsmith command.');
  }
  return data;
}

function responseWriter(res) {
  return (status, body, type = 'application/json') => {
    const image = type === 'image/webp';
    res.writeHead(status, {
      'Content-Type': image ? type : type + '; charset=utf-8',
      'Cache-Control': image ? 'private, max-age=600' : 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; connect-src 'self'; img-src 'self' data:",
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin'
    });
    res.end(type === 'application/json' ? JSON.stringify(body) : body);
  };
}

async function serve(req, res, app) {
  const { origin, token, access, api, pobInstall } = app;
  const client = new AbortController();
  const signal = AbortSignal.any([client.signal, app.lifetime]);
  res.once('close', () => {
    if (!res.writableEnded) client.abort();
  });
  const send = responseWriter(res);
  try {
    const { host, origin: source, 'sec-fetch-site': site } = req.headers;
    if ('http://' + host !== origin) return send(403, { error: 'Open the app directly on this PC.' });
    if ((source && source !== origin) || (site && !['same-origin', 'none'].includes(site))) {
      return send(403, { error: 'Open Buildsmith directly.' });
    }
    if (access && !access.allow(req, res, send)) return;

    const path = req.url.split('?')[0];
    if (req.method === 'GET' && Object.hasOwn(assets, path)) {
      const file = join(root, 'public', path === '/' ? 'index.html' : path.slice(1));
      const content = readFileSync(file, 'utf8');
      return send(200, path === '/' ? content.replace('__TOKEN__', token) : content, assets[path]);
    }
    const art = req.method === 'GET' && treeImage.exec(path);
    if (art) {
      const bytes = await treeAsset(pobInstall, art[1], art[2]);
      if (!bytes) return send(404, { error: 'Tree asset unavailable.' });
      return send(200, bytes, 'image/webp');
    }

    if (req.headers['x-buildsmith'] !== token) {
      return send(403, { error: 'Please reload Buildsmith to reconnect.' });
    }
    if (req.method === 'GET' && api.reads.has(path)) return send(200, await api.reads.get(path)());
    if (req.method !== 'POST' || !api.commands.has(path)) return send(404, { error: 'Unknown endpoint.' });
    if (source !== origin || req.headers['content-type'] !== 'application/json') {
      return send(403, { error: 'Use the Buildsmith window.' });
    }
    const data = await readCommand(req);
    signal.throwIfAborted();
    return send(200, await api.commands.get(path)(data, signal));
  } catch (error) {
    if (res.headersSent || signal.aborted) return;
    // A filesystem error can contain a local account name or a full save path.
    const message = /^E[A-Z]+$/.test(error.code)
      ? 'Could not complete the operation. Check folder permissions and free space.'
      : error.message;
    send(error.status || 400, { error: message });
  }
}

/** Start a loopback server. Calling stop cancels active tasks and closes client connections. */
export async function start({
  directory = join(root, 'data'),
  port = 48173,
  gameFolder = localGameFolder(),
  pobFolders,
  pobInstall = defaultInstall(),
  desktop = false,
  updates,
  comparisonEngine
} = {}) {
  if (desktop && process.env.BUILDSMITH_SMOKE === '1') gameFolder = null;
  const lifetime = new AbortController();
  const app = { token: randomBytes(32).toString('hex'), lifetime: lifetime.signal, pobInstall };
  const server = createServer((req, res) => serve(req, res, app));
  await new Promise((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', done));
  try {
    const { port: assigned } = server.address();
    app.origin = 'http://127.0.0.1:' + assigned;
    if (desktop) app.access = desktopAccess(assigned);
    app.api = createApi({
      directory,
      gameFolder,
      pobFolders,
      pobInstall,
      desktop,
      updates,
      comparisonEngine
    });
  } catch (error) {
    server.close();
    throw error;
  }
  function stop() {
    if (lifetime.signal.aborted) return;
    server.close();
    lifetime.abort();
    server.closeAllConnections();
  }
  return { origin: app.origin, server, stop, ...(desktop ? { url: app.origin + app.access.path } : {}) };
}

async function runDesktop() {
  const local = process.env.LOCALAPPDATA;
  const directory =
    process.env.BUILDSMITH_DATA || (local ? join(local, 'Buildsmith', 'PoE2') : join(root, 'data'));
  const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
  const updates =
    process.env.BUILDSMITH_UPDATES && process.env.BUILDSMITH_SMOKE !== '1'
      ? desktopUpdates({ version, directory: process.env.BUILDSMITH_UPDATES })
      : undefined;
  const { url, stop } = await start({ port: 0, directory, desktop: true, updates });
  console.log('BUILDSMITH_DESKTOP ' + url);
  // Let aborted Codex children close their pipes and remove temporary schemas.
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => {
    if (chunk.trim() === 'stop') {
      stop();
      process.stdin.destroy();
    }
  });
  process.stdin.once('end', stop);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (!process.argv.includes('--desktop')) {
    console.error('Open Buildsmith.exe to start the desktop app.');
    process.exitCode = 1;
  } else {
    runDesktop().catch(() => {
      console.error('Could not open the local Buildsmith library. Check folder permissions.');
      process.exitCode = 1;
    });
  }
}
