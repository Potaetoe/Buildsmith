import { btn, esc, icon } from './views.js';

/** Keep polling separate from explicit installation and respect open dialogs and drafts. */
export function createUpdates({ api, modal, $, dialog, notify, hasDraft }) {
  let release, updateTask;
  function updateLabel() {
    return release?.status === 'available'
      ? release.ready
        ? 'Install update'
        : 'Update available'
      : 'Check for updates';
  }
  function showUpdates() {
    const newer = release?.status === 'available';
    const progress =
      updateTask === 'download'
        ? 'Downloading and verifying the installer.'
        : updateTask === 'install'
          ? 'Opening Windows Installer.'
          : 'Checking GitHub for updates.';
    const summary = updateTask
      ? progress
      : release?.ready
        ? 'Buildsmith ' + release.version + ' is downloaded and verified.'
        : release?.message;
    const button = release?.ready
      ? btn('install-update', 'Close & install', 'check', 'solid')
      : btn('download-update', 'Download update', 'export', 'solid');
    dialog(
      'Buildsmith updates',
      `<div id="update-status" role="status">
     ${release?.current ? '<p>Installed version ' + esc(release.current) + '</p>' : ''}
     <p class="flex">${updateTask ? '<span class="spinner"></span>' : ''}${esc(summary || 'Checking for updates.')}</p>
     ${newer ? '<p><a target="_blank" rel="noopener noreferrer" href="' + esc(release.url) + '">Read release notes on GitHub</a></p>' : ''}
     <p class="hint">${release?.ready ? 'Save your work first. Windows Installer closes Buildsmith to update it. Reopen it from Start when setup finishes. Your saved builds stay on this PC.' : 'Buildsmith checks public GitHub releases at startup. Only the installer is downloaded when you choose an update. No character data is sent.'}</p>
     </div><div class="actions wrap">${btn('close', newer ? 'Later' : 'Close', '', 'plain')}
     ${!updateTask ? btn('recheck-update', 'Check again', 'refresh') + (newer ? button : '') : ''}</div>`
    );
  }
  async function checkUpdate(op = 'check', visible = false) {
    if (updateTask) {
      if (visible) showUpdates();
      return;
    }
    if (op === 'install' && hasDraft()) throw new Error('Save or discard your tree edits first.');
    updateTask = op;
    if (visible) showUpdates();
    try {
      const result = await api('updates', { op, version: release?.version, confirm: op === 'install' });
      if (result.accepted) {
        modal.close();
        notify('Opening Windows Installer.');
        release = undefined;
        return;
      }
      const changed = result.status === 'available' && result.version !== release?.version;
      release = result;
      if (!visible && changed && !modal.open)
        notify('Buildsmith ' + result.version + ' is available. Choose Update available in your library.');
    } catch (e) {
      release = { status: 'unavailable', current: release?.current, message: e.message };
    } finally {
      updateTask = null;
      const control = $('[data-act=updates]');
      if (control) {
        if (control.id === 'release') control.hidden = release?.status !== 'available';
        control.textContent = updateLabel();
        control.insertAdjacentHTML('afterbegin', icon('export'));
        control.classList.toggle('available', release?.status === 'available');
      }
      if (modal.open && $('#update-status')) showUpdates();
    }
  }
  return {
    label: updateLabel,
    get available() {
      return release?.status === 'available';
    },
    open: () => (release?.status === 'available' ? showUpdates() : checkUpdate('check', true)),
    refresh: () => checkUpdate('refresh', true),
    download: () => checkUpdate('download', true),
    install: () => checkUpdate('install', true),
    poll() {
      if (!modal.open && !updateTask && !release?.ready) return checkUpdate();
    }
  };
}
