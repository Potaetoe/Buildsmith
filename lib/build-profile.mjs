import { randomUUID } from 'node:crypto';

export const editable = Object.freeze([
  'className',
  'level',
  'goal',
  'skills',
  'rotation',
  'gear',
  'passives',
  'notes'
]);
export const keys = Object.freeze(['name', 'game', 'patch', ...editable]);
export const loadoutFields = Object.freeze(['className', 'level', 'gear', 'skills', 'passives']);
export const now = () => new Date().toISOString();
export const pick = (o, ks) => Object.fromEntries(ks.map(k => [k, o[k]]));
export function check(cond, message) {
  if (!cond) throw new Error(message);
}
export function str(v = '', len = 12000, required = false) {
  check(
    typeof v === 'string' && v.length <= len,
    'Use text up to ' + len.toLocaleString('en-US') + ' characters.'
  );
  const val = v.trim();
  check(!required || val.length, 'Enter a value for each required field.');
  return val;
}
export function field(k, v) {
  const value = str(
    v,
    { name: 100, game: 100, patch: 80, level: 4 }[k] || 12000,
    ['name', 'game'].includes(k)
  );
  if (k === 'level')
    check(
      !value || /^[1-9]\d{0,3}$/.test(value),
      'Use a positive whole number for level, or leave it empty.'
    );
  return value;
}
export function profile(data) {
  return Object.fromEntries(keys.map(k => [k, field(k, data[k])]));
}
export function fresh(data) {
  return {
    ...profile(data),
    id: randomUUID(),
    created: now(),
    updated: now(),
    sources: [],
    history: [],
    messages: [],
    archived: false
  };
}
/** Record the prior editable fields and retire proposals that depend on that version. */
export function revise(b, changes, reason, sourceNames = []) {
  const snap = profile(b),
    next = profile({ ...snap, ...changes });
  check(snap.game === next.game, 'Create a separate build for a different game.');
  const changed = keys.filter(k => next[k] !== snap[k]);
  check(changed.length, 'There are no changes to save.');
  b.history.unshift({ id: randomUUID(), date: now(), reason, sourceNames, changed, snapshot: snap });
  b.history.length = Math.min(b.history.length, 60);
  Object.assign(b, next);
  for (const m of b.messages) if (m.status === 'pending') m.status = 'outdated';
}
