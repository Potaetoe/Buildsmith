import { btn, esc, icon } from './views.js';

/** The steps are destinations, so optional research never blocks a local export. */
export const steps = [
  ['overview', 'Character'],
  ['goal', 'Goal'],
  ['discoveries', 'Review'],
  ['tree', 'Passives'],
  ['export', 'Export']
];

const tools = [
  ['compare', 'Compare build', 'flow'],
  ['equipment', 'Compare gear', 'shield'],
  ['sources', 'Sources', 'book'],
  ['history', 'History', 'hist']
];

export function brandBar(updates, syncLabel) {
  return `<div class="topbar">
    <div class="brand"><img src="/mark.svg" width="32" height="32" alt="">Buildsmith</div>
    <span class="game-title">Path of Exile 2</span>
    <span class="sync" id="sync-status" data-status="${syncLabel === 'PoB2 sync on' ? 'on' : 'off'}" role="status">${esc(syncLabel)}</span>
    <button type="button" class="outline" id="release" data-act="updates" ${updates.available ? '' : 'hidden'}>${icon('export')}${esc(updates.label())}</button>
    ${btn('library', 'Library', 'book', 'plain')}
    ${btn('settings', '', 'settings', 'ghost', '', 'Settings')}
    ${btn('help', '', 'help', 'ghost', '', 'Help')}
  </div>`;
}

export function navigation(b, current, busy) {
  const selected = tools.find(([key]) => key === current);
  const toolButtons = tools
    .filter(([key]) => b.character || key !== 'compare')
    .map(([id, label, symbol]) => btn('tab', label, symbol, current === id ? 'current' : 'plain', id))
    .join('');
  const nav = steps
    .map(
      ([key, label], index) =>
        `<button type="button" data-act="tab" data-value="${key}" ${current === key ? 'aria-current="step"' : ''}>
      <span>${index + 1}</span>${label}</button>`
    )
    .join('<i aria-hidden="true"></i>');
  const info = [b.level && 'Level ' + b.level, b.className, b.patch].filter(Boolean).join(' · ');
  const status = busy && current !== 'discoveries' ? btn('stop', 'Stop search', 'stop') : '';
  return `<div class="step-bar"><div class="step-inner">
    <nav class="steps" aria-label="Build steps">${nav}</nav>
    <details class="tool-menu"><summary>${icon('grid', 16)}${esc(selected?.[1] || 'Tools')}${icon('down', 14)}</summary>
      <div>${toolButtons}${btn('options', 'Manage build', 'dots', 'plain')}</div>
    </details>
  </div></div>
  ${
    current !== 'overview'
      ? `<div class="build-context bar">
    <button type="button" data-act="library" class="plain">${icon('sword')}<b>${esc(b.name)}</b>${icon('down', 14)}</button>
    <span>${esc(info)}</span>
    ${!b.character && b.research?.origin === 'starter' ? '<span class="sample-label">Sample</span>' : ''}
    ${btn('options', '', 'dots', 'ghost', '', 'Manage build')}${status}
  </div>`
      : status
  }`;
}

export function nextStep(section, label) {
  const index = steps.findIndex(([key]) => key === section);
  const [previous, backLabel] = steps[index - 1];
  const [next] = steps[index + 1] || [];
  return `<div class="step-actions">${btn('tab', backLabel, 'back', 'plain', previous)}
    ${next ? btn('tab', label, 'arrow', 'next solid', next) : btn('tab', 'Return to character', 'people', '', 'overview')}
  </div>`;
}

export function helpText() {
  return `<ol class="pob-steps">
    <li><b>Character.</b> Import from Path of Building 2 or try the sample. Check your level and the save date.</li>
    <li><b>Goal.</b> Choose a preset or describe your build. Include your usual skill order for packs and bosses.</li>
    <li><b>Review.</b> Read local checks for free. Choose a live search to use your Codex allowance and compare advice with your build.</li>
    <li><b>Passives.</b> Pick connected nodes and save a plan. Your original PoB2 save stays intact.</li>
    <li><b>Export.</b> Save a loot filter or preview a planner file. Select each saved file in PoE2.</li>
  </ol>
  <p>Jump to any step. Open <b>Tools</b> to compare equipment, test a saved PoB2 build, add sources or restore an edit in History.</p>
  <p class="hint">This product isn't affiliated with or endorsed by Grinding Gear Games in any way.</p>`;
}
