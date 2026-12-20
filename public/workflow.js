import { btn, heading } from './views.js';
import { $, notify } from './dialogs.js';
import { brandBar, navigation, nextStep } from './navigation.js';
import { characterView } from './character-view.js';
import { bindGoal, goalView } from './goal.js';
import { discoveries } from './reports.js';
import { mountRotation } from './rotation.js';
import { gameFiles } from './game-files.js';
import { mountFilter } from './loot-filter.js';
import { mountTree } from './passive-editor.js';
import { planSummary } from './plan-summary.js';
import { equipment, bindEquipment } from './equipment.js';
import { mountComparison } from './compare.js';
import { historyView } from './history.js';
import { sources } from './sources.js';

function passives(b) {
  const content = b.character
    ? '<div id="tree-root"><div id="tree-panel"><p class="hint">Reading your local PoB2 tree…</p></div></div>'
    : `<section class="empty"><h1>Passive tree</h1>
      <p>Import a PoB2 character to edit its passive tree and create a .build file. You can still export a loot filter for this build.</p>
      <div class="flex wrap">${btn('characters', 'Import from PoB2', 'import')}</div></section>`;
  return content + nextStep('tree', 'Continue to export');
}

function screen(section, b, { session, checks, savedMode }) {
  const views = {
    overview: () =>
      characterView(
        b,
        session.state.builds.filter(item => !item.archived)
      ),
    goal: () => goalView(b),
    discoveries: () =>
      discoveries(b, {
        ...checks.progress(),
        savedMode,
        preferences: session.prefs(),
        files: session.receipts.read(b),
        plan: planSummary(b, session, section)
      }) +
      (checks.busy
        ? ''
        : b.character
          ? nextStep(section, 'Review passives')
          : `<div class="step-actions">${btn('tab', 'Goal', 'back', 'plain', 'goal')}${btn('tab', 'Continue to export', 'arrow', 'solid next', 'export')}</div>`),
    tree: () => passives(b),
    export: () => gameFiles(b, session.receipts.read(b), session.keepDraft()),
    compare: () =>
      heading(
        'Compare build',
        btn('tab', 'Compare gear', 'shield', '', 'equipment'),
        'Run PoB2 on a copy of your saved build. Your original stays unchanged.'
      ) + '<div id="comparison"></div>',
    equipment: () => equipment(b),
    sources: () => sources(b),
    history: () => historyView(b, planSummary(b, session, section, true))
  };
  return views[section]();
}

/** Mount just the selected step. Do not start a review or write files on navigation. */
export function showStep(context) {
  const { session, checks, sync, updates, section, go, gearTarget } = context;
  const b = session.build();
  const main = $('#main');
  $('#side').innerHTML = brandBar(updates, sync.label);
  if (session.state.recoveryRequired) {
    main.innerHTML = `<section class="canvas"><h1>Recover your library</h1>
      <p>Your main save could not be read. Review the previous copy before restoring it. Sync is paused.</p>
      ${btn('backup', 'Review backup', 'hist', 'solid')}</section>`;
    return;
  }
  if (!b) {
    main.innerHTML = '<div class="canvas">' + characterView(null, []) + '</div>';
    return;
  }
  const pasted = section === 'compare' && $('#gear-paste')?.value.trim();
  const pending = pasted ? { text: pasted, slot: $('#gear-slot').selectedOptions[0].dataset.slot } : null;
  main.innerHTML =
    navigation(b, section, checks.busy) +
    `<div class="canvas screen-${section}">${screen(section, b, context)}</div>`;
  switch (section) {
    case 'goal':
      bindGoal(
        $('#goal-form'),
        b,
        async setup => {
          await session.act('configure', { options: {}, setup });
          go('discoveries');
        },
        notify
      );
      break;
    case 'discoveries':
      for (const panel of main.querySelectorAll('[data-rotation]')) {
        mountRotation(panel, b, panel.dataset.rotation === 'review' ? b.research?.pob : b.news?.pob);
      }
      break;
    case 'compare':
      void mountComparison(
        $('#comparison'),
        session.request,
        { id: b.id, version: session.state.version },
        gearTarget ? { slot: gearTarget.target.slot, text: pending?.text || '', target: gearTarget } : pending
      );
      break;
    case 'equipment':
      bindEquipment($('.canvas'), b, b.preferences, options =>
        session.act('configure', { options }).catch(e => notify(e.message))
      );
      if ($('#gear-build')) $('#gear-build').onclick = () => go('compare');
      break;
    case 'tree':
      if (b.character) void mountTree(session, checks, b);
      break;
    case 'export':
      void mountFilter($('#loot-preview'), session);
      break;
  }
}
