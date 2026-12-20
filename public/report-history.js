import { checks } from './report-checks.js';
import { newsSource, usage } from './report-evidence.js';
import { measurement } from './report-measurements.js';
import { newsAnswer } from './report-news.js';
import { reviewSummary } from './report-review.js';
import { btn, date, esc, sourceLink } from './views.js';

const labels = {
  impact: 'Patch',
  techniques: 'Technique',
  review: 'Review',
  research: 'Player builds',
  overview: 'Game news'
};

function references(sources = []) {
  return sources
    .map(source => `<div class="news-source"><span>${esc(source.title)}</span>${sourceLink(source)}</div>`)
    .join('');
}

function previousItem(item) {
  const status = item.superseded
    ? 'Superseded'
    : item.current
      ? 'Saved finding'
      : 'Earlier setup · verify before using';
  const title = [labels[item.mode], date(item.date), item.patch, status].filter(Boolean).join(' · ');
  const ideas = (item.ideas || []).map(
    idea =>
      `<p><b>${esc(idea.title)}</b> · ${esc(idea.change)}</p>${idea.rule ? `<p>${esc(idea.rule)}</p>` : ''}`
  );
  return `<details><summary>${esc(title)}</summary><p class="preserve">${esc(item.answer)}</p>
    ${ideas.join('')}${references(item.sources)}</details>`;
}

/** Do not repeat the currently selected report in the historical list. */
export function previousDiscoveries(build, displayedDate) {
  const items = (build.discoveries || []).filter(item => item.date !== displayedDate);
  if (!items.length) return '';
  return `<details class="ref"><summary>Previous discoveries (${items.length})</summary>
    ${items.map(previousItem).join('')}</details>`;
}

function reminder(item) {
  const missing = item.missing || [];
  const status = missing.length ? 'Waiting for ' + missing.join(', ') : 'Ready to recheck';
  const byline = [item.patch, date(item.date)].filter(Boolean).join(' · ');
  return `<details><summary>${esc(item.title)} · ${esc(status)}</summary>
    <p>${esc(item.change)}</p><p>${esc(item.requirements)}</p>
    <p class="hint">${esc(byline)}</p>${references(item.sources)}
    ${btn('forget-future', 'Stop tracking', 'close', '', item.date)}
  </details>`;
}

/** Bring eligible reminders to the top without changing the saved order. */
export function futureTechniques(build) {
  if (!build.futureTechniques?.length) return '';
  const items = build.futureTechniques.toSorted(
    (a, b) => (a.missing?.length || 0) - (b.missing?.length || 0)
  );
  return `<section class="ref"><h3>Saved for later</h3>${items.map(reminder).join('')}
    <p class="hint">What am I missing? rechecks eligible techniques against live sources. Your plan stays unchanged.</p>
  </section>`;
}

/** Historical answers may include evidence and measurements, never actionable edits. */
export function savedReport(report, mode) {
  const { references, sources = [], ideas = [], checks: warnings = [] } = report;
  const title = checks[mode]?.label || 'Improve my build';
  const answer =
    mode === 'review'
      ? reviewSummary(report.answer) + measurement(report.pob, report.answer)
      : newsAnswer(report);
  const cards = ideas.map(idea => {
    const details = [idea.change, idea.requirements, idea.tradeoff, idea.test].filter(Boolean);
    return `<details><summary>${esc(idea.title)}</summary>${details.map(text => `<p>${esc(text)}</p>`).join('')}</details>`;
  });
  const evidence =
    (references || sources).map(newsSource).join('') + warnings.map(w => `<p>${esc(w)}</p>`).join('');
  return `<section class="ref report">
    <h3>${esc(title)} · ${esc(date(report.date))}</h3>
    ${report.searches ? `<div class="flex wrap report-meta">${usage(report)}</div>` : ''}
    <p class="hint">Read only · Check your current gear and plan before using this older result.</p>
    ${answer}${cards.join('')}
    ${evidence ? `<details><summary>Sources and checks</summary>${evidence}</details>` : ''}
  </section>`;
}
