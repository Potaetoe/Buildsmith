import { checks } from './report-checks.js';
import { evidence, newsSource, patchCoverage, usage } from './report-evidence.js';
import { newsIdeas } from './report-ideas.js';
import { measurement } from './report-measurements.js';
import { btn, date, esc, fields, icon } from './views.js';

function verdict(report) {
  const reason = {
    tracked: 'Already saved for later',
    rotation: report.matched && 'Already in your rotation',
    discovered: 'Already discovered',
    setup: 'Already in your setup'
  }[report.reason];
  const finding = {
    affected: 'A change affects your build',
    reported: 'Players report a possible change',
    'no-confirmed-impact': 'No impact confirmed',
    uncertain: 'The evidence is incomplete',
    future: 'Something to try later',
    'techniques-found': report.ideas?.length > 1 ? 'Techniques to compare' : 'A technique to try',
    'no-match': 'No matching technique found'
  }[report.verdict];
  return reason || finding || 'Research briefing';
}

/** Render an answer with supporting links. Saved reports omit interactive jumps. */
export function newsAnswer(report, interactive = false) {
  const { ideas = [], sources = [], answerIds = [], mode, pob, answer } = report;
  const cited = answerIds.map(i => sources[i]).filter(Boolean);
  const technique = mode === 'techniques';
  const unranked = technique && pob?.tests?.length && !pob.tests.some(t => t.rank);
  const jumps =
    interactive && technique && ideas.length > 1
      ? ideas.map((idea, i) => btn('view-idea', idea.title, 'arrow', 'plain', String(i))).join('')
      : '';
  const text = `<p class="preserve">${esc(answer)}</p>`;
  return `<div role="status"><h3>${esc(verdict(report))}</h3></div>
    <small>${esc(evidence(cited))}</small>
    ${report.verdict === 'reported' ? '<p class="stale">This comes from community reports. Confirm it in official notes or test it before changing your build.</p>' : ''}
    ${text}
    ${unranked ? '<small>PoB2 couldn’t rank this result. Check the trade-offs in game.</small>' : ''}
    ${jumps ? `<div class="idea-jumps">${jumps}</div>` : ''}
    ${measurement(pob, answer)}
    ${cited.length ? `<details><summary>Evidence for this answer (${cited.length})</summary>${cited.map(newsSource).join('')}</details>` : ''}`;
}

function earlierImpact(build, report) {
  if (report.mode !== 'impact' || !['uncertain', 'no-confirmed-impact'].includes(report.verdict)) return '';
  const prior = build.discoveries?.find(
    item =>
      item.mode === 'impact' && item.verdict === 'affected' && item.date !== report.date && !item.superseded
  );
  return prior
    ? `<p class="stale">An earlier check found an impact. See Previous discoveries for the ${esc(date(prior.date))} finding before changing your setup.</p>`
    : '';
}

function importComparison(build) {
  const refresh = build.history?.find(item => item.reason === 'Refreshed from Path of Building 2');
  if (!refresh || !build.character) return '';
  const changed = refresh.changed.filter(key => Object.hasOwn(fields, key) || key === 'patch');
  if (!changed.length) return '';
  const names = changed.map(key => fields[key] || 'Patch');
  const rows = changed.map(
    (key, i) => `<details><summary>Previous ${esc(names[i].toLowerCase())}</summary>
    <p class="preserve">${esc(refresh.snapshot[key] || 'Empty')}</p></details>`
  );
  return `<details><summary>Last PoB2 refresh · ${esc(date(refresh.date))} · ${esc(names.join(', '))}</summary>
    <p>These fields changed when you refreshed the import.</p>${rows.join('')}</details>`;
}

function auditDetails(build) {
  const { mode, audit, coverage, checks = [], ideas = [] } = build.news;
  const details = [
    mode === 'impact' && importComparison(build),
    mode !== 'techniques' && patchCoverage(audit),
    coverage &&
      `<details><summary>Research coverage and gaps</summary><p class="hint">${esc(coverage)}</p></details>`,
    checks.length &&
      `<details><summary>What to verify (${checks.length})</summary>
      <ul class="lines">${checks.map(item => `<li>${esc(item)}</li>`).join('')}</ul></details>`,
    ideas.length && btn('experiment', 'Create experimental copy', 'copy')
  ].filter(Boolean);
  return details.length ? `<details><summary>Evidence and checks</summary>${details.join('')}</details>` : '';
}

function leagueInfo({ league, leagueStart, currentPatch }) {
  const known = value => value && value !== 'unknown';
  return [
    known(league) && league,
    known(leagueStart) && 'Started ' + leagueStart,
    known(currentPatch) && 'Patch ' + currentPatch
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Compare a news report to its original character and passive plan before offering changes. */
export function newsView(build, { files } = {}) {
  const report = build.news;
  const { snapshot, planDate, profile = {}, sources = [] } = report;
  const stale =
    snapshot !== build.character?.date ||
    planDate !== build.treePlan?.date ||
    Object.entries(profile).some(([key, value]) => !['name', 'notes'].includes(key) && build[key] !== value);
  const league = leagueInfo(report);
  return `<section class="ref report">
    <div class="flex wrap report-meta">${icon('news')}<strong>${esc(checks[report.mode]?.label || 'Game news')}</strong>
      <span>${esc(date(report.date))}</span>${usage(report)}</div>
    ${league ? `<p class="hint">${esc(league)}</p>` : ''}
    ${stale ? '<p class="stale">Your build or plan has changed. Run this check again before applying ideas.</p>' : ''}
    ${newsAnswer(report, true)}
    ${!stale && report.pob?.costs?.length ? '<details data-rotation="news"></details>' : ''}
    ${earlierImpact(build, report)}
    ${auditDetails(build)}
  </section>
  ${newsIdeas(build, stale, files)}
  ${sources.length ? `<details class="ref"><summary>All news sources (${sources.length})</summary>${sources.map(newsSource).join('')}</details>` : ''}`;
}
