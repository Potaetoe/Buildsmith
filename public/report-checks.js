import { btn, canFilter, esc, reviewButton } from './views.js';

/** News modes shared by the request controller and the review screen. */
export const checks = {
  impact: {
    label: 'What changed?',
    icon: 'shield',
    description: 'Check how recent patches affect this build.',
    progress: 'Checking patch effects on your build…',
    limit: 6
  },
  techniques: {
    label: 'What am I missing?',
    icon: 'people',
    description: 'Find new techniques other players use.',
    progress: 'Checking Reddit, forums and guides for techniques that fit your build…',
    limit: 12
  },
  overview: { progress: 'Checking league changes, player discoveries and guides…' }
};

function question(mode, ready) {
  const check = checks[mode];
  const description = ready ? 'Ready to recheck · ' + ready.title : check.description;
  return `<div>
    ${btn('explore-news', check.label, check.icon, 'full', mode)}
    <p class="hint">${esc(description)}</p>
    <small>Up to ${check.limit} searches</small>
  </div>`;
}

function buildCheck(build, preferences) {
  if (!build.character) {
    return `<div>${btn('research', 'Find player builds', 'search', 'solid full')}
      <p class="hint">Get advice for your goal.</p></div>`;
  }
  const description = preferences.autoApply
    ? 'Apply compatible passives.' + (preferences.autoExport ? ' Also save the planner and loot filter.' : '')
    : 'Preview ranked upgrades.';
  return `<div>${reviewButton('solid full')}
    <p class="hint">${description}</p>
    <small>Up to 10 searches</small>
  </div>`;
}

/** Render opt-in searches without starting a request or changing the plan. */
export function guidedChecks(build, busy = false, preferences = {}) {
  if (busy || !canFilter(build)) return '';
  if (preferences.cloud === false) {
    return `<p class="hint">Live checks are off. Local tools still work. ${btn('settings', 'Settings', 'grid', 'plain')}</p>`;
  }
  const ready = build.futureTechniques?.find(item => item.missing?.length === 0);
  return `<section class="guided" aria-label="Compare my build">
    <div class="guided-actions">
      ${question('impact')}
      ${question('techniques', ready)}
      ${buildCheck(build, preferences)}
    </div>
    <p class="hint">Each check uses your Codex allowance. Local PoB2 tests are free.</p>
    <details><summary>What gets shared?</summary>
      <p class="hint">Each request sends your setup, PoB2 stats, rotation, goal and relevant discoveries to Codex.
        ${preferences.shareTrials ? 'Linked test outcomes are included.' : ''}
        Recent source notes can be reused for 24 hours.
        ${preferences.autoExport ? 'Saving a plan also writes the planner and loot filter.' : 'Save the planner and loot filter separately.'}
      </p>
    </details>
  </section>`;
}

/** Keep broader searches separate from the three checks with search limits. */
export function moreSearches(build, preferences = {}) {
  if (preferences.cloud === false) return '';
  const poe2 = canFilter(build);
  const players = build.character || !poe2 ? btn('research', 'Find player builds', 'search') : '';
  const news = poe2 ? btn('explore-news', 'Explore game news', 'news', '', 'overview') : '';
  return `<details class="ref"><summary>More searches</summary>
    <div class="flex wrap">${players}${news}</div>
    <p class="hint">These searches use Codex with your setup, goal and rotation. Your plan stays unchanged.</p>
  </details>`;
}
