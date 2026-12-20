import { btn, icon, fileStatus } from './views.js';
import { nextStep } from './navigation.js';

/** A manual build has no versioned PoB2 IDs, but it can still produce a filter. */
export function gameFiles(b, receipts, draft = false) {
  const target = b.treePlan ? 'your saved passive plan' : 'your imported passives';
  const planner = b.character
    ? `<p>Use ${target}, skills and gear in the PoE2 Build Planner.</p>
       ${draft ? '<p class="character-warning">Unsaved changes are excluded. Save your edits in Passives to include them.</p>' : ''}
       <div class="flex wrap">${btn('planner', 'Preview .build', 'file', 'solid')}${btn('tab', 'Check passives', 'tree', 'plain', 'tree')}</div>`
    : `<p>Import a character from Path of Building 2 to include the correct passive and skill IDs.</p>
       ${btn('characters', 'Import from PoB2', 'import')}`;
  return `<h1>Export game files</h1>
    <p class="intro-line">Preview first, then save each file to PoE2 or download a copy.</p>
    <div class="game-files">
      <section class="file-card">
        <header>${icon('tree', 22)}<h2>Build planner</h2><code>.build</code></header>
        ${planner}
        <div id="planner-receipt">${receipts?.planner ? fileStatus({ planner: receipts.planner }) : ''}</div>
        <small>In PoE2, open Build Planner and select the saved build.</small>
      </section>
      <section class="file-card">
        <header>${icon('filter', 22)}<h2>Loot filter</h2><code>.filter</code></header>
        <div id="loot-preview" aria-live="polite"><p>Preparing your filter…</p></div>
        <small>Refresh the list under Options → Game → Item Filter and select your filter.</small>
      </section>
    </div>
    ${nextStep('export')}`;
}
