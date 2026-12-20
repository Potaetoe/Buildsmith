import { randomUUID } from 'node:crypto';
import { check, now, str } from './build-profile.mjs';

// Resolve a saved tip on the server. Player-authored labels and measurements stay local.
function tipFor(build, ref) {
  const [kind, i, j] = ref.split(':');
  if (/^idea:\d+$/.test(ref)) return build.news?.ideas?.[i];
  if (kind === 'saved' && /^saved:\d+:\d+$/.test(ref)) {
    const record = build.discoveries?.[i];
    if (!record?.superseded) return record?.ideas?.[j];
  }
}

function setup(b) {
  const fields = b.character?.fields || b;
  const revision = b.history?.find(h => h.changed?.some(k => k !== 'notes' && k !== 'name'));
  return {
    level: fields.level,
    patch: fields.patch || b.patch,
    snapshot: b.character?.date,
    plan: b.treePlan?.date,
    revision: revision?.id
  };
}

export function recordExperiment(b, data) {
  const records = b.experiments || [];
  const ref = str(data.ref, 80, true);
  const prior = records.find(item => ref === 'edit:' + item.id);
  if (data.remove === true) {
    check(prior, 'This test is no longer in the log.');
    b.experiments = records.filter(item => item !== prior);
    return;
  }
  check(prior || records.length < 60, 'Your test log is full. Remove an older result to add another.');
  const linked = prior ? prior.linked : ref !== 'new';
  const source = prior || tipFor(b, ref);
  check(!linked || source, 'Choose a tip from the current list.');
  check(['better', 'worse', 'same', 'failed'].includes(data.outcome), 'Choose what happened.');
  const title = linked ? str(source.title, 160, true) : str(data.title, 160, true);
  const result = {
    id: prior?.id || randomUUID(),
    date: prior?.date || now(),
    setup: prior?.setup || setup(b),
    title,
    linked,
    change: linked ? str(source.change, 1500, true) : '',
    outcome: data.outcome,
    measure: str(data.measure, 120),
    notes: str(data.notes, 500)
  };
  b.experiments = [result, ...records.filter(item => item !== prior)];
}

/** Project eligible linked outcomes without personal notes or measurements. */
export function experimentContext(b) {
  const current = setup(b),
    seen = new Set(),
    items = [];
  for (const record of b.experiments || []) {
    if (!record.linked || seen.has(record.change)) continue;
    seen.add(record.change);
    const { patch, level } = record.setup;
    items.push({
      title: record.title,
      change: record.change.slice(0, 300).toWellFormed(),
      outcome: record.outcome,
      patch,
      level,
      current: Object.keys(current).every(k => current[k] === record.setup[k])
    });
    if (items.length === 8) break;
  }
  return items;
}
