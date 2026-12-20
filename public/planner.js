import { btn, esc, fileStatus } from './views.js';
import { $, dialog, modal, notify, saveFile } from './dialogs.js';

/** Preview the saved plan or the exact allocation selected in the tree editor. */
export async function exportPlanner(session, ids) {
  const b = session.build();
  if (!b?.character) throw new Error('Import your character from PoB2 first.');
  const meta = { id: b.id, version: session.state.version, ids };
  const target = /eviscerate/i.test(b.goal);
  dialog(
    'Build planner preview',
    `<p class="hint">${ids ? 'Using the selection in the passive tree.' : b.treePlan ? 'Using your saved plan.' : 'Using your imported passives.'} Check the mappings before saving.</p>
    ${target ? `<label class="flex planner-option"><input id="plan-goal" type="checkbox" ${session.prefs().goalGem ? 'checked' : ''}> Include Eviscerate from level 41</label>` : ''}
    <div id="plan-body" aria-live="polite"></div>`,
    true
  );
  const host = $('#plan-body');
  const option = $('#plan-goal');
  let revision = 0;
  async function refresh(install = false) {
    const seq = ++revision;
    const body = { ...meta, goal: !!option?.checked, autoInstall: install };
    host.textContent = 'Matching passive and gem IDs in Path of Building 2…';
    if (option) option.disabled = install;
    try {
      const p = await session.request('planner', body);
      if (!host.isConnected || revision !== seq) return;
      if (!ids && p.placement) {
        session.receipts.remember(b, { planner: p.placement });
        const status = $('#planner-receipt');
        if (status) status.innerHTML = fileStatus({ planner: p.placement });
      }
      const warnings = (p.warnings || []).map(text => `<li>${esc(text)}</li>`).join('');
      host.innerHTML = `<section class="ref planner-result">
        <h3>${esc(p.summary)}</h3>
        ${warnings ? `<div class="character-warning"><b>Check in game</b><ul class="lines">${warnings}</ul></div>` : ''}
        <details><summary>Inspect planner JSON</summary><pre>${esc(p.content)}</pre></details>
        </section>
        ${p.placement ? fileStatus({ planner: p.placement }) : ''}
        ${p.placement?.error ? '<p>Save the download to <b>Documents / My Games / Path of Exile 2 / BuildPlanner</b>.</p>' : ''}
        <div class="actions wrap">${btn('plan-download', 'Download .build', 'file')}
          ${!p.placement || p.placement.error ? btn('plan-retry', p.placement ? 'Retry save' : 'Save to PoE2', 'export', 'solid') : btn('close', 'Done', 'check', 'solid')}
        </div>`;
      host.querySelector('[data-act=plan-download]').onclick = () =>
        saveFile(p.filename, p.content, 'application/octet-stream');
      const save = host.querySelector('[data-act=plan-retry]');
      if (save) save.onclick = () => refresh(true);
    } catch (error) {
      if (host.isConnected && revision === seq) host.textContent = error.message;
    } finally {
      if (option && revision === seq) option.disabled = false;
    }
  }
  if (option) option.onchange = () => refresh();
  await refresh();
}

/** Read another planner as a comparison only. Saving remains a separate action. */
export function importPlanner({ build, state, request: api }, mountTree) {
  const b = build();
  dialog(
    'Compare an in-game build',
    '<p>Choose a .build file from PoE2. This previews the passive differences. Your gems, equipment and weapon set assignments stay as they are.</p>' +
      '<label class="field">PoE2 Build Planner file<input id="native-build" type="file" accept=".build,application/json"></label>' +
      '<label class="field">Target level<input id="native-lvl" type="number" min="1" max="100" value="' +
      esc(b.level || 100) +
      '"></label>' +
      '<div id="native-result"></div><div class="actions">' +
      btn('close', 'Cancel', '', 'plain') +
      btn('read-native', 'Compare passives', 'tree', 'solid') +
      '</div>'
  );
  $('[data-act=read-native]').onclick = async e => {
    const button = e.currentTarget;
    try {
      const f = $('#native-build').files[0];
      if (!f || f.size > 2 * 1024 * 1024) throw new Error('Choose a .build file up to 2 MiB.');
      const level = Number($('#native-lvl').value);
      if (!Number.isInteger(level) || level < 1 || level > 100)
        throw new Error('Choose a target level from 1 to 100.');
      button.disabled = true;
      const parsed = await api('read-planner', {
        id: b.id,
        version: state.version,
        text: await f.text(),
        level
      });
      if (!modal.open || !button.isConnected) return;
      if (parsed.partial)
        throw new Error(
          'Some planned nodes are missing in this version. Check your PoB2 patch before comparing.'
        );
      modal.close();
      await mountTree(b, parsed);
    } catch (e) {
      notify(e.message);
      button.disabled = false;
    }
  };
}
