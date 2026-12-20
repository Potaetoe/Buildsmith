import { usage } from './report-evidence.js';
import { measurement } from './report-measurements.js';
import { btn, date, esc, fields, icon, sourceLink } from './views.js';

const bylines = {
  campaign: 'Included campaign research · matched to your snapshot',
  live: 'Live Codex search',
  starter: 'Included research',
  session: 'Codex workspace research'
};

/** A proposal belongs to the exact import and editable fields used for its review. */
export function staleReport(build) {
  const report = build.research;
  if (!report) return false;
  if (report.snapshot && report.snapshot !== build.character?.date) return true;
  return Object.entries(report.profile || {}).some(([key, value]) => build[key] !== value);
}

/** Render a field-by-field preview shared by reviews and local source imports. */
export function proposal(message, build) {
  if (message.status !== 'pending') return '';
  const changes = Object.entries(message.changes || {}).filter(([key]) => Object.hasOwn(fields, key));
  if (!changes.length) return '';
  const rows = changes.map(
    ([key, value]) => `<label class="change">
    <span><input type="checkbox" checked value="${esc(key)}">${fields[key]}</span>
    <del>${esc(build[key] || 'Empty')}</del><ins>${esc(value || 'Clear this field')}</ins>
  </label>`
  );
  return `<div class="proposal" id="p-${esc(message.id)}">${rows.join('')}
    <div class="flex">${btn('apply', 'Apply selected', 'check', 'solid', message.id)}
      ${btn('dismiss', 'Dismiss', '', 'plain', message.id)}</div>
  </div>`;
}

/** Only show the pending changes tied to the visible answer. */
export function reviewFields(build, report) {
  if (staleReport(build)) return '';
  const pending = build.messages?.findLast(
    message =>
      message.status === 'pending' &&
      (report.origin === 'starter' ? message.starter : message.research) &&
      message.content === report.answer
  );
  const form = pending && proposal(pending, build);
  return form ? `<details><summary>Review suggested changes</summary>${form}</details>` : '';
}

/** Lead with one short paragraph while preserving the complete saved answer. */
export function reviewSummary(answer) {
  const full = String(answer || '').trim();
  const first = full.split(/\r?\n/, 1)[0];
  const lead = first.length > 360 ? first.slice(0, 350).replace(/\s+\S*$/, '') + '…' : first;
  const details =
    lead === full
      ? ''
      : `<details><summary>Full review</summary><p class="preserve">${esc(full)}</p></details>`;
  return `<p class="preserve">${esc(lead)}</p>${details}`;
}

function adviceCard(source) {
  const info = source.research || {};
  const prefix = info.author + ' · ';
  const title = source.title.startsWith(prefix) ? source.title.slice(prefix.length) : source.title;
  const byline = [
    info.author,
    info.patch && info.patch !== 'unknown' ? 'Patch ' + info.patch : 'Patch unconfirmed',
    info.evidence === 'cited' && 'Check link manually'
  ]
    .filter(Boolean)
    .join(' · ');
  return `<article class="ref tip">
    <div class="flex wrap tip-line"><strong>${esc(title)}</strong>${sourceLink(source)}</div>
    <p class="byline">${esc(byline)}</p>
    <p class="preserve">${esc(info.tip || source.summary || source.text)}</p>
    ${info.tradeoff ? `<p class="hint">${esc(info.tradeoff)}</p>` : ''}
    ${btn('tip', 'Save tip to notes', 'book', '', source.id)}
  </article>`;
}

function adviceGroups(sources) {
  if (!sources.length) return '';
  const groups = { now: 'Try now', later: 'Save for later', reference: 'Mechanics & references' };
  const sections = Object.entries(groups).map(([stage, title]) => {
    const group = sources.filter(source => {
      const key = source.research?.stage;
      return (Object.hasOwn(groups, key) ? key : 'reference') === stage;
    });
    return group.length
      ? `<section class="tip-group ${stage}"><h3>${esc(title)}</h3>${group.map(adviceCard).join('')}</section>`
      : '';
  });
  return `<details class="ref"><summary>Player advice and sources (${sources.length})</summary>${sections.join('')}</details>`;
}

/** Render the current review with plan controls provided by the workspace. */
export function researchView(build, { plan = '' } = {}) {
  const report = build.research;
  const { sourceIds = [], origin, pob, checks = [] } = report;
  const sources = sourceIds.map(id => build.sources?.find(s => s.id === id)).filter(Boolean);
  const missing = sourceIds.length - sources.length;
  const stale = staleReport(build);
  const title =
    report.snapshot && origin === 'live' ? 'Improve my build' : bylines[origin] || 'Saved research';
  const starter =
    origin === 'starter' &&
    !stale &&
    Object.keys(report.changes || {}).length &&
    !build.messages?.some(message => message.starter && message.status === 'pending');
  return `<section class="ref report">
    <div class="flex wrap report-meta">${icon('spark', 16)}<strong>${esc(title)}</strong>
      <span>${esc(date(report.date))}</span>${report.searches > 0 && origin === 'live' ? usage(report) : ''}
    </div>
    ${stale ? '<p class="stale">Your build has changed since this search. Run it again for an updated plan.</p>' : ''}
    ${reviewSummary(report.answer)}
    ${measurement(pob, report.answer, !stale)}
    ${!stale && pob?.costs?.length ? '<details data-rotation="review"></details>' : ''}
    ${reviewFields(build, report)}
    ${starter ? btn('proposeStarter', 'Review starter changes', 'arrow', 'outline') : ''}
    ${
      checks.length
        ? `<details class="checks"><summary>What to verify in game (${checks.length})</summary>
      <ul class="lines">${checks.map(item => `<li>${esc(item)}</li>`).join('')}</ul></details>`
        : ''
    }
    ${missing ? `<small>${missing === 1 ? 'One source has' : missing + ' sources have'} been removed from this build.</small>` : ''}
  </section>${plan}${adviceGroups(sources)}`;
}
