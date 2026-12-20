import { randomUUID } from 'node:crypto';
import { keys, pick, profile, check, now } from './build-profile.mjs';
import { linkKey } from './source-links.mjs';
import { validateResearch } from './research-report.mjs';

export function propose(b, starter = false) {
  const r = b.research;
  check(r && keys.every(k => b[k] === r.profile[k]), 'Your build has changed. Run a new search first.');
  const refs = selectReportSources(b, r.sourceIds);
  const sourceNames = refs.map(s => s.title);
  const meta = { provider: 'codex', sourceNames, date: now(), starter };
  b.messages.push({
    ...meta,
    id: randomUUID(),
    role: 'assistant',
    content: r.answer,
    changes: r.changes,
    checks: r.checks,
    status: Object.keys(r.changes).length ? 'pending' : 'answer',
    research: true
  });
  b.messages = b.messages.slice(-60);
}
function selectReportSources(b, ids) {
  const refs = ids.map(id => b.sources.find(s => s.id === id));
  check(refs.every(Boolean), 'A source has been removed. Run a new search first.');
  return refs;
}
/** Keep stable source IDs when a new report cites an existing player reference. */
export function storeReport(b, result, origin, date) {
  const sourceIds = [];
  for (const hit of [...result.sources].reverse()) {
    const key = linkKey(hit.link);
    const old = b.sources.find(s => s.research && linkKey(s.link) === key);
    const source = {
      id: old?.id || randomUUID(),
      created: old?.created || date,
      title: (hit.author + ' · ' + hit.title).slice(0, 120),
      kind: 'note',
      link: hit.link,
      summary: hit.tip,
      text: hit.tip + '\n' + hit.tradeoff,
      fields: {},
      warnings:
        hit.evidence === 'cited' ? ['Codex supplied this link. Verify it before relying on the advice.'] : [],
      research: { ...pick(hit, ['author', 'stage', 'patch', 'tip', 'tradeoff', 'evidence']), date }
    };
    if (old) b.sources.splice(b.sources.indexOf(old), 1);
    b.sources.unshift(source);
    sourceIds.unshift(source.id);
  }
  check(b.sources.length <= 80, 'There are too many saved sources. Remove old references and try again.');
  for (const m of b.messages) if (m.research && m.status === 'pending') m.status = 'outdated';
  // Player build research can replace the displayed report without retiring the
  // most recent passive update or its undo. Avoid duplicating profile text.
  if (b.research?.snapshot) {
    b.lastPlanReview = {
      ...pick(b.research, [
        'origin',
        'date',
        'snapshot',
        'searches',
        'treePicks',
        'passivePool',
        'invalidPicks',
        'planUpdate'
      ]),
      profile: { goal: b.research.profile?.goal ?? b.goal }
    };
  }
  b.research = {
    origin,
    date,
    profile: profile(b),
    sourceIds,
    ...pick(result, ['answer', 'checks', 'changes', 'searches'])
  };
}
export function loadCapture(b, capture, origin = 'session') {
  check(
    keys.every(k => b[k] === capture.build[k]),
    'This research belongs to a different build revision.'
  );
  const urls = new Set(capture.urls.map(linkKey));
  check(
    urls.size && Number.isInteger(capture.searches) && capture.searches > 0,
    'No recorded search activity.'
  );
  const report = validateResearch(b, capture.result, { urls, searches: capture.searches });
  storeReport(b, report, origin, new Date(capture.date).toISOString());
}
