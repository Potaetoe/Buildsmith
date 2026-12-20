import { coach } from './coach.js';
import { checks, guidedChecks, moreSearches } from './report-checks.js';
import { futureTechniques, previousDiscoveries, savedReport } from './report-history.js';
import { newsView } from './report-news.js';
import { researchView } from './report-review.js';
import { btn, date, esc, heading } from './views.js';

export { checks, guidedChecks };
export { measurement } from './report-measurements.js';
export { proposal, reviewFields, staleReport } from './report-review.js';

function requestNotice(build, progress) {
  if (progress.busy) {
    const message =
      progress.requestMode === 'news'
        ? (checks[progress.newsMode] || checks.overview).progress
        : 'Comparing upgrades with your build…';
    return `<div class="notice progress"><span class="spinner"></span>
      <span role="status">${esc(message)}</span><span role="timer" id="news-elapsed"></span></div>`;
  }
  if (!progress.lastError) return '';
  const previous = build.news || build.research ? ' Your previous report is still here.' : '';
  const retry =
    progress.lastMode === 'research' && progress.preferences?.cloud !== false
      ? btn('retry', progress.lastCharacterReview ? 'Retry review' : 'Retry search', 'refresh')
      : '';
  return `<div class="notice failure" role="alert">${esc(progress.lastError)}${previous}${retry}</div>`;
}

function selection(build, progress) {
  const { news, research } = build;
  // An active report supersedes the archived copy of the same question.
  const available = { ...news?.summaries, ...build.savedChecks };
  if (news?.mode) available[news.mode] = news;
  if (research?.snapshot) available.review = research;
  const modes = ['impact', 'techniques', 'review'].filter(mode => available[mode]);
  const selected = !progress.lastError && modes.includes(progress.savedMode) && available[progress.savedMode];
  const previous = progress.lastMode === 'news' ? news : research;
  const latest = news && (!research || news.date >= research.date) ? news : research;
  const shown = selected || (progress.lastError && previous) || latest;
  const archived = shown && shown !== news && shown !== research;
  const choices = modes.map(mode =>
    btn(
      'saved-check',
      checks[mode]?.label || 'Improve my build',
      'hist',
      shown === available[mode] ? 'chosen' : '',
      mode
    )
  );
  if (archived) choices.unshift(btn('saved-check', 'Latest result', 'refresh'));
  const tabs =
    archived || modes.length > 1 || (modes.length && shown !== available[modes[0]])
      ? `<div class="flex wrap saved-choices"><small>Saved results · Free</small>${choices.join('')}</div>`
      : '';
  return { shown, archived, tabs };
}

function results(build, progress, shown) {
  if (!shown) return '';
  const newsFirst = shown === build.news;
  const main = newsFirst ? newsView(build, progress) : researchView(build, progress);
  const other = newsFirst ? build.research : build.news;
  if (!other) return main;
  const label = newsFirst ? 'Player advice' : checks[other.mode]?.label || 'Game news';
  const alternate = newsFirst ? researchView(build, progress) : newsView(build, progress);
  return `${main}<details class="ref"><summary>${esc(label)} · ${esc(date(other.date))}</summary>${alternate}</details>`;
}

/**
 * Assemble the Review step without starting a live check. Keep archived answers
 * isolated so action buttons cannot silently target another report.
 */
export function discoveries(build, progress = {}) {
  const { busy, preferences, savedMode } = progress;
  const header =
    heading('Review', busy ? btn('stop', 'Stop search', 'stop') : '') + requestNotice(build, progress);
  if (busy) return header;

  const { shown, archived, tabs } = selection(build, progress);
  const previous = previousDiscoveries(build, shown?.date);
  if (archived) return header + tabs + savedReport(shown, savedMode) + previous;

  const quickCheck = coach(build, build.preferences?.coachFocus);
  const actions = guidedChecks(build, false, preferences);
  const report = results(build, progress, shown);
  const included = !shown || ['starter', 'campaign'].includes(shown.origin);
  const live =
    actions && preferences?.cloud !== false
      ? `<details class="ref"><summary>Run another check</summary>${actions}</details>`
      : actions;
  const content = included ? quickCheck + actions + tabs + report : tabs + report + live + quickCheck;
  return header + content + futureTechniques(build) + previous + moreSearches(build, preferences);
}
