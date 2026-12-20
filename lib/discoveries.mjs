import { archiveTechniques } from './discovery-plan.mjs';
import { rememberFuture } from './future-techniques.mjs';
import { createHash } from 'node:crypto';
import { publicLink, linkKey } from './source-links.mjs';

// Remember findings, never executable proposals, private fields or the full model transcript.
const gameplay = ['game', 'patch', 'className', 'level', 'skills', 'gear', 'passives', 'rotation', 'goal'];
const clip = (text, max) => (typeof text === 'string' ? text.trim().slice(0, max).toWellFormed() : '');
function basis(build) {
  const data = [build.character?.date, build.treePlan?.date, ...gameplay.map(k => build[k])];
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

function citations(sources) {
  const links = new Map();
  for (const source of sources) {
    if (!source || source.cached) continue;
    try {
      const link = publicLink(source.link);
      links.set(linkKey(link), { title: clip(source.title, 180), link });
    } catch {
      continue;
    }
    if (links.size === 6) break;
  }
  return [...links.values()];
}

function extracts(sources) {
  const notes = [];
  for (const s of sources) {
    if (!s || s.cached || s.supersededBy || ['theory', 'upcoming'].includes(s.status)) continue;
    if ((s.research?.evidence ?? s.evidence) !== 'observed') continue;
    const summary = clip(s.summary, 320);
    if (!summary) continue;
    try {
      const link = publicLink(s.link);
      if (link.length <= 400) notes.push({ link, summary, patch: clip(s.research?.patch ?? s.patch, 80) });
    } catch {
      continue;
    }
  }
  return notes.slice(0, 6);
}

/** Select recent source notes for this setup without adding them to the new search trace. */
export function recentEvidence(build, time = Date.now()) {
  const setup = basis(build),
    seen = new Set(),
    notes = [];
  for (const r of build.discoveries || []) {
    const age = time - Date.parse(r.date);
    if (r.superseded || r.basis !== setup || !(age >= 0 && age < 86400000)) continue;
    for (const note of Array.isArray(r.extracts) ? r.extracts : []) {
      let link;
      try {
        link = publicLink(note?.link);
      } catch {
        continue;
      }
      const key = linkKey(link),
        summary = clip(note.summary, 320);
      if (seen.has(key) || !summary || link.length > 400) continue;
      seen.add(key);
      notes.push({ link, summary, patch: clip(note.patch, 80), date: r.date });
      if (notes.length === 6) return notes;
    }
  }
  return notes;
}

function ideaSummary(idea) {
  const result = {
    title: clip(idea.title, 160),
    change: clip(idea.change, 500),
    rule: clip(idea.rule, 300),
    applicability: idea.applicability
  };
  if (idea.addition) result.addition = clip(idea.addition, 120);
  if (Array.isArray(idea.steps)) result.steps = idea.steps.slice(0, 12).map(step => clip(step, 100));
  return result;
}

function capture(build, report, mode, setup) {
  if (!report?.answer || !report.date) return;
  build.discoveries ??= [];
  const records = build.discoveries;
  if (records.some(r => r.mode === mode && r.date === report.date)) return;
  const ideas = (report.ideas || []).slice(0, 4);
  const ids = [...(report.answerIds || []), ...ideas.flatMap(i => i.sourceIds || [])];
  const sources = report.sourceIds
    ? report.sourceIds.map(id => build.sources?.find(s => s.id === id && s.research))
    : ids.length
      ? ids.map(i => report.sources?.[i])
      : report.sources || [];
  const entry = {
    mode,
    date: report.date,
    patch: clip(report.profile?.patch || build.patch, 80),
    answer: clip(report.answer, 1200),
    ideas: ideas.map(ideaSummary),
    sources: citations(sources),
    extracts: extracts(sources),
    basis: setup,
    verdict: report.verdict,
    superseded: false
  };
  // A missing citation or weaker verdict never retracts a previous finding.
  const retired = new Set(
    (report.sources || [])
      .filter(s => s?.supersededBy && !s.cached && s.status === 'live' && s.evidence === 'observed')
      .map(s => linkKey(s.link))
  );
  if (retired.size && build.pastTechniques)
    build.pastTechniques = build.pastTechniques.filter(
      r => !r.links.length || !r.links.every(link => retired.has(linkKey(link)))
    );
  for (const prior of records) {
    if (retired.size && prior.extracts)
      prior.extracts = prior.extracts.filter(s => !retired.has(linkKey(s.link)));
    if (
      prior.date < entry.date &&
      prior.sources.length &&
      prior.sources.every(s => retired.has(linkKey(s.link)))
    ) {
      prior.superseded = true;
    }
  }
  const duplicate = records.findIndex(
    r =>
      r.mode === mode &&
      r.basis === setup &&
      r.answer === entry.answer &&
      r.verdict === entry.verdict &&
      JSON.stringify(r.ideas) === JSON.stringify(entry.ideas) &&
      JSON.stringify(r.sources) === JSON.stringify(entry.sources)
  );
  if (duplicate >= 0) records.splice(duplicate, 1);
  records.push(entry);
  records.sort((a, b) => b.date.localeCompare(a.date));
  // Bound each category separately so frequent patch checks cannot evict player techniques.
  const category = records.filter(r => r.mode === mode);
  if (category.length > 6) {
    const older = category.slice(1).reverse();
    const expired = older.find(
      r => r.superseded || ['uncertain', 'no-match', 'no-confirmed-impact'].includes(r.verdict)
    );
    const removed = expired || older[0];
    archiveTechniques(build, removed);
    records.splice(records.indexOf(removed), 1);
  }
}

export function remember(build, mode) {
  rememberFuture(build, mode === 'news' ? build.news : undefined);
  const setup = basis(build);
  if (mode === 'news') capture(build, build.news, build.news.mode || 'overview', setup);
  if (mode === 'research')
    capture(build, build.research, build.research.snapshot ? 'review' : 'research', setup);
  for (const record of build.discoveries || []) record.current = record.basis === setup;
}

// Derive a first history for older libraries without writing to disk at startup.
export function restoreDiscoveries(build) {
  if (build.discoveries) return;
  const matches = r =>
    r?.profile && gameplay.every(k => r.profile[k] === build[k]) && r.snapshot === build.character?.date;
  const news = build.news,
    review = build.research;
  if (news) {
    const setup = matches(news) && news.planDate === build.treePlan?.date ? basis(build) : null;
    for (const summary of Object.values(news.summaries || {})) capture(build, summary, summary.mode, setup);
    capture(build, news, news.mode || 'overview', setup);
  }
  if (review?.origin === 'live') {
    capture(build, review, review.snapshot ? 'review' : 'research', matches(review) ? basis(build) : null);
  }
  if (build.discoveries) remember(build);
}

export function discoveryContext(build) {
  const setup = basis(build);
  const entries = (build.discoveries || []).filter(r => !r.superseded);
  // Keep one result per task before using remaining space for specific discoveries.
  const selected = new Set();
  for (const mode of ['impact', 'techniques', 'review', 'research', 'overview']) {
    const found = entries.find(r => r.mode === mode);
    if (found) selected.add(found);
  }
  for (const r of entries) {
    if (selected.size >= 7) break;
    if (r.ideas.length || r.verdict === 'affected') selected.add(r);
  }
  return entries
    .filter(r => selected.has(r))
    .map(r => ({
      mode: r.mode,
      date: r.date,
      patch: r.patch,
      current: r.basis === setup,
      verdict: r.verdict,
      answer: clip(r.answer, 420),
      ideas: r.ideas.slice(0, 3).map(ideaSummary),
      sources: r.sources
        .slice(0, 3)
        .filter(s => s.link.length <= 400)
        .map(s => ({ title: s.title, link: s.link }))
    }));
}
