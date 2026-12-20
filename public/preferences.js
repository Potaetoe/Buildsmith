import { openSettings, showRecovery } from './settings.js';
import { dialog, modal, notify } from './dialogs.js';

/** Resume automatic sync only after the user has reviewed the restored library. */
export function preferenceActions({ session, render, sync, go }) {
  return {
    settings() {
      if (!session.build()) throw new Error('Choose a build first.');
      openSettings(session.build(), session.prefs(), {
        dialog,
        modal,
        save: async data => {
          try {
            await session.act('configure', data);
            sync.resume();
            modal.close();
            render();
            notify('Settings saved.');
          } catch (error) {
            notify(error.message);
          }
        }
      });
    },
    async backup() {
      if (session.hasDraft()) throw new Error('Save or discard unsaved tree edits first.');
      await showRecovery({
        version: session.state.version,
        api: session.request,
        dialog,
        modal,
        notify,
        restore: async token => {
          await session.act('restoreBackup', { token });
          sync.pause();
          session.receipts.clear();
          modal.close();
          go('overview');
          notify('Library restored. Sync paused until you save Settings or restart. Game files unchanged.');
        }
      });
    }
  };
}
