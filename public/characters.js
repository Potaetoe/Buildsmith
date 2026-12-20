import { esc, fields, icon, btn, date, rows } from './views.js';
import { staleReport } from './report-review.js';

const characterSource = c =>
  c.fromGame ? 'GGG via PoB2' : c.source === 'file' ? 'PoB2 export' : 'PoB2 save';
const reviewNotice = p =>
  p?.cloud === false
    ? 'Live checks are off.'
    : 'Review uses your Codex allowance with your setup, PoB2 stats, rotation, discoveries and goal. ' +
      (p?.autoApply ? 'Compatible passives are applied.' : 'Preview changes before applying.') +
      (p?.autoExport ? ' Plan changes write both game files.' : ' Your files stay unchanged.');
function characterCounts(c) {
  return `<div class="character-counts">${[
    ['equipment', 'Equipped'],
    ['skills', 'Skill groups'],
    ['passives', 'Passives']
  ]
    .map(([key, name]) => `<span><b>${esc(c.counts[key] ?? '—')}</b> ${name}</span>`)
    .join('')}</div>`;
}
function characterDetails(c) {
  return `${c.warnings.map(w => `<p class="character-warning">${esc(w)}</p>`).join('')}
 <details class="character-details"><summary>Inspect imported fields</summary>${rows(c.fields)}</details>`;
}
export function characterPanel(b) {
  const c = b.character;
  return `<section class="build-block wide snapshot">
 <div class="bar wrap"><div class="flex"><span class="snapshot-icon">${icon('people', 20)}</span><div>
 <h3>${characterSource(c)}${c.source === 'file' ? ' snapshot' : ' · linked'}</h3>
 <small>${esc([c.league, c.modified ? 'Source saved ' + date(c.modified) : 'Imported ' + date(c.date)].filter(Boolean).join(' · '))}</small></div></div>
 <div class="flex wrap">${c.source === 'file' ? btn('characters', 'New import', 'import') : btn('refresh-character', 'Refresh', 'refresh')}
 </div></div>
 <details><summary>Import details</summary>
 ${characterCounts(c)}
 ${c.pobTotals ? '<details class="character-details"><summary>Matched PoB2 configuration</summary><p>' + esc(c.pobTotals) + '</p><small>Verify in-game Spirit and resistances. PoB2 assumptions can differ from your campaign.</small></details>' : ''}
 ${b.research?.origin === 'campaign' && !staleReport(b) ? btn('tab', 'Review findings', 'book', 'plain', 'discoveries') : ''}
 ${c.source === 'pob' ? '<p class="hint">' + (c.fromGame ? 'Reimport in PoB2 to update this character.' : 'Save over this build in PoB2 to update it here.') + ' Review conflicting edits before syncing.</p>' : ''}
 ${characterDetails(c)}</details></section>`;
}

/** Scope requests to one dialog so a late response cannot replace a later preview. */
export async function openCharacters(
  { $, modal, dialog, notify, characterAPI, state, active, onSaved, onReview },
  target = null
) {
  dialog(
    'Import from PoB2',
    `<fieldset id="characters"><div id="roster-body"></div></fieldset>
 <div id="roster-progress" class="progress hint" role="status" hidden></div>
 <footer class="character-footer">This product isn't affiliated with or endorsed by Grinding Gear Games in any way.</footer>`,
    true
  );
  modal.classList.add('roster-dialog');
  const controls = $('#characters'),
    body = $('#roster-body'),
    progress = $('#roster-progress'),
    close = modal.querySelector('[data-act=close]');
  const open = () => modal.open && controls.isConnected;
  const realm = 'poe2';
  let status = {},
    source = 'pob',
    pending = null;
  const preventClose = e => e.preventDefault();
  async function run(label, fn, committing = false) {
    if (!open() || controls.disabled) return;
    controls.disabled = true;
    $('#error').hidden = true;
    progress.hidden = false;
    progress.textContent = label;
    if (committing) {
      close.disabled = true;
      modal.addEventListener('cancel', preventClose);
    }
    try {
      await fn();
    } catch (e) {
      if (open()) {
        notify(e.message);
        $('#error').scrollIntoView({ block: 'nearest' });
      }
    } finally {
      controls.disabled = false;
      progress.hidden = true;
      close.disabled = false;
      if (committing) modal.removeEventListener('cancel', preventClose);
    }
  }
  const identity = c =>
    [c.level && 'Level ' + c.level, c.className, c.league, c.modified && 'Saved ' + date(c.modified)]
      .filter(Boolean)
      .join(' · ');
  const actionButton = (op, label, ic, cls = '', value = '') => btn('roster-' + op, label, ic, cls, value);
  function heading() {
    const tab = (key, label, ic) =>
      actionButton('source', label, ic, source === key ? 'chosen' : '', key).replace(
        '<button ',
        '<button aria-pressed="' + (source === key) + '" '
      );
    return `<div class="bar wrap roster-controls">
   <div class="roster-tabs" role="group" aria-label="Character source">${tab('pob', 'Path of Building 2', 'book')}${tab('file', 'File or code', 'import')}</div>
   ${source === 'pob' ? `<div class="flex">${status.canOpen ? actionButton('open', 'Open PoB2', 'external', 'outline') : ''}${actionButton('rescan', 'Rescan', 'refresh')}</div>` : ''}</div>`;
  }
  function steps() {
    return `<ol class="pob-steps">
    <li>Open <b>Path of Building 2</b>. In <b>Import/Export Build</b>, authorize with Path of Exile.</li>
    <li>Choose your league and character. Import <b>Passive Tree and Jewels</b>, then <b>Items and Skills</b>.</li>
    <li>Return here and click <b>Rescan</b>. Repeat for each character you want to add.</li>
   </ol><p class="hint">To keep separate PoB2 saves, use <kbd>Ctrl</kbd> + <kbd>S</kbd> for each build. You can also open an XML file under <b>File or code</b>.</p>`;
  }
  async function list(refresh = false, linked = null) {
    pending = null;
    body.innerHTML = heading() + '<div id="character-list"></div>';
    modal.scrollTop = 0;
    const contents = $('#character-list');
    if (source === 'file') {
      contents.innerHTML = `<div class="roster-file">
     <h3>Open a Path of Building 2 export</h3>
     <p class="hint">Choose a saved XML or paste the complete export code. This creates a separate snapshot that you can review anytime.</p>
     ${actionButton('file', 'Choose XML or TXT', 'file')}<input type="file" accept=".xml,.txt" id="character-file" hidden>
     <label class="field" for="character-code">PoB2 code or XML</label>
     <textarea id="character-code" rows="4" maxlength="4194304" placeholder="Paste your export here" spellcheck="false" autocomplete="off"></textarea>
     <div class="bar wrap"><small>Up to 4 MiB · No links or login details</small>${actionButton('paste', 'Preview export', 'arrow', 'solid')}</div></div>`;
      return;
    }
    const { characters, warnings = [] } = await characterAPI('list', { source, realm, refresh });
    if (!open()) return;
    contents.innerHTML = `${
      characters.length
        ? `<div class="caption">Available on this PC · ${characters.length}</div>
     <p class="hint">Choose a character or save to preview. For updated gear or another character, import in PoB2 and click Rescan.</p>
     <div class="roster-list">${characters
       .map(
         c => `<button type="button" data-act="roster-preview" class="${c.fromGame ? 'game-character' : ''}" data-value="${esc(c.key)}">
     <span class="snapshot-icon">${icon(c.fromGame ? 'sword' : 'file', 19)}</span><span>
     ${c.fromGame ? '<span class="game-label">Last character from GGG via PoB2</span>' : ''}
     <b>${esc(c.name)}</b><small>${esc(identity(c))}</small></span>
     ${icon('arrow')}</button>`
       )
       .join('')}</div>`
        : ''
    }
     ${warnings.map(w => `<p class="character-warning">${esc(w)}</p>`).join('')}
     ${
       characters.length
         ? `<details class="roster-help"><summary>How to import a character in Path of Building 2</summary>${steps()}</details>`
         : `<section class="roster-guide"><h3>No saves found for Path of Exile 2</h3>${steps()}</section>`
     }`;
    if (linked) {
      if (!characters.some(c => c.key === linked.key))
        throw new Error(
          'Reimport this character in Path of Building 2, click Rescan and choose it from the list.'
        );
      await preview({ key: linked.key }, active);
    }
  }

  function destination() {
    const c = pending.character,
      b = state.builds.find(x => x.id === active && !x.archived),
      id = $('#character-destination').value;
    const match = state.builds.find(x => x.id === id);
    const keep = b?.game === c.game && b.goal;
    const changes = match
      ? ['className', 'level', 'gear', 'skills', 'passives']
          .filter(k => match[k] !== (c.fields[k] || ''))
          .map(k => fields[k].toLowerCase())
      : [];
    const note = changes.length
      ? 'Replaces ' +
        changes.join(', ') +
        '. Missing values clear those fields. History keeps the previous version.'
      : 'These fields already match your plan.';
    $('#character-impact').innerHTML = match
      ? `<p class="hint">${esc(note)} Your goal and notes stay in place.</p>`
      : keep
        ? `<label class="flex"><input type="checkbox" id="keep-goal">Use the goal from ${esc(b.name)}</label><p class="hint goal-preview">${esc(b.goal)}</p>`
        : '<p class="hint">Your existing builds stay separate. Choose your goal in the next step.</p>';
    $('#character-actions').innerHTML =
      (state.preferences?.cloud === false
        ? ''
        : actionButton('review', match ? 'Refresh & review' : 'Import & review', 'spark', 'plain')) +
      actionButton('save', match ? 'Refresh and continue' : 'Import and continue', 'arrow', 'solid next');
  }
  async function preview(input, updateId = '') {
    if (input.text !== undefined && (!input.text.trim() || new Blob([input.text]).size > 4 * 1024 * 1024))
      throw new Error('Choose a Path of Building export up to 4 MiB.');
    const result = await characterAPI('preview', { source, realm, ...input });
    if (!open()) return;
    pending = result;
    const c = result.character;
    const linked = state.builds.filter(
      b =>
        !b.archived &&
        c.source !== 'file' &&
        b.character?.key === c.key &&
        b.character.source === c.source &&
        b.game === c.game
    );
    if (!updateId && linked.length === 1) updateId = linked[0].id;
    body.innerHTML = `<div class="bar wrap roster-back">${actionButton('back', 'Choose another', 'arrow', 'plain')}<small>${characterSource(c)} · Path of Exile 2</small></div>
   <div class="roster-preview">
    <div class="flex"><span class="snapshot-icon">${icon('sword', 23)}</span><div><h3>${esc(c.name)}</h3>
    <small>${esc(identity({ ...c, ...c.fields }))}</small></div></div>
    ${characterCounts(c)}
    ${characterDetails(c)}
   </div>
   <label class="field" ${linked.length ? '' : 'hidden'}>Save as<select id="character-destination">
    <option value="">New build</option>
    ${linked.map(b => `<option ${updateId === b.id ? 'selected' : ''} value="${esc(b.id)}">Update ${esc(b.name)}</option>`).join('')}
   </select></label>
   <div id="character-impact"></div>
   <p class="hint review-notice">Continue to save locally and set a goal. ${reviewNotice(state.preferences)}</p>
   <div class="actions wrap" id="character-actions"></div>`;
    destination();
    modal.scrollTop = 0;
  }
  async function save(andReview) {
    const id = $('#character-destination').value;
    const result = await characterAPI('import', {
      id: id || active,
      version: state.version,
      previewId: pending.previewId,
      mode: id ? 'refresh' : 'new',
      keepGoal: !!$('#keep-goal')?.checked
    });
    modal.close();
    onSaved(result);
    if (andReview) await onReview();
    else if (id) notify('Snapshot updated.');
  }
  controls.addEventListener('click', e => {
    const button = e.target.closest('button[data-act^="roster-"]');
    if (!button || controls.disabled) return;
    e.stopPropagation();
    const value = button.dataset.value;
    switch (button.dataset.act) {
      case 'roster-source':
        if (source !== value) {
          source = value;
          void run('Opening source…', () => list());
        }
        break;
      case 'roster-back':
        void run('Opening character list…', () => list());
        break;
      case 'roster-rescan':
        void run('Checking for updates…', () => list(true));
        break;
      case 'roster-preview':
        void run('Reading character…', () => preview({ key: value }));
        break;
      case 'roster-file':
        $('#character-file').click();
        break;
      case 'roster-paste':
        void run('Reading export…', () => preview({ text: $('#character-code').value }));
        break;
      case 'roster-save':
      case 'roster-review':
        void run('Saving character…', () => save(button.dataset.act === 'roster-review'), true);
        break;
      case 'roster-open':
        void run('Opening Path of Building 2…', async () => {
          await characterAPI('open');
          if (open() && !$('#character-list .notice'))
            $('#character-list').insertAdjacentHTML(
              'afterbegin',
              '<p class="notice" role="status">After importing your character in PoB2, return here and click Rescan.</p>'
            );
        });
        break;
    }
  });
  controls.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'character-destination') destination();
    if (t.id === 'character-file' && t.files?.length) {
      const file = t.files[0];
      t.value = '';
      void run('Reading file…', async () => {
        if (file.size > 4 * 1024 * 1024) throw new Error('Choose a Path of Building export up to 4 MiB.');
        const text = await file.text();
        if (open()) await preview({ text });
      });
    }
  });
  await run('Looking for characters…', async () => {
    status = await characterAPI('status');
    if (!open()) return;
    await list(!!target, target);
  });
}
