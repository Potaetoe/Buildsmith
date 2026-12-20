import { fields } from './views.js';

const words = text =>
  ' ' +
  String(text || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim() +
  ' ';
const lines = text =>
  String(text || '')
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean);

function savedTips(b) {
  const seen = new Set(),
    tips = [];
  (b.discoveries || []).forEach((record, i) => {
    if (record.superseded || !record.current) return;
    record.ideas.forEach((tip, j) => {
      if (tip.applicability !== 'now' || seen.has(tip.change)) return;
      seen.add(tip.change);
      if (
        b.futureTechniques?.some(t => t.date === record.date) ||
        b.experiments?.some(t => t.linked && t.change === tip.change)
      )
        return;
      tips.push({ ...tip, ref: 'saved:' + i + ':' + j });
    });
  });
  return tips;
}

/** Compare the original snapshot with saved goals, routines and test results locally. */
export function localChecks(b, focus = 'all') {
  const current = b.character?.fields || b;
  const checks = [];
  const add = (area, message) => checks.push({ area, message });
  const refresh = b.character && b.history?.find(h => h.reason === 'Refreshed from Path of Building 2');
  if (!b.goal?.trim()) add('goal', 'Choose a goal to help guide your next upgrade.');
  if (!current.skills?.trim())
    add('skills', 'No skills listed. Check your skill import before testing a new combo.');
  if (!current.gear?.trim()) add('gear', 'No gear listed. Check your equipment import first.');
  // Item modifiers alone omit tree bonuses, penalties and conditional effects.
  const totals =
    b.character?.pobTotals ||
    lines(current.gear).find(s => s.startsWith('PoB totals (saved configuration) - '));
  const low = totals?.match(/\b(?:Cold|Fire|Lightning|Chaos) Resist -\d+(?:\.\d+)?%/g);
  if (low)
    add(
      'gear',
      'Saved PoB2 totals · ' + low.join(', ') + '. Check your in-game values before changing gear.'
    );
  const ready = b.futureTechniques?.find(t => t.missing?.length === 0);
  if (ready) add('tips', ready.title + ' is ready for a fresh check in Review.');
  for (const tip of savedTips(b))
    checks.push({ area: 'tips', message: 'Saved idea · ' + tip.change, ref: tip.ref });
  if (refresh) {
    const changes = refresh.changed.map(k => fields[k] || k);
    add('changes', 'Last PoB2 refresh · ' + changes.join(', ') + '. See History for the earlier setup.');
  }
  const rotation = words(b.rotation);
  if (current.skills?.trim()) {
    const names = lines(current.skills).map(line =>
      line
        .replace(/^Main - /, '')
        .split(/[+(\[]/)[0]
        .trim()
    );
    const missing = [...new Set(names.filter(name => name && !rotation.includes(words(name))))];
    if (!b.rotation?.trim())
      add('skills', 'Write down your skill order for packs and bosses so you can compare it with new tips.');
    else if (missing.length)
      add(
        'skills',
        'Skills not named in your rotation · ' +
          missing.slice(0, 5).join(', ') +
          (missing.length > 5 ? ' and ' + (missing.length - 5) + ' more' : '') +
          '. Check which ones you use.'
      );
    else
      add('skills', 'Your rotation names all listed skill groups. Check the order and weapon sets in game.');
  }
  const gear = lines(current.gear).filter(line => !line.startsWith('PoB totals'));
  if (gear.length) {
    const previous = lines(refresh?.snapshot?.gear),
      changed = gear.filter(line => !previous.includes(line));
    const slots = changed.map(line => line.split(/ - | — /)[0]).filter(slot => slot.length < 40);
    if (refresh?.changed.includes('gear') && slots.length)
      add('gear', 'New or changed gear lines · ' + slots.slice(0, 5).join(', ') + '.');
    else add('gear', gear.length + ' equipment lines. Compare an item before swapping gear.');
  }
  const plan = b.treePlan;
  if (plan?.base && plan.ids) {
    const original = new Set(plan.base),
      target = new Set(plan.ids);
    const added = plan.ids.filter(id => !original.has(id)).length;
    const removed = plan.base.filter(id => !target.has(id)).length;
    if (added || removed)
      add(
        'plan',
        'Saved tree vs its starting point · ' +
          added +
          ' added, ' +
          removed +
          ' removed. Check points in game.'
      );
  }
  for (const item of b.futureTechniques || []) {
    if (item.missing?.length) add('tips', item.title + ' · Waiting for ' + item.missing.join(', ') + '.');
  }
  if (focus !== 'all') checks.sort((a, b) => Number(b.area === focus) - Number(a.area === focus));
  return checks;
}
