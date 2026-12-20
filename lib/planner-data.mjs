import { lstat, open } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { gemId, uint } from './planner-format.mjs';

const maxDataBytes = 8 * 1024 * 1024;

// PoB2 writes generated Lua tables. Read only the expected text fields, never execute Lua.
async function dataFile(install, filename) {
  if (!install || !isAbsolute(install) || /^[\\/]{2}/.test(install)) return '';
  let file;
  try {
    const directory = join(install, 'Data');
    const path = join(directory, filename);
    if (!(await lstat(directory)).isDirectory()) return '';
    const info = await lstat(path);
    if (!info.isFile() || info.size > maxDataBytes) return '';
    file = await open(path, 'r');
    const bytes = Buffer.alloc(info.size);
    for (let offset = 0; offset < bytes.length; ) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) return '';
      offset += bytesRead;
    }
    const after = await file.stat();
    if (
      after.dev !== info.dev ||
      after.ino !== info.ino ||
      after.size !== info.size ||
      after.mtimeMs !== info.mtimeMs ||
      after.ctimeMs !== info.ctimeMs
    )
      return '';
    return bytes.toString('utf8');
  } catch {
    // A missing or changing catalog disables only the corresponding mappings.
    return '';
  } finally {
    await file?.close();
  }
}

const label = name => name.toLowerCase().replaceAll('’', "'").trim();

function gemIndex(data) {
  const gems = new Map();
  for (const record of data.split(/^\t(?=\[")/m)) {
    const id = /^\t\tgameId = "([^"]+)",?\r?$/m.exec(record)?.[1];
    const name = /^\t\tname = "([^"]+)",?\r?$/m.exec(record)?.[1];
    if (!name || !id || !gemId.test(id)) continue;
    const key = label(name);
    const support = /^\s*(?:support = true|gemType = "Support"),?\r?$/m.test(record);
    const unavailable = /^\s*(?:meta = true|Tier = 0),?\r?$/m.test(record);
    // Multiple item-granted skills can share a name, such as Parry.
    if (!gems.has(key)) gems.set(key, { id, support, unavailable });
    else if (gems.get(key)?.id !== id) gems.set(key, null);
  }
  return { size: gems.size, get: name => gems.get(label(name)) };
}

function slotIndex(data) {
  const slots = new Map();
  const pattern = /\["([\w ]+)"\]\s*=\s*\{\s*id\s*=\s*"(\w+)",\s*slot_x\s*=\s*(\d+)\s*\}/g;
  for (const [, name, id, x] of data.matchAll(pattern)) {
    if (id.length <= 100 && uint(Number(x))) slots.set(name, { inventory_id: id, slot_x: Number(x) });
  }
  return slots;
}

/** Read the two local ID catalogs independently so a partial installation can still export. */
export async function plannerCatalogs(install) {
  const [gems, slots] = await Promise.all([
    dataFile(install, 'Gems.lua'),
    dataFile(install, 'InventorySlots.lua')
  ]);
  return { gems: gemIndex(gems), slots: slotIndex(slots) };
}
