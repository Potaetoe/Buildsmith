import { lstat, open } from 'node:fs/promises';
import { join } from 'node:path';
import { defaultInstall } from './pob-saves.mjs';
import { localTree } from './tree-data.mjs';

const allowed = /^(?:skills|frame|mastery-effect-active|group-background|background(?:-[a-z]{1,24})?)\.webp$/;
const valid = id => Number.isSafeInteger(id) && id >= 0;
const artError = () => Object.assign(new Error('This passive tree image is unavailable.'), { status: 404 });
const finite = (...numbers) => numbers.every(n => Number.isFinite(n) && Math.abs(n) <= 1000000);

/** Serve a bounded WebP atlas declared by the selected local tree. */
export async function treeAsset(installDir = defaultInstall(), version, file) {
  if (
    typeof version !== 'string' ||
    !/^\d{1,2}[._]\d{1,2}$/.test(version) ||
    typeof file !== 'string' ||
    !allowed.test(file)
  )
    throw artError();
  version = version.replace('.', '_');
  let handle;
  try {
    const tree = await localTree(installDir, version);
    if (!tree?.spriteCoords?.[file]) throw artError();
    const path = join(installDir, 'TreeData', version, file);
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size < 12 || stat.size > 8 * 1024 * 1024) throw artError();
    handle = await open(path, 'r');
    const bytes = Buffer.alloc(stat.size);
    for (let offset = 0; offset < bytes.length; ) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw artError();
      offset += bytesRead;
    }
    const after = await handle.stat();
    if (
      after.ino !== stat.ino ||
      after.dev !== stat.dev ||
      after.size !== stat.size ||
      after.mtimeMs !== stat.mtimeMs ||
      after.ctimeMs !== stat.ctimeMs
    )
      throw artError();
    if (bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP')
      throw artError();
    return bytes;
  } catch {
    throw artError();
  } finally {
    await handle?.close();
  }
}

/** Publish routes lazily for referenced, valid sprite rectangles only. */
export function sprites(tree, version) {
  const assets = {},
    cache = new Map();
  for (const [file, atlas] of Object.entries(tree.spriteCoords ?? {})) {
    if (!allowed.test(file)) continue;
    for (const [key, sprite] of Object.entries(atlas ?? {})) {
      const { x, y, w, h } = sprite ?? {};
      if (![x, y, w, h].every(n => valid(n) && n <= 32768) || !w || !h) continue;
      cache.set(key, { file, x, y, w, h });
    }
  }
  function lookup(key) {
    const icon = cache.get(key);
    if (icon) assets[icon.file] = '/api/tree-asset/' + version + '/' + icon.file;
    return icon;
  }
  return { lookup, assets };
}

const artwork = {
  normal: ['Normal', 37, 54],
  notable: ['Notable', 54, 80],
  keystone: ['Keystone', 82, 120],
  jewel: ['Socket', 76, 76],
  mastery: ['', 380, 0],
  start: ['', 37, 1],
  ascendancyStart: ['', 0, 50]
};

/** Add icon and frame sizes to a display node without changing the PoB2 record. */
export function decorate(node, n, tree, lookup) {
  const { type } = node;
  const [key, iconSize, frameSize] = artwork[type];
  node.iconSize = n.containJewelSocket ? 80 : iconSize;
  node.frameSize =
    n.ascendancyName && type === 'normal'
      ? 80
      : n.ascendancyName && type === 'notable' && !n.containJewelSocket
        ? 100
        : frameSize;
  if (type === 'start') return;
  if (type === 'ascendancyStart') {
    const image = lookup('AscendancyMiddle');
    if (image) node.frame = { active: image, inactive: image };
    return;
  }
  node.icon = lookup(n.isOnlyImage ? n.activeEffectImage : n.icon);
  const overlay = n.nodeOverlay ?? tree.nodeOverlay?.[key];
  if (overlay) node.frame = { active: lookup(overlay.alloc), inactive: lookup(overlay.unalloc) };
}

/** Position class and ascendancy artwork relative to the active class origin. */
export function backgrounds(base, asc, origin, lookup) {
  const results = [];
  function add(image, geometry, center = geometry, rotation = 0) {
    if (!geometry || !center || !finite(center.x, center.y, geometry.width, geometry.height)) return;
    const icon = lookup(image);
    if (icon)
      results.push({
        icon,
        x: center.x,
        y: center.y,
        width: 2 * geometry.width,
        height: 2 * geometry.height,
        rotation
      });
  }
  const bg = base?.background;
  if (bg) {
    add(asc?.background?.image ?? bg.image, bg);
    if (origin)
      add('BGTreeActive', bg.active, bg, Math.PI / 2 + Math.atan2(origin.y - bg.y, origin.x - bg.x));
    add('BGTree', bg.bg, bg);
  }
  if (asc?.background) add(asc.background.image, asc.background);
  return results;
}
