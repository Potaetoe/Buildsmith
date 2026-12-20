import { esc, date, icon, btn, fileStatus } from './views.js';

const reviewFor = b => (b.research?.snapshot ? b.research : b.lastPlanReview);

/** Only offer an existing recommendation while its originating import is current. */
export function planSummary(b, session, section, compact = false) {
  if (!b.character) return '';
  const r = reviewFor(b),
    update = r?.planUpdate;
  const relevant =
    !update?.superseded &&
    r?.origin === 'live' &&
    r.snapshot === b.character.date &&
    (!r.profile || r.profile.goal === b.goal);
  // Older reports can mix ordinary and Ascendancy picks. Keep undo accessible.
  const legacy = relevant && r.treePicks?.length && r.passivePool !== 'ordinary';
  const picks = relevant && !legacy ? r.treePicks || [] : [];
  const receipt = session.receipts.read(b);
  const saved = Boolean(b.treePlan);
  const preview = !legacy && update?.status === 'preview';
  const canApply =
    picks.length &&
    (!update || ['blocked', 'undone'].includes(update.status) || (preview && update.added.length));
  const changes = relevant && update?.canUndo ? update.added : [];
  const details = picks.filter(
    p => changes.includes(p.id) || (canApply && (!preview || update.added.includes(p.id)))
  );
  const hasUpdate = relevant && update && (!saved || update.canUndo || update.status !== 'applied');
  const title = legacy
    ? 'This earlier review may mix ordinary and Ascendancy points. Check your plan in Passives.'
    : hasUpdate
      ? update.message
      : canApply
        ? 'The last review has passive suggestions ready to add.'
        : saved
          ? 'Your passive plan is saved separately from your character.'
          : 'Your plan starts with the imported passives.';
  const actions =
    (section !== 'tree' ? btn('tab', 'Passive tree', 'tree', '', 'tree') : '') +
    (canApply ? btn('apply-picks', 'Apply to plan', 'check', 'solid') : '') +
    (relevant && (update?.canUndo || update?.canUndoPrevious)
      ? btn('undo-picks', update.canUndoPrevious ? 'Undo last applied change' : 'Undo plan changes', 'hist')
      : '') +
    (section !== 'tree' ? btn('planner', 'Preview .build', 'export') : '');
  if (compact && !legacy && !canApply && !hasUpdate && !receipt) return '';
  return `<section class="plan-summary ${compact ? 'compact' : ''}">
 <div class="flex plan-label">${icon('tree')}<h3>${preview ? 'Proposed passives' : changes.length ? 'Last saved passive changes' : 'Passive plan'}</h3>${b.treePlan?.date ? `<small>${esc(date(b.treePlan.date))}</small>` : ''}</div>
 <p role="status">${esc(title)}</p>
 ${details.length ? `<details class="picks"><summary>${esc(details.map(p => p.name || 'Passive').join(' · '))}</summary>${details.map(p => `<div><b>${esc(p.name || 'Passive')} · #${esc(p.id)}</b><span>${esc(p.reason)}</span></div>`).join('')}</details>` : ''}
 ${session.keepDraft() ? '<p class="character-warning">Save or discard your tree edits before changing the saved plan.</p>' : ''}
 ${actions ? `<div class="flex wrap">${actions}</div>` : ''}
 ${fileStatus(receipt)}
 </section>`;
}
export function treeReceipt(b, session) {
  const content = planSummary(b, session, 'tree', true);
  if (!content) return '';
  const files = session.receipts.read(b);
  const failed = Object.values(files || {}).some(f => f.error);
  const update = reviewFor(b)?.planUpdate;
  const title = failed
    ? 'Check file placement'
    : !update?.superseded && update?.canUndo
      ? 'Codex updated your plan · Review or undo'
      : !update?.superseded && update?.status === 'undone'
        ? 'Codex changes undone · Review details'
        : files
          ? 'PoE2 files · View placement details'
          : 'Review passive suggestions';
  return `<details class="tree-change" ${failed ? 'open' : ''}><summary>${esc(title)}</summary>${content}</details>`;
}
