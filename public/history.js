import { btn, esc, date, fields, heading, icon, rows } from './views.js';

/** Show read-only snapshots with explicit restore actions for the selected build. */
export function historyView(b, summary = '') {
  return `${heading('History', b.history.length ? btn('restore', 'Undo last edit', 'hist', '', b.history[0].id) : '', 'Restore an earlier build edit here. Compare previous passive plans in Passives.')}
 ${summary}
 ${
   b.history.length
     ? b.history
         .map(
           h => `<section class="ref"><div class="flex"><strong>${esc(h.reason)}</strong><small>${date(h.date)}</small></div>
 <p>${h.changed.map(k => esc(fields[k] || k)).join(' · ')}</p>
 ${h.sourceNames.length ? `<p class="hint">From ${esc(h.sourceNames.join(', '))}</p>` : ''}
 <details><summary>Before this edit</summary>${rows(h.snapshot)}${btn('restore', 'Restore this version', 'hist', '', h.id)}</details></section>`
         )
         .join('')
     : `<div class="empty">${icon('hist', 28)}<h3>No edits yet</h3><p>Your last 60 edits will appear here.</p></div>`
 }`;
}
