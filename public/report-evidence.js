import { esc, sourceLink } from './views.js';

const labels = {
  live: 'Official release',
  upcoming: 'Official announcement',
  demonstration: 'Player demonstration',
  discovery: 'Community discovery',
  theory: 'Community theory'
};

/** Describe only sources that were observed during this search. */
export function evidence(sources) {
  const live = sources.filter(s => s?.evidence === 'observed' && !s.cached && !s.supersededBy);
  if (live.some(s => s.status === 'live' && s.summary)) return 'Dated GGG release linked';
  if (live.some(s => ['discovery', 'demonstration'].includes(s.status)))
    return 'Community evidence · check in game';
  return live.length ? 'Unconfirmed interpretation' : 'No live link verified';
}

/** Show a cited source with attribution, date and any later correction. */
export function newsSource(source) {
  const meta = [
    labels[source.status],
    source.author,
    source.published,
    source.patch && source.patch !== 'unknown' && 'Patch ' + source.patch,
    source.cached && 'Previously reviewed',
    source.evidence === 'observed' && 'Link in search record',
    source.evidence === 'cited' && 'Check link manually'
  ]
    .filter(Boolean)
    .join(' · ');
  return `<div class="news-source"><div><strong>${esc(source.title)}</strong>
    ${meta ? `<small>${esc(meta)}</small>` : ''}
    ${source.summary ? `<p>${esc(source.summary)}</p>` : ''}
    ${source.supersededBy ? `<p class="stale">Superseded by ${esc(source.supersededBy)}</p>` : ''}
  </div>${sourceLink(source)}</div>`;
}

/** Show completed web actions and reused notes, without estimating cost. */
export function usage({ searches, usage }) {
  if (!Number.isFinite(searches)) return '';
  const limit = usage?.limit ? ' of ' + esc(usage.limit) : '';
  const shared = usage?.provided;
  const notes = shared
    ? `<span>${esc(shared)} saved source note${shared === 1 ? '' : 's'} shared</span>`
    : '';
  return `<span>${searches}${limit} searches</span>${notes}`;
}

// Only the two checklist sources may be presented as patch inventory links.
function patchLink(url, label) {
  const allowed =
    /^https:\/\/(?:pathofexile2\.com\/community\/(?:post\/\d+|patch-notes\/new)|waypost\.gg\/poe-2\/patch-notes)$/;
  if (!allowed.test(url)) return esc(label);
  return `<a class="origin" target="_blank" rel="noopener noreferrer" href="${esc(url)}">${esc(label)}</a>`;
}

function changedReferences(changes) {
  if (!changes?.length) return '';
  const rows = changes.map(
    c => `<li>${c.kind === 'new' ? 'New' : 'Revised'} · ${patchLink(c.link, c.label)}</li>`
  );
  return `<details><summary>New or revised references (${changes.length})</summary>
    <p>These links changed in the index. Check the original posts before changing your plan.</p>
    <ul class="lines">${rows.join('')}</ul></details>`;
}

/** Render the patch inventory separately from the interpretation of a change. */
export function patchCoverage(audit) {
  if (!audit) return '';
  const { posts = [], additional = [], corrections = [], tracked } = audit;
  const labels = new Map(posts.map(post => [post.link, post.label]));
  const anchor = url => patchLink(url, labels.get(url) || 'Post ' + String(url).split('/').pop());
  const correctionList = corrections.map(c => {
    const status = c.checked ? 'Checked ' + esc(c.checked) : 'Codex interpretation';
    return `<p><strong>${status}</strong> · ${anchor(c.from)} → ${anchor(c.to)}<br>${esc(c.topic)}</p>`;
  });
  const checklist = posts.map(
    p =>
      `<li>${anchor(p.link)} · ${esc(p.state)}${p.absent ? ' · Missing from Waypost' : ''}<br>${esc(p.topic)}</li>`
  );
  return `${audit.notice ? `<p class="hint">${esc(audit.notice)}</p>` : ''}
    ${changedReferences(audit.changes)}
    <details><summary>Patch checklist and corrections</summary>
      ${Number.isInteger(tracked) ? `<p>Tracking ${tracked} Waypost summaries. Verify revisions with GGG.</p>` : ''}
      <p>${patchLink(audit.forum, 'GGG patch forum')} · ${patchLink(audit.discovery, 'Waypost index')}
        ${audit.available && posts.length ? ' · ' + esc(audit.matched) + ' matching links' : ''}</p>
      ${correctionList.join('')}
      ${
        posts.length
          ? `<p>Observed means the search record included the link and Codex summarized the post. It does not verify every edit.</p>
        <ul class="lines">${checklist.join('')}</ul>`
          : ''
      }
      ${
        additional.length
          ? `<p>Other Waypost links may include announcements. Verify their contents separately.</p>
        <ul class="lines">${additional.map(url => `<li>${anchor(url)}</li>`).join('')}</ul>`
          : ''
      }
    </details>`;
}
