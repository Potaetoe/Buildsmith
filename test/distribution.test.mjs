import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {posix} from 'node:path';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('the browser entry point loads its actual module imports without starting paid checks', async t => {
  const requests = [];
  const elements = new Map();
  function querySelector(selector) {
    if (!elements.has(selector)) {
      elements.set(selector, {classList:{toggle(){}}, setAttribute(){}, insertAdjacentHTML(){}});
    }
    return elements.get(selector);
  }
  const build = {id:'fixture', name:'Example', game:'Path of Exile 2', rotation:''};
  const responses = {
    '/api/state':{builds:[build], version:1},
    '/api/characters':{updated:0},
    '/api/updates':{status:'disabled'}
  };
  t.mock.method(globalThis, 'fetch', async path => {
    requests.push(path);
    return {ok:true, json:async () => responses[path]};
  });
  t.mock.method(globalThis, 'setInterval', () => 0);
  t.mock.method(globalThis, 'setTimeout', () => 0);
  const noop = () => {};
  const globals = {
    document:{querySelector, addEventListener:noop},
    localStorage:{getItem:()=>build.id},
    window:{addEventListener:noop},
    matchMedia:()=>({addEventListener:noop})
  };
  for (const [key,value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {value, configurable:true});
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  await import('../public/app.js');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests, Object.keys(responses));
  assert.match(querySelector('#main').innerHTML, /Check my build/);
  assert.match(querySelector('#main').innerHTML, /Find a technique/);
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
    for (const [, path] of read(file).matchAll(/(?:from\s*|import\s*)['"](\.\.?\/[^'"]+)['"]/g)) {
      modules.add(posix.join(posix.dirname(file), path));
    }
  }
  for (const file of packaged) {
    assert.match(file,/^(?:Buildsmith\.exe|server\.mjs|package\.json|README\.md|lib\/(?:starter\.json|[\w-]+\.mjs)|public\/[\w-]+\.(?:js|css|html|svg))$/);
    if (/\.m?js$/.test(file)) assert.ok(modules.has(file), 'Unexpected code in installer: ' + file);
  }
});
