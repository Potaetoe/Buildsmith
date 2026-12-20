import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

function dependencies(file) {
  const imports = read(file).matchAll(/(?:from\s*|import\s*)['"](\.\.?\/[^'"]+)['"]/g);
  return Array.from(imports, ([, path]) => posix.join(posix.dirname(file), path));
}

test('module dependencies stay acyclic and offline work never depends on live research', () => {
  const visited = new Map();
  function visit(file, chain = []) {
    if (visited.has(file)) return visited.get(file);
    assert.ok(!chain.includes(file), [...chain, file].join(' -> '));
    const reachable = new Set();
    for (const dependency of dependencies(file)) {
      if (file.startsWith('public/')) assert.ok(dependency.startsWith('public/'), dependency);
      reachable.add(dependency);
      for (const nested of visit(dependency, [...chain, file])) reachable.add(nested);
    }
    visited.set(file, reachable);
    return reachable;
  }
  visit('server.mjs');
  visit('public/app.js');
  visit('public/tree.js');
  for (const name of [
    'codex-install',
    'search-events',
    'source-links',
    'research-records',
    'news-job',
    'news-report',
    'research-job',
    'research-report',
    'character-import',
    'game-exports'
  ]) {
    const graph = visit('lib/' + name + '.mjs');
    assert.ok(!graph.has('lib/agent.mjs'), name + ' must work independently of the model runner');
    assert.ok(!graph.has('lib/workspace.mjs'), name + ' must not import the workspace controller');
  }
});

test('the browser entry point loads its actual module imports without starting paid checks', async t => {
  const requests = [];
  const elements = new Map();
  const handlers = {};
  function querySelector(selector) {
    if (selector.startsWith('#goal-form')) return null;
    if (!elements.has(selector)) {
      elements.set(selector, {
        classList: { toggle() {} },
        setAttribute() {},
        insertAdjacentHTML() {},
        removeAttribute() {},
        querySelectorAll: () => [],
        focus() {},
        dataset: {}
      });
    }
    return elements.get(selector);
  }
  const build = { id: 'fixture', name: 'Example', game: 'Path of Exile 2', rotation: '' };
  const responses = {
    '/api/state': { builds: [build], version: 1 },
    '/api/characters': { updated: 0 },
    '/api/updates': { status: 'disabled' }
  };
  t.mock.method(globalThis, 'fetch', async path => {
    requests.push(path);
    return { ok: true, json: async () => responses[path] };
  });
  t.mock.method(globalThis, 'setInterval', () => 0);
  t.mock.method(globalThis, 'setTimeout', () => 0);
  const noop = () => {};
  const globals = {
    document: {
      querySelector,
      addEventListener: (name, fn) => {
        handlers[name] = fn;
      }
    },
    localStorage: { getItem: () => build.id },
    window: { addEventListener: noop },
    matchMedia: () => ({ addEventListener: noop })
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  await import('../public/app.js');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests, Object.keys(responses));
  assert.match(querySelector('#main').innerHTML, /aria-current="step"/);
  assert.doesNotMatch(querySelector('#main').innerHTML, /What changed\?/);
  handlers.click({ target: { closest: () => ({ dataset: { act: 'tab', value: 'discoveries' } }) } });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests, Object.keys(responses));
  assert.match(querySelector('#main').innerHTML, /What changed\?/);
  assert.match(querySelector('#main').innerHTML, /What am I missing\?/);
});

test('the installer includes the complete local module graph and no development files', () => {
  const manifest = read('desktop/Package.ps1').match(/\$app = @\(([^]*?)\n\s*\)/)[1];
  const packaged = new Set([...manifest.matchAll(/'([^']+)'/g)].map(m => m[1].replaceAll('\\', '/')));
  const modules = new Set(['server.mjs']);
  for (const [, script] of read('public/index.html').matchAll(/<script [^>]*src="\/([^"]+)"/g)) {
    modules.add('public/' + script);
  }
  // Set iteration visits new dependencies and terminates even for cyclic imports.
  for (const file of modules) {
    assert.ok(packaged.has(file), file + ' is missing from the installer');
    for (const dependency of dependencies(file)) modules.add(dependency);
  }
  for (const file of packaged) {
    assert.match(
      file,
      /^(?:Buildsmith\.exe|server\.mjs|package\.json|README\.md|lib\/(?:starter\.json|[\w-]+\.mjs)|public\/[\w-]+\.(?:js|css|html|svg))$/
    );
    if (/\.m?js$/.test(file)) assert.ok(modules.has(file), 'Unexpected code in installer: ' + file);
  }
});
