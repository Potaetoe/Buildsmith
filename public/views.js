const esc = value =>
  String(value ?? '').replace(
    /[&<>"']/g,
    ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]
  );
const fields = {
  className: 'Class / ascendancy',
  level: 'Level',
  goal: 'Goal',
  skills: 'Skills',
  rotation: 'Rotation',
  gear: 'Equipment',
  passives: 'Passive tree',
  notes: 'Notes'
};
const icons = {
  settings:
    'M10 3h4l.6 2.2L17 6.5l2.2-.6 2 3.4-1.6 1.6v2.2l1.6 1.6-2 3.4-2.2-.6-2.4 1.3L14 21h-4l-.6-2.2L7 17.5l-2.2.6-2-3.4 1.6-1.6v-2.2L2.8 9.3l2-3.4 2.2.6 2.4-1.3ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  back: 'M20 12H4l7 7m-7-7 7-7',

  news: 'M5 5h16v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9h2m2-4v14a2 2 0 0 1-2 2M10 9h7m-7 4h7m-7 4h4',
  search: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0Zm-2.5 5.5 6 6',
  people:
    'M15 21v-2a6 6 0 0 0-12 0v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0Zm4-4a4 4 0 0 1 0 8m1 3a6 6 0 0 1 3 5v2',
  refresh: 'M21 4v6h-6M3 20v-6h6m-6 0a9 9 0 0 0 16 4m2-8A9 9 0 0 0 5 6',
  filter: 'M3 4h18L14.5 12v6L9.5 21V12Z',
  external: 'M14 3h7v7M21 3l-11 11m0-10H4v16h16v-6',
  plus: 'M12 5v14M5 12h14',
  down: 'm6 9 6 6 6-6',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  bolt: 'M13 2 4 14h7l-1 8 10-13h-8Z',
  edit: 'm4 16 12-12 4 4-12 12H4Zm10-10 4 4',
  check: 'm4 12 5 5L20 6',
  book: 'M4 18V5q0-2 2-2h13v18H6a2 2 0 0 1 0-4h13M8 7h7m-7 4h4',
  copy: 'M9 9h12v12H9zM15 6V3H3v12h3',
  export: 'M4 15v5h16v-5M12 3v12m-5-5 5 5 5-5',
  import: 'M4 15v5h16v-5M12 15V3M7 8l5-5 5 5',
  close: 'm6 6 12 12M6 18 18 6',
  sword: 'm3 3 5 1 11 12-3 3L4 8ZM13 20l7-7m-2 5 4 4M17 9l3-2 1-4-5 1-2 3M8 14l-4 4m-1-5 8 8m-5-3-4 4',
  target: 'M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 9-9m-1 5h-4V4',
  shield: 'm12 2 8 4v6q0 6-8 10-8-4-8-10V6Zm0 2v15',
  grid: 'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z',
  flow: 'm3 6 6 6-6 6m10-12 6 6-6 6',
  hist: 'M3 10a9 9 0 1 1 2 8M3 4v6h6m3-3v5l4 3',
  archive: 'M3 4h18v4H3zm2 4v12h14V8m-10 4h6',
  send: 'M12 20V4m-7 7 7-7 7 7',
  link: 'm9 15 6-6M7 10l-3 3a5 5 0 0 0 7 7l3-3m-4-10 3-3a5 5 0 1 1 7 7l-3 3',
  pc: 'M2 4h20v13H2zm7 17h6m-3-4v4',
  stop: 'M5 5h14v14H5z',
  spark: 'M10 3q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9ZM19 2v6m-3-3h6m-3 12v4m-2-2h4',
  tree: 'M12 6v5m-6 5v-5h12v5M10 3h4v4h-4zM4 16h4v4H4zm12 0h4v4h-4z',
  dots: 'M5 12h.1m6.8 0h.1m6.8 0h.1',
  trash: 'M4 6h16m-14 0 1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7',
  file: 'M6 2h8l5 5v15H6zM14 2v6h5M9 13h7m-7 4h5',
  help: 'M21 12A9 9 0 1 1 3 12a9 9 0 1 1 18 0M9 9a3 3 0 1 1 4 3q-1 0-1 2m0 3h.1'
};
const icon = (id, n = 17) =>
  `<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${id === 'dots' ? 3.5 : 1.7}" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[id]}"/></svg>`;
const btn = (act, label, ic = '', cls = '', value = '', tip = '') =>
  `<button type="button" data-act="${act}" data-value="${esc(value)}" class="${cls}" ${tip ? `title="${esc(tip)}" aria-label="${esc(tip)}"` : ''}>${ic ? icon(ic) : ''}${esc(label)}</button>`;
const date = t =>
  new Date(t).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
const kinds = { pob: 'Path of Building', template: 'Build details', link: 'Bookmark', note: 'Player tip' };
const canFilter = b => /^(?:path of exile 2|poe\s?2)$/i.test(b?.game?.trim());
const heading = (title, tools = '', hint = '') =>
  `<header class="section-head"><div class="bar wrap"><h2>${esc(title)}</h2>${tools ? `<div class="flex wrap">${tools}</div>` : ''}</div>${hint ? `<p class="hint">${esc(hint)}</p>` : ''}</header>`;
const reviewButton = (cls = 'solid') => btn('review-character', 'Improve my build', 'spark', cls);

/** Show the paths and warnings returned by explicit or automatic file placement. */
function fileStatus(files) {
  if (!files) return '';
  const items = Object.entries(files);
  if (!items.length) return '';
  const failed = items.some(([, f]) => f.error);
  const title = failed
    ? 'Check file placement'
    : items.length === 2
      ? 'Planner and filter saved to the PoE2 folder'
      : items[0][0] === 'planner'
        ? 'Planner saved to the PoE2 folder'
        : 'Loot filter saved to the PoE2 folder';
  return `<details class="notice file-status ${failed ? 'failure' : ''}" ${failed || items.length === 1 ? 'open' : ''}><summary>${icon(failed ? 'help' : 'check', 16)}${title}</summary>
 ${items
   .map(
     ([
       kind,
       f
     ]) => `<div class="file-row"><strong>${kind === 'planner' ? 'Planner' : 'Loot filter'} · ${f.error ? 'Could not save' : f.saved ? 'Saved' : 'Already saved'}</strong>
 ${f.error ? `<p>${esc(f.error)}</p>` : `<p>${esc(f.path)}</p><p>Choose <b>${esc(f.name || f.filename.replace(/\.filter$/i, ''))}</b> in PoE2.</p>`}
 ${f.warnings?.length ? `<details><summary>${f.warnings.length} ${f.warnings.length === 1 ? 'check' : 'checks'}</summary>${f.warnings.map(w => `<p>${esc(w)}</p>`).join('')}</details>` : ''}</div>`
   )
   .join('')}</details>`;
}

function sourceLink(s) {
  try {
    const link = new URL(s.link);
    if (!['https:', 'http:'].includes(link.protocol) || link.username || link.password) return '';
    return (
      '<a class="origin" target="_blank" rel="noopener noreferrer" href="' +
      esc(link.href) +
      '">' +
      esc(link.hostname.replace(/^www\./, '')) +
      ' ' +
      icon('external', 14) +
      '</a>'
    );
  } catch {
    return '';
  }
}
const rows = obj =>
  Object.keys(obj)
    .map(
      k =>
        `<div class="row"><small>${fields[k] || esc(k)}</small><div class="preserve">${esc(obj[k] || 'Empty')}</div></div>`
    )
    .join('');

export {
  esc,
  fields,
  icon,
  btn,
  date,
  kinds,
  canFilter,
  heading,
  reviewButton,
  fileStatus,
  sourceLink,
  rows
};
