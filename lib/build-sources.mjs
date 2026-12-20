import { randomUUID } from 'node:crypto';
import { parseReference } from './importer.mjs';
import { sourceAction } from './commands.mjs';
import { editable, field, str, profile, now, check } from './build-profile.mjs';

export function preview(game, data) {
  const text = str(data.text, 600000, true);
  const parsed = parseReference({ game, text });
  const fields = {};
  for (const k of editable) if (parsed.fields?.[k]) fields[k] = field(k, parsed.fields[k]);
  return { ...parsed, fields };
}

/** Parse source text locally and attach the resulting fields to the selected build. */
export function addSource(b, d) {
  check(b.sources.length < 80, 'This build already has 80 sources. Remove an unused source first.');
  const p = preview(b.game, d);
  const link = str(d.link || (p.kind === 'link' ? d.text : ''), 2048);
  if (link) {
    let u;
    try {
      u = new URL(link);
    } catch {}
    check(
      u && ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password,
      'Use an http or https source link without credentials.'
    );
  }
  const s = {
    ...p,
    id: randomUUID(),
    created: now(),
    title: str(d.title, 120, true),
    link,
    text: str(d.text, 600000, true)
  };
  b.sources.unshift(s);
  return s;
}
export function compareSource(b, data) {
  check(Array.isArray(data.sourceIds) && data.sourceIds.length === 1, 'Choose one saved source.');
  const source = selectedSource(b, data.sourceIds[0]);
  const result = sourceAction(data.kind, profile(b), source);
  const changes = {};
  for (const k of editable)
    if (Object.hasOwn(result.changes || {}, k)) {
      const v = field(k, result.changes[k]);
      if (b[k] !== v) changes[k] = v;
    }
  const sourceNames = [source.title];
  const checks = (Array.isArray(result.checks) ? result.checks : []).slice(0, 12).map(c => str(c, 4000));
  const meta = { provider: 'commands', kind: data.kind, sourceNames, date: now() };
  b.messages.push({
    ...meta,
    id: randomUUID(),
    role: 'assistant',
    content: str(result.answer, 30000, true),
    changes,
    checks,
    status: Object.keys(changes).length ? 'pending' : 'answer'
  });
  b.messages = b.messages.slice(-60);
}

function selectedSource(b, id) {
  const source = b.sources.find(item => item.id === id);
  check(source, 'That source is no longer available.');
  return source;
}

export function removeSource(b, id) {
  const s = selectedSource(b, id);
  b.sources = b.sources.filter(i => i !== s);
  for (const m of b.messages)
    if (m.status === 'pending' && m.sourceNames.includes(s.title)) m.status = 'outdated';
}
