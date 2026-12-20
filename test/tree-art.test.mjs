import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sprites, treeAsset } from '../lib/tree-art.mjs';

test('sprite references expose valid rectangles only when a mapped node uses the atlas', () => {
  const rect = { x: 0, y: 1, w: 16, h: 16 };
  const { lookup, assets } = sprites(
    {
      spriteCoords: {
        'skills.webp': { gem: rect, empty: { ...rect, w: 0 }, invalid: { ...rect, x: -1 } },
        'frame.webp': { unseen: rect },
        'other.webp': { unrelated: rect }
      }
    },
    '0_8'
  );
  for (const key of ['empty', 'invalid', 'unrelated']) assert.equal(lookup(key), undefined);
  assert.deepEqual(assets, {});
  assert.deepEqual(lookup('gem'), { file: 'skills.webp', ...rect });
  assert.deepEqual(assets, { 'skills.webp': '/api/tree-asset/0_8/skills.webp' });
});

test('the local atlas reader compares exact WebP signature bytes', async t => {
  const install = await mkdtemp(join(tmpdir(), 'buildsmith-art-'));
  t.after(() => rm(install, { recursive: true, force: true }));
  const folder = join(install, 'TreeData', '0_8');
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'tree.lua'), 'return {nodes={},spriteCoords={["skills.webp"]={}}}');
  const bytes = Buffer.from('RIFFxxxxWEBP');
  bytes[0] |= 0x80;
  await writeFile(join(folder, 'skills.webp'), bytes);
  await assert.rejects(treeAsset(install, '0_8', 'skills.webp'), { status: 404 });
});
