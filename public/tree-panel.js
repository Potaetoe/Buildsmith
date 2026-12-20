import { isStart } from './tree-plan.js';
import { isAscendancy } from './passive-rules.js';

const codes = {
  plus: 'M5 12h14 M12 5v14',
  minus: 'M5 12h14',
  wide: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  narrow: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
  fit: 'M4 8V5h3M17 5h3v3M4 16v3h3M17 19h3v-3 M12 8a4 4 0 1 0 .01 0Z',
  search: 'M11 4a7 7 0 1 0 .01 0ZM16 16l5 5',
  download: 'M12 4v11m-5-5 5 5 5-5M4 16v4h16v-4',
  reset: 'M9 5l-4 4 4 4M5 9h9a5 5 0 0 1 0 10h-3'
};
const labels = {
  normal: 'Passive',
  keystone: 'Keystone',
  notable: 'Notable',
  jewel: 'Jewel socket',
  start: 'Class start',
  ascendancyStart: 'Ascendancy start',
  mastery: 'Mastery'
};
const stateLabels = { base: 'Kept', added: 'Added', removed: 'Removed', unallocated: 'Unallocated' };
const marks = { base: '●', added: '+', removed: '−', unallocated: '○' };
const classFor = state => (state === 'added' ? 'pt-add' : state === 'removed' ? 'pt-remove' : '');
const plural = (n, label) => n + ' ' + label + (n === 1 ? '' : 's');
const shorten = text =>
  String(text || '')
    .replace(/<\/?[a-z]+>/gi, '')
    .replace(/\[(?:[^\[\]|]+\|)?([^\[\]|]+)\]/g, '$1')
    .replace(/[{}]/g, '');

export const nodeName = n => n.name || labels[n.type] || 'Node ' + n.id;
export const nodeStats = n => (n.stats || []).map(shorten).filter(Boolean);

export function el(tag, cls, value) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (value !== undefined) node.textContent = String(value);
  return node;
}

function svg(id) {
  return (
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d="' +
    codes[id] +
    '"/></svg>'
  );
}

function control(name, title, icon, text = '') {
  return (
    '<button type="button" data-pt="' +
    name +
    '" title="' +
    title +
    '" aria-label="' +
    title +
    '">' +
    (icon ? svg(icon) : '') +
    text +
    '</button>'
  );
}

/** Render the comparison toolbar, details, change list and save status. */
export function createTreePanel(root, plan, options, focus, { edit, locate, signal }) {
  const { graph, version, current, starts, external, fromReview, status } = plan;
  const { proposal, build } = options;
  const $ = selector => root.querySelector(selector);
  const button = id => $('[data-pt="' + id + '"]');
  const hasAsc = plan.usable.some(isAscendancy);
  let busy = false;
  let alertTimer;
  root.innerHTML = `
    <header class="section-head"><div class="bar wrap">
      <div class="pt-title"><h2>Passive tree</h2><span class="pt-version"></span><span data-dirty hidden>Unsaved changes</span></div>
      <div class="pt-actions">
        <button type="button" data-act="import-plan">Compare .build</button>
        ${control('reset', 'Discard unsaved changes', 'reset', 'Discard')}
        ${control('export', 'Preview .build', 'download', 'Preview .build')}
        <button type="button" data-pt="save" class="solid">Save plan</button>
      </div>
    </div><p class="hint">${options.autoExport ? 'Save plan also updates your planner and filter.' : 'Save plan keeps your changes in Buildsmith.'} Use Preview .build to check the selected allocation.</p></header>
    <p class="character-warning" data-conflict hidden></p>
    <div id="tree-receipt"></div>
    <div class="pt-tools">
      <div class="pt-mode"><label for="pt-comparison">Compare</label><select id="pt-comparison" aria-label="Compare passive trees"></select></div>
      <div class="pt-search">${svg('search')}
        <input type="search" aria-label="Find a passive node" placeholder="Search passives, stats or ID" autocomplete="off" spellcheck="false" role="combobox" aria-controls="pt-results" aria-expanded="false">
        <div class="pt-search-list" role="listbox" id="pt-results" hidden></div>
      </div>
    </div>
    <div class="pt-layout">
      <div class="pt-stage">
        <canvas tabindex="0" aria-label="Interactive passive tree. Arrow keys pan. Use plus and minus to zoom. Search to select a node and press Enter to edit it."></canvas>
        <div class="pt-mask">${control('character', 'Fit allocated passives', null, 'Character')}${hasAsc ? control('asc', 'View ascendancy', null, 'Ascendancy') : ''}${control('all', 'Fit the full tree', null, 'Full tree')}</div>
        <div class="pt-controls">
          ${control('wide', 'Expand tree', 'wide')}${control('in', 'Zoom in', 'plus')}${control('out', 'Zoom out', 'minus')}${control('fit', 'Fit changes', 'fit')}
        </div>
        <div class="pt-key"><span>Kept</span><span>Added</span><span>Removed</span></div>
        <div class="pt-alert" role="status" hidden></div>
        <div class="pt-pop" hidden></div>
      </div>
      <aside class="pt-panel" aria-label="Passive changes">
        <div class="pt-summary"><span data-caption>Node changes</span><div class="pt-tally"><b class="pt-add"></b><b class="pt-remove"></b></div></div>
        <div class="pt-totals"><b data-before></b><span>→</span><b data-after></b><small>mapped nodes</small></div>
        <div class="pt-totals" data-ascendancy hidden><small aria-live="polite"></small></div>
        <div class="pt-details" aria-live="polite"></div>
        <div class="pt-step"><label for="pt-list-mode">Show</label><select id="pt-list-mode"><option value="changes">Changes</option><option value="allocated">All allocated</option><option value="available">Adjacent nodes</option></select></div>
        <div class="pt-list"></div>
      </aside>
    </div>
    <div class="pt-info"><span>Drag to pan · Scroll to zoom · Click an adjacent node to allocate · Right-click to refund</span><span><kbd>/</kbd> Find &nbsp; <kbd>F</kbd> Fit &nbsp; <kbd>Esc</kbd> Exit</span></div>
    <details class="pt-warnings" hidden><summary></summary><div></div></details>`;

  const canvas = $('canvas');
  const comparison = $('#pt-comparison');
  const listMode = $('#pt-list-mode');
  const details = $('.pt-details');
  const list = $('.pt-list');
  const alert = $('.pt-alert');
  const warnBox = $('.pt-warnings');
  const proposalLabel = external ? 'Imported plan' : (proposal?.label || 'Codex suggestion').split(' · ')[0];
  $('.pt-version').textContent = ['PoB2 ' + version, graph.ascendancy || graph.className]
    .filter(Boolean)
    .join(' · ');
  comparison.add(new Option('Character → My plan', 'plan'));
  if (plan.proposed) comparison.add(new Option('Character → ' + proposalLabel.slice(0, 42), 'proposal'));
  for (const [i, h] of plan.snapshots.entries()) {
    comparison.add(new Option((h.label || 'Earlier snapshot') + ' → Character', 'history-' + i));
  }

  function message(text, good = false) {
    if (signal.aborted) return;
    alert.textContent = text;
    alert.classList.toggle('pt-positive', good);
    alert.hidden = false;
    clearTimeout(alertTimer);
    alertTimer = setTimeout(() => {
      alert.hidden = true;
    }, 4700);
  }
  signal.addEventListener('abort', () => clearTimeout(alertTimer), { once: true });

  function infoFor(id) {
    const note = proposal?.notes?.[id] || build.treePlan?.notes?.[id];
    return typeof note === 'string' ? note : '';
  }

  function nodeFacts(host, n, isPopup = false) {
    const state = status(n.id);
    const tag = [n.ascendancy, labels[n.type] || 'Passive'].filter(Boolean).join(' · ');
    const label = starts.has(n.id) ? 'Starting point' : stateLabels[state];
    host.append(
      el('strong', '', nodeName(n)),
      el('span', 'pt-mini', tag),
      el('span', 'pt-mini ' + classFor(state), label)
    );
    for (const line of nodeStats(n)) host.append(el('p', '', line));
    const hint = infoFor(n.id);
    const refund = plan.view.target.has(n.id);
    if (hint && refund) host.append(el('p', 'pt-add', hint));
    else if (n.attribute && !current.has(n.id))
      host.append(el('p', 'pt-muted', 'Choose the attribute in PoB2 or in game.'));
    if (isStart(n)) return;
    const reason = plan.unavailable(n);
    if (isPopup || reason) {
      host.append(el('div', 'pt-muted', reason || (refund ? 'Right-click to refund' : 'Click to allocate')));
      return;
    }
    const action = el('button', refund ? '' : 'outline', refund ? 'Refund in plan' : 'Allocate in plan');
    action.type = 'button';
    action.disabled = busy;
    action.onclick = () => edit(n, refund);
    host.append(action);
  }

  function inspect(n) {
    details.replaceChildren();
    if (n) {
      nodeFacts(details, n);
    } else {
      const { mode, prior } = plan.view;
      let heading = 'Your next upgrade';
      let note = 'Select a node to inspect it. Save plan keeps a copy of your changes.';
      if (mode === 'proposal') {
        heading = proposalLabel;
        note = fromReview
          ? 'Apply these Codex picks to your plan. You can undo this change.'
          : 'Select a change to locate it. Save to replace your plan.';
      } else if (prior) {
        heading = 'Since the earlier snapshot';
        note = 'Choose a change below to inspect it. This view is read-only.';
      }
      details.append(el('strong', '', heading), el('p', '', note));
    }
    details.scrollTop = 0;
  }

  function select(n) {
    focus.selected = n;
    inspect(n);
    for (const row of list.children) {
      if (row.dataset.node) row.setAttribute('aria-current', String(n?.id === Number(row.dataset.node)));
    }
  }

  function entry(n, searchResult = false) {
    const state = status(n.id);
    const row = el('button');
    row.type = 'button';
    row.dataset.node = n.id;
    const mark = el('span', 'pt-mark ' + classFor(state), marks[state]);
    if (state === 'unallocated') mark.classList.add('muted');
    const text = infoFor(n.id) || nodeStats(n)[0] || labels[n.type] || 'Passive';
    const body = el('span');
    body.append(el('b', '', nodeName(n)), el('small', '', text));
    row.append(mark, body);
    row.title = nodeName(n) + ' · ' + stateLabels[state] + ' · #' + n.id;
    if (searchResult) {
      row.setAttribute('role', 'option');
      row.tabIndex = -1;
    } else row.setAttribute('aria-current', String(n === focus.selected));
    row.onclick = () => locate(n);
    return row;
  }

  function fillList() {
    const { target, added, removed } = plan.view;
    const ids =
      listMode.value === 'changes'
        ? [...added, ...removed]
        : listMode.value === 'allocated'
          ? [...target]
          : plan.usable.filter(n => !plan.active(n.id) && !plan.unavailable(n)).map(n => n.id);
    list.replaceChildren();
    if (ids.length) list.append(...ids.map(id => entry(plan.byId.get(id))));
    else
      list.append(
        el(
          'p',
          'pt-muted',
          listMode.value === 'changes'
            ? 'The two allocations match. Choose Adjacent nodes to see where you can spend a point.'
            : 'No matching nodes in the current view.'
        )
      );
    list.scrollTop = 0;
  }
  listMode.onchange = fillList;

  function refresh(pending, resetList = false) {
    busy = pending;
    const { mode, base, target, added, removed, dirty, warnings, canSave, canExport } = plan.view;
    comparison.value = mode;
    comparison.title = (mode === 'proposal' && proposal.label) || comparison.selectedOptions[0].textContent;
    comparison.disabled = busy || comparison.options.length < 2;
    $('[data-caption]').textContent = mode === 'proposal' && external ? 'Imported plan' : 'Node changes';
    $('[data-before]').textContent = base.size;
    $('[data-after]').textContent = target.size;
    const { ascendancyUsed, conflict } = plan.view;
    $('[data-ascendancy]').hidden = !hasAsc;
    const points = $('[data-ascendancy] small');
    points.textContent = `Ascendancy · ${ascendancyUsed} of ${plan.ascendancyLimit} imported points`;
    points.classList.toggle('pt-remove', ascendancyUsed > plan.ascendancyLimit);
    $('[data-conflict]').hidden = !conflict;
    $('[data-conflict]').textContent = conflict;
    $('.pt-tally .pt-add').textContent = '+' + added.length;
    $('.pt-tally .pt-remove').textContent = '−' + removed.length;
    $('[data-dirty]').hidden = !dirty;
    warnBox.hidden = !warnings.size;
    warnBox.querySelector('div').replaceChildren(...[...warnings].map(text => el('p', '', text)));
    warnBox.querySelector('summary').textContent =
      plural(warnings.size, 'tree check') +
      ' · ' +
      (plan.missing.size ? plural(plan.missing.size, 'unmapped ID') : 'Verify your allocation');
    button('save').textContent = conflict
      ? 'Replace saved plan'
      : mode === 'proposal'
        ? external
          ? 'Save imported plan'
          : fromReview
            ? 'Apply to plan'
            : 'Save suggestion'
        : 'Save plan';
    button('save').disabled = busy || !options.save || !canSave;
    button('reset').hidden = !dirty || mode !== 'plan';
    button('reset').disabled = busy;
    button('export').disabled = busy || !options.exportPlan || !canExport;
    if (resetList)
      listMode.value = added.length || removed.length ? 'changes' : target.size ? 'allocated' : 'available';
    inspect(focus.selected);
    fillList();
  }

  function toggleWide() {
    const full = root.classList.toggle('pt-wide');
    const btn = button('wide');
    btn.innerHTML = svg(full ? 'narrow' : 'wide');
    btn.title = full ? 'Exit expanded tree' : 'Expand tree';
    btn.setAttribute('aria-label', btn.title);
    canvas.focus({ preventScroll: true });
  }

  return {
    root,
    stage: $('.pt-stage'),
    canvas,
    button,
    comparison,
    listMode,
    pop: $('.pt-pop'),
    search: $('.pt-search input'),
    results: $('.pt-search-list'),
    refresh,
    entry,
    message,
    select,
    toggleWide,
    nodeFacts
  };
}
