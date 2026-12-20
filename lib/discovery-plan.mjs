const key = s =>
  String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const words = s => ' ' + key(s) + ' ';

// Retain a small exclusion list independently of the six detailed reports.
export function archiveTechniques(build, record) {
  if (record.mode !== 'techniques' || record.superseded || !record.ideas?.length) return;
  const older = build.pastTechniques || [];
  const ideas = record.ideas.map(({ title, steps, addition, applicability, change }) => ({
    title,
    steps,
    addition,
    applicability,
    change: change?.slice(0, 220).toWellFormed()
  }));
  build.pastTechniques = [
    { date: record.date, ideas, links: (record.sources || []).map(s => s.link) },
    ...older
  ].slice(0, 16);
}

export function techniqueHistory(build) {
  return [
    ...(build.discoveries || []).filter(r => r.mode === 'techniques' && !r.superseded),
    ...(build.pastTechniques || [])
  ].map(({ date, ideas }) => ({ date, ideas }));
}

export function discoveryPlan(profile, history) {
  const known = history
    .flatMap(r => r.ideas)
    .map(({ title, steps, addition, applicability }) => ({ title, steps, addition, applicability }));
  const names = (profile.skills || '')
    .split('\n')
    .map(line => line.split(/[+([]/)[0].trim())
    .filter(Boolean);
  const used = [...new Set(names)].filter(n => words(profile.rotation).includes(words(n)));
  const count = name => known.filter(i => i.steps?.some(s => key(s) === key(name))).length;
  const focus = used.sort((a, b) => count(a) - count(b)).slice(0, 3);
  return { known, focus };
}

// An identical support on a different skill can be a distinct interaction.
export function sameInteraction(a, b) {
  const steps = i => i.steps?.map(key).filter(Boolean).join('|');
  const target = steps(a);
  if (!target || target !== steps(b) || key(a.addition) !== key(b.addition)) return false;
  return Boolean(a.addition) || a.steps.length >= 2;
}

/** Prefer usable, independently sourced techniques and keep at most three distinct interactions. */
export function shortlist(ideas, sources) {
  function score(idea) {
    const evidence = idea.sourceIds
      .map(i => sources[i])
      .filter(s => s?.evidence === 'observed' && !s.cached && !s.supersededBy);
    const player = evidence.some(s => ['demonstration', 'discovery'].includes(s.status));
    const multipleSites = new Set(evidence.map(s => new URL(s.link).hostname.replace(/^www\./, ''))).size > 1;
    return (
      (idea.applicability === 'now' ? 16 : 0) +
      (idea.revisitedDate ? 8 : 0) +
      (player ? 4 : 0) +
      (multipleSites ? 2 : 0) +
      (idea.confidence === 'low' ? 0 : 1)
    );
  }
  const sorted = ideas.slice().sort((a, b) => score(b) - score(a));
  const picked = [];
  for (const idea of sorted) {
    if (
      picked.some(
        i => i.title === idea.title || key(i.change) === key(idea.change) || sameInteraction(i, idea)
      )
    )
      continue;
    picked.push(idea);
    if (picked.length === 3) break;
  }
  return picked;
}
