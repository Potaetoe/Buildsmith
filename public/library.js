import { btn } from './views.js';
import { buildRows } from './character-view.js';
import { $, confirmAction, dialog, modal, notify } from './dialogs.js';
import { downloadBuild, editBuild } from './build-editor.js';

function showLibrary(session, updates) {
  const builds = session.state.builds.filter(b => !b.archived);
  dialog(
    'Build library',
    `<div class="flex wrap">
    ${btn('characters', 'Import from PoB2', 'import', 'solid')}${btn('new', 'Create manually', 'plus')}
    </div><div class="build-list">${buildRows(builds, session.active)}</div>
    <div class="actions">${btn('import', 'Import backup', 'file', 'plain')}${btn('archive-list', 'Archive', 'archive', 'plain')}
    ${btn('codex-status', 'Check Codex', 'spark', 'plain')}${btn('updates', updates.label(), 'export', 'plain')}</div>`,
    true
  );
}

export async function importBackup(input, session, go) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  if (file.size > 34 * 1024 * 1024) throw new Error('File too large.');
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error('Choose a valid Buildsmith JSON backup.');
  }
  await session.act('import', { file: data });
  modal.close();
  go('overview');
  notify('Imported as a new build.');
}

/** Keep archive, restore and backup actions separate from in-game exports. */
export function libraryActions({ session, updates, update, render, go }) {
  return {
    library: () => showLibrary(session, updates),
    select: id => {
      modal.close();
      session.choose(id);
      go('overview');
    },
    new: () => editBuild(session, () => go('overview'), true),
    edit: key => editBuild(session, render, false, key),
    duplicate: () => update('duplicate', {}, 'Copy created.', true),
    options: () =>
      dialog(
        'Manage build',
        `<div class="choices">
      ${btn('edit', 'Edit build', 'edit')}${btn('duplicate', 'Duplicate build', 'copy')}
      ${btn('export-backup', 'Back up build', 'export')}${btn('archive', 'Move to archive', 'archive')}</div>`
      ),
    archive: () => {
      if (session.keepDraft()) throw new Error('Save or discard the passive edits first.');
      return update('archive', {}, 'Moved to archive.', true);
    },
    'archive-list': () =>
      dialog(
        'Archived builds',
        `<div class="choices">${
          session.state.builds
            .filter(i => i.archived)
            .map(i => btn('unarchive', 'Restore ' + i.name, 'hist', '', i.id))
            .join('') || '<p class="hint">No archived builds.</p>'
        }</div>`
      ),
    unarchive: id => update('archive', { id }, 'Build restored.', true),
    restore: revision =>
      confirmAction(
        'Restore this version?',
        'The current version will remain in History. Your sources will stay in place.',
        'Restore',
        () => update('restore', { revision }, 'Version restored.')
      ),
    'export-backup': () =>
      dialog(
        'Back up build',
        `<p class="hint">JSON includes editable fields and original sources for reimport. The text summary is for sharing. Both omit tree plans and history.</p>
      <div class="choices">${btn('json', 'Buildsmith backup (.json)', 'export')}${btn('txt', 'Readable summary (.txt)', 'file')}</div>`
      ),
    json: () => downloadBuild(session.build(), true),
    txt: () => downloadBuild(session.build(), false),
    import: () => $('#import').click()
  };
}
