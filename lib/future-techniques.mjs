import { publicLink, linkKey } from './source-links.mjs';

const key = value =>
  String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const contains = (text, name) => (' ' + key(text) + ' ').includes(' ' + key(name) + ' ');

const gates = [
  ['minStrength', 'Strength', 'Str'],
  ['minDexterity', 'Dexterity', 'Dex'],
  ['minIntelligence', 'Intelligence', 'Int'],
  ['freeSpirit', 'Spirit', 'Spirit Unreserved']
];

// Older saved leads only exposed requirements as text. Recognize explicit numeric thresholds.
function threshold(idea, field, name) {
  const value =
    idea[field] ??
    Number(
      idea.requirements?.match(new RegExp('\\b(\\d{1,3}) (?:free |unreserved )?' + name + '\\b', 'i'))?.[1] ||
        0
    );
  if (!Number.isInteger(value) || value < 0 || value > 999) throw new Error('Invalid technique threshold.');
  return value;
}
export function milestones(idea) {
  function names(values) {
    if (
      !Array.isArray(values) ||
      values.length > 8 ||
      values.some(s => typeof s !== 'string' || !key(s) || s.length > 100 || /[\r\n]|https?:/i.test(s))
    )
      throw new Error('Invalid technique requirement.');
    return [...new Set(values.map(s => s.trim()))];
  }
  const { minLevel = 0, requiredSkills = [], requiredGear = [] } = idea;
  if (!Number.isInteger(minLevel) || minLevel < 0 || minLevel > 100) throw new Error('Invalid level.');
  const needs = Object.fromEntries(gates.map(([field, label]) => [field, threshold(idea, field, label)]));
  return { ...needs, minLevel, requiredSkills: names(requiredSkills), requiredGear: names(requiredGear) };
}

/** List unmet milestones. A missing stat cannot establish that a requirement is met. */
export function missingRequirements(build, gate) {
  const fields = build.character?.fields || build;
  const skills = (fields.skills || '')
    .split('\n')
    .flatMap(line => line.split('[')[0].split('+'))
    .map(name => key(name.split('(')[0]));
  const missing = [];
  if (gate.minLevel && !(Number(fields.level) >= gate.minLevel)) missing.push('Level ' + gate.minLevel);
  for (const name of gate.requiredSkills) if (!skills.includes(key(name))) missing.push(name);
  for (const name of gate.requiredGear) if (!contains(fields.gear, name)) missing.push(name);
  if (
    gate.watchAddition &&
    !skills.includes(key(gate.watchAddition)) &&
    !contains(fields.gear, gate.watchAddition) &&
    !contains(fields.passives, gate.watchAddition)
  ) {
    missing.push(gate.watchAddition);
  }
  const totals =
    build.character?.pobTotals ||
    fields.gear?.split('\n').find(s => s.startsWith('PoB totals (saved configuration) - ')) ||
    '';
  for (const [field, label, stat] of gates) {
    const need = threshold(gate, field, label);
    if (!need) continue;
    const match = totals.match(new RegExp('(?: - |, |^)' + stat + ' (-?\\d+(?:\\.\\d+)?)\\b'));
    if (!match || Number(match[1]) < need)
      missing.push(
        need +
          ' ' +
          (field === 'freeSpirit' ? 'free Spirit' : label) +
          ' (' +
          (match ? match[1] + ' saved' : 'unknown') +
          ')'
      );
  }
  return missing;
}

export function sameTechnique(a, b) {
  const steps = key(a.steps?.join(' '));
  return (
    key(a.title) === key(b.title) ||
    (a.change && key(a.change) === key(b.change)) ||
    (a.steps?.length >= 2 && steps === key(b.steps?.join(' ')) && key(a.addition) === key(b.addition))
  );
}

// Keep pending leads independently of the short report history. Never store executable picks.
export function rememberFuture(build, report, defer = false) {
  let items = build.futureTechniques || [];
  // Rotate eligible reminders through the bounded prompt after successful checks.
  if (report?.mode === 'techniques' && !defer) {
    const included = new Set(
      futureContext(build)
        .filter(item => item.review)
        .map(item => item.date)
    );
    for (const item of items) if (included.has(item.date)) item.lastConsidered = report.date;
  }
  const retired = new Set(
    (report?.sources || [])
      .filter(s => s.supersededBy && s.evidence === 'observed' && s.status === 'live' && !s.cached)
      .map(s => linkKey(s.link))
  );
  if (retired.size) items = items.filter(item => !item.sources.some(s => retired.has(linkKey(s.link))));
  if (report?.mode === 'techniques') {
    for (const idea of report.ideas || []) {
      if (idea.applicability === 'now' && !defer) {
        if (idea.revisitedDate) items = items.filter(item => item.date !== idea.revisitedDate);
        continue;
      }
      if (
        (!defer && idea.applicability !== 'later') ||
        idea.origin !== 'player' ||
        items.some(item => sameTechnique(item, idea))
      )
        continue;
      const sources = idea.sourceIds
        .map(i => report.sources[i])
        .filter(s => s && !s.cached && !s.supersededBy && s.evidence === 'observed');
      if (!sources.some(s => ['demonstration', 'discovery'].includes(s.status))) continue;
      const { title, change, rule, requirements, steps, addition } = idea;
      const watchAddition = defer && idea.applicability === 'now' ? addition : undefined;
      // Reminders use the date as their key. Keep same-report alternatives independently removable.
      let date = report.date;
      while (items.some(item => item.date === date)) date = new Date(Date.parse(date) + 1).toISOString();
      items.push({
        title,
        change,
        rule,
        requirements,
        steps,
        addition,
        ...(watchAddition ? { watchAddition } : {}),
        date,
        patch: build.patch,
        ...milestones(idea),
        sources: sources.slice(0, 4).map(s => ({ title: s.title, link: publicLink(s.link) }))
      });
    }
  }
  for (const item of items) item.missing = missingRequirements(build, item);
  if (items.length || build.futureTechniques) build.futureTechniques = items;
}

export function futureContext(build) {
  const pending = [...(build.futureTechniques || [])].sort((a, b) =>
    (a.lastConsidered || '').localeCompare(b.lastConsidered || '')
  );
  return pending
    .map(item => {
      const { title, steps, addition, requirements, date, patch } = item;
      const missing = missingRequirements(build, item);
      return {
        title,
        steps,
        addition,
        date,
        patch,
        requirements: requirements?.slice(0, 300),
        missing,
        review: missing.length === 0,
        sources: item.sources
          .slice(0, 2)
          .map(s => s.link)
          .filter(s => s.length <= 400)
      };
    })
    .sort((a, b) => Number(b.review) - Number(a.review))
    .slice(0, 12);
}
