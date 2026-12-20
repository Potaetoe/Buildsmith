import { esc, btn, heading, icon, kinds, rows, sourceLink } from './views.js';
import { $, confirmAction, dialog, input, modal, notify } from './dialogs.js';
import { proposal } from './reports.js';

export function sources(b) {
  return `${heading('Sources', btn('add-source', 'Add source', 'plus', 'solid'), 'Compare a source with your build or choose which fields to copy.')} ${
    b.sources.length
      ? b.sources
          .map(
            s => `<section class="ref">
 <div class="flex"><strong>${esc(s.title)}</strong><small>${s.research ? 'Research' : kinds[s.kind]}</small>${btn('remove-source', '', 'trash', 'ghost tiny', s.id, 'Remove source')}</div>
 <p>${esc(s.summary)}</p>${s.research ? sourceLink(s) : ''}
 ${s.warnings.map(w => `<p class="hint">${esc(w)}</p>`).join('')}
 <details><summary>View source</summary>${sourceLink(s)}${rows(s.fields)}<pre>${esc(s.text)}</pre>${btn('copy-text', 'Copy original', 'copy', '', s.id)}</details>
 <div class="flex wrap">${Object.keys(s.fields).length ? btn('compare', 'Compare', 'grid', '', s.id) + btn('copy', 'Review changes', 'arrow', '', s.id) : ''}${s.kind === 'note' || s.fields.notes ? btn('tip', 'Save tip to notes', 'book', '', s.id) : ''}</div></section>`
          )
          .join('')
      : `<div class="empty">${icon('book', 30)}<h3>Keep a player’s idea with your build</h3><p>Paste a PoB2 export, a guide excerpt or a tip you want to try.</p></div>`
  }`;
}

function addSource({ session, go }) {
  dialog(
    'Add a source',
    `<form id="source">
 <p class="hint">Paste a player’s build, a tip or a Path of Building 2 export. Links are bookmarks. Include the actual text for analysis.</p>
 ${input('title', 'Player or source name', '', 120, true)}
 ${input('link', 'Source link (optional)', '', 2048)}
 <label class="field">Build or tip<textarea required name="text" maxlength="600000" rows="6" placeholder="Skills: …&#10;Gear: …&#10;Rotation: …&#10;Notes: …"></textarea></label>
 <div class="flex wrap">${btn('load-source', 'Open XML or text file', 'import')}<input type="file" id="raw-file" accept=".xml,.txt" hidden>${btn('example', 'Try an example', '', 'plain accent')}</div>
 <div id="preview"></div><div class="actions">${btn('close', 'Cancel', '', 'plain')}<button class="solid" id="inspect">Preview source</button></div></form>`,
    true
  );

  const form = $('#source');
  let pending,
    revision = 0;
  function reset() {
    pending = null;
    revision++;
    $('#preview').innerHTML = '';
    $('#inspect').textContent = 'Preview source';
  }
  async function inspect() {
    const data = Object.fromEntries(new FormData(form));
    const serial = ++revision;
    const r = await session.request('preview', { game: session.build().game, text: data.text });
    if (!form.isConnected || serial !== revision) return;
    pending = data;
    $('#preview').innerHTML =
      `<div class="ref"><strong>${kinds[r.kind]}</strong><p>${esc(r.summary)}</p>${rows(r.fields)}
 ${r.warnings.map(w => `<p class="hint">${esc(w)}</p>`).join('')}</div>
 ${Object.keys(r.fields).length ? `<label class="flex"><input type="checkbox" id="fork"> Create a separate build from these fields</label>` : ''}`;
    $('#inspect').textContent = 'Save source';
    $('#preview').scrollIntoView({ block: 'nearest' });
  }
  form.oninput = e => {
    if (['title', 'link', 'text'].includes(e.target.name)) reset();
  };
  form.querySelector('[data-act=example]').onclick = () => {
    const e = form.elements;
    e.title.value = 'Practice setup · example';
    e.link.value = '';
    e.text.value =
      'Level: ' +
      Math.min(9999, (Number(session.build().level) || 1) + 1) +
      '\nNotes: Record one boss attempt before changing gear. Repeat it with the new setup.';
    reset();
    inspect().catch(error => notify(error.message));
  };
  $('#raw-file').onchange = async event => {
    const input = event.target;
    const file = input.files[0];
    if (!file) return;
    input.value = '';
    try {
      if (file.size > 2400000) throw new Error('File too large.');
      const text = await file.text();
      if (!form.isConnected) return;
      if (text.length > 600000) throw new Error('The source exceeds 600,000 characters.');
      form.elements.text.value = text;
      if (!form.elements.title.value) form.elements.title.value = file.name.slice(0, 120);
      reset();
      await inspect();
    } catch (error) {
      notify(error.message);
    }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    try {
      if (!pending) return await inspect();
      const asNew = !!$('#fork')?.checked;
      form.inert = true;
      await session.act('source', { source: pending, asNew });
      modal.close();
      go(asNew ? 'overview' : 'sources');
      notify(asNew ? 'Created a separate build.' : 'Source saved.');
    } catch (error) {
      notify(error.message);
    } finally {
      form.inert = false;
    }
  };
}

/** Preview a proposed copy before applying any changes to local fields. */
export function sourceActions(context) {
  const { session, update, render } = context;
  const review = kind => async id => {
    await session.act('sourceAction', { kind, sourceIds: [id] });
    const current = session.build(),
      result = current.messages.at(-1);
    render();
    dialog(
      kind === 'compare' ? 'Compare with my build' : 'Review changes',
      '<p class="preserve">' +
        esc(result.content) +
        '</p>' +
        result.checks.map(c => '<p class="hint">' + esc(c) + '</p>').join('') +
        proposal(result, current),
      true
    );
  };
  return {
    'add-source': () => addSource(context),
    'load-source': () => $('#raw-file').click(),
    'remove-source': sourceId =>
      confirmAction('Remove this source?', 'Previous edits will remain in History.', 'Remove', () =>
        update('removeSource', { sourceId }, 'Source removed.')
      ),
    'copy-text': async id => {
      await navigator.clipboard.writeText(session.build().sources.find(s => s.id === id).text);
      notify('Copied original source.');
    },
    compare: review('compare'),
    copy: review('copy'),
    tip: review('tip'),
    dismiss: messageId => update('dismiss', { messageId }),
    apply: messageId => {
      const fields = [...document.getElementById('p-' + messageId).querySelectorAll('input:checked')].map(
        e => e.value
      );
      return update('apply', { messageId, fields }, 'Changes applied. See History to undo.');
    }
  };
}
