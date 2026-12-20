import { lstat, open } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

/** Read a single PoB2 literal table without executing Lua or accepting duplicate keys. */
function parseTree(text) {
  const header = /^\s*return\s*\{/.exec(text);
  const entry =
    /\s*(?:([A-Za-z_]\w*)|\[(?:("(?:[^"\\]|\\.)*")|(\d+))\])\s*=\s*(\{|"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?|true|false)/y;
  const end = /\s*([,}])/y;
  const empty = /\s*\}/y;
  const invalid = () => {
    throw new Error('Unsupported PoB2 tree data.');
  };
  if (!header) invalid();
  let i = header[0].length,
    size = 0;
  function table(depth) {
    if (depth > 24) invalid();
    const data = Object.create(null);
    for (;;) {
      empty.lastIndex = i;
      if (empty.test(text)) {
        i = empty.lastIndex;
        break;
      }
      entry.lastIndex = i;
      const match = entry.exec(text);
      if (!match || ++size > 500000) invalid();
      const key = match[1] ?? match[3] ?? JSON.parse(match[2]),
        value = match[4];
      if (Object.hasOwn(data, key)) invalid();
      i = entry.lastIndex;
      data[key] = value === '{' ? table(depth + 1) : JSON.parse(value);
      end.lastIndex = i;
      const delimiter = end.exec(text);
      if (!delimiter) invalid();
      i = end.lastIndex;
      if (delimiter[1] === '}') break;
    }
    return data;
  }
  const tree = table(0);
  if (
    text.slice(i).trim() ||
    (tree.tree != null && tree.tree !== 'Default') ||
    !tree.nodes ||
    typeof tree.nodes !== 'object'
  )
    invalid();
  return tree;
}

let recent;

/** Load only the requested installed tree version and reuse it until the file changes. */
export async function localTree(installDir, version) {
  if (
    !installDir ||
    !isAbsolute(installDir) ||
    /^[\\/]{2}/.test(installDir) ||
    typeof version !== 'string' ||
    !/^\d{1,2}_\d{1,2}$/.test(version)
  )
    return;
  let path = installDir;
  for (const component of ['TreeData', version]) {
    path = join(path, component);
    if (!(await lstat(path)).isDirectory()) return;
  }
  path = join(path, 'tree.lua');
  const info = await lstat(path);
  if (!info.isFile() || info.size > 12 * 1024 * 1024) return;
  const stamp = info.size + '-' + info.mtimeMs + '-' + info.ctimeMs;
  if (recent?.path === path && recent.stamp === stamp) return recent.tree;
  // The updater may replace the tree while a build is being opened. Never read
  // beyond the checked length, and discard a replacement or interrupted update.
  const handle = await open(path, 'r');
  const bytes = Buffer.alloc(info.size);
  try {
    for (let offset = 0; offset < bytes.length; ) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) return;
      offset += bytesRead;
    }
    const after = await handle.stat();
    if (
      after.ino !== info.ino ||
      after.dev !== info.dev ||
      after.size !== info.size ||
      after.mtimeMs !== info.mtimeMs ||
      after.ctimeMs !== info.ctimeMs
    )
      return;
  } finally {
    await handle.close();
  }
  const tree = parseTree(bytes.toString('utf8'));
  recent = { path, stamp, tree };
  return tree;
}
