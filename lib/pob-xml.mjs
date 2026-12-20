import { inflateSync } from 'node:zlib';
import { MAX_BYTES, tooLarge } from './import-limits.mjs';

export const malformed = () =>
  new Error('Invalid Path of Building XML. Paste a complete export or XML file.');

/** Return undefined for plain text. Reject incomplete or oversized PoB codes. */
export function decodeExport(text) {
  const code = text.replace(/\s/g, '');
  if (!/^[A-Za-z0-9_+/-]{32,}={0,2}$/.test(code)) return;
  const bytes = Buffer.from(code, 'base64url');
  if (bytes[0] !== 0x78 || bytes.readUInt16BE(0) % 31 !== 0) return;
  try {
    return inflateSync(bytes, { maxOutputLength: MAX_BYTES }).toString('utf8').trim();
  } catch (error) {
    if (error.code === 'ERR_BUFFER_TOO_LARGE') throw tooLarge();
    throw new Error('Could not unpack this export. Copy the complete Path of Building code.');
  }
}

function decodeXml(text) {
  const entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
  return text.replace(/&(amp|quot|apos|lt|gt|#\d+|#x[\da-fA-F]+);/g, (_, entity) => {
    if (entity[0] !== '#') return entities[entity];
    const cp = entity[1] === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    if (cp < 1 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) throw malformed();
    return String.fromCodePoint(cp);
  });
}

// Only the XML subset emitted by PoB. Read quoted attributes and literal item text.
// Never process document types, external references, or custom entities.
function readXml(xml) {
  const doc = { children: [] };
  const stack = [doc];
  let i = 0,
    nodes = 0;
  const tag = /<(\/?)([A-Za-z_][\w.:-]*)/y;
  const attr = /\s+([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
  const end = /\s*(\/?)>/y;
  function take(pattern) {
    pattern.lastIndex = i;
    const match = pattern.exec(xml);
    if (match) i = pattern.lastIndex;
    return match;
  }
  function through(delimiter, skip) {
    const start = i + skip;
    const stop = xml.indexOf(delimiter, start);
    if (stop < 0) throw malformed();
    i = stop + delimiter.length;
    return xml.slice(start, stop);
  }
  while (i < xml.length) {
    const parent = stack.at(-1);
    if (xml.startsWith('<!--', i)) {
      through('-->', 4);
      continue;
    }
    if (i === 0 && xml.startsWith('<?xml ', i)) {
      through('?>', 6);
      continue;
    }
    if (xml.startsWith('<![CDATA[', i) || xml[i] !== '<') {
      let text;
      if (xml[i] === '<') text = through(']]>', 9);
      else {
        const start = i;
        i = xml.indexOf('<', start);
        if (i < 0) i = xml.length;
        text = decodeXml(xml.slice(start, i));
      }
      if (parent === doc && text.trim()) throw malformed();
      if (parent.name === 'Item') parent.text += text;
      continue;
    }
    const match = take(tag);
    if (!match) throw malformed();
    const [, closing, name] = match;
    if (closing) {
      if (name !== parent.name || take(end)?.[1] !== '') throw malformed();
      stack.pop();
      continue;
    }
    if (++nodes > 60000 || stack.length > 64) throw new Error('This XML file is too complex to preview.');
    const node = { name, attrs: Object.create(null), children: [], text: '' };
    let count = 0;
    for (let a = take(attr); a; a = take(attr)) {
      if (++count > 256 || Object.hasOwn(node.attrs, a[1])) throw malformed();
      node.attrs[a[1]] = decodeXml(a[2] ?? a[3]);
    }
    const close = take(end);
    if (!close) throw malformed();
    parent.children.push(node);
    if (!close[1]) stack.push(node);
  }
  if (stack.length !== 1 || doc.children.length !== 1) throw malformed();
  return doc.children[0];
}

/** Select direct children only, ignoring untrusted nested names. */
export const children = (node, name) => node?.children.filter(c => c.name === name) ?? [];
export const label = value => value?.trim().replace(/\s+/g, ' ');

/** Resolve an active set without falling back to another explicitly deselected set. */
export function activeSet(parent, name, warnings) {
  const sets = children(parent, name);
  if (!sets.length) return parent;
  const id = parent.attrs['active' + name];
  if (!id) return sets[0];
  const selected = sets.find(s => s.attrs.id === id);
  if (!selected) warnings.push('The selected ' + name + ' was missing. Its details were skipped.');
  return selected;
}

/** Read one PoB document and reject exports belonging to another game. */
export function readPobDocument(game, xml) {
  const root = readXml(xml);
  const version = { PathOfBuilding: 1, PathOfBuilding2: 2 }[root.name];
  if (version !== 1 && version !== 2) throw malformed();
  const isPoE = /^(?:path\s*of\s*exile|poe)(?=\b|[12])/i.test(game);
  const second = /^(?:path\s*of\s*exile|poe)\s*(?:2|ii)\b/i.test(game);
  if (!isPoE || version !== (second ? 2 : 1)) {
    throw new Error('This export is for Path of Exile ' + version + '. Choose the matching game.');
  }
  const buildNode = children(root, 'Build')[0];
  const build = buildNode?.attrs;
  if (!build) throw malformed();
  return { root, version, buildNode };
}
