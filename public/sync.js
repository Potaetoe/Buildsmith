/** Pause sync while a player is editing, viewing a preview or running a check. */
export function createSync(session, { blocked, render, notify, status }) {
  let syncing = false;
  let paused = false;
  let label = 'Checking PoB2…';
  function describe(value) {
    label = value;
    status(label);
  }
  function preference() {
    describe(paused ? 'PoB2 sync paused' : session.prefs().sync ? 'PoB2 sync on' : 'PoB2 sync off');
  }
  async function sync(first = false) {
    if (paused || !session.state || session.state.recoveryRequired || !session.prefs().sync) {
      preference();
      return;
    }
    if (syncing || blocked() || session.keepDraft()) return;
    syncing = true;
    try {
      const result = await session.characterAPI('sync', { version: session.state.version });
      describe(
        result.conflicts
          ? 'PoB2 · Review changes'
          : result.skipped
            ? 'PoB2 · Check linked saves'
            : 'PoB2 sync on'
      );
      if (result.updated && result.state.version > session.state.version) {
        const select = first && !session.build()?.character;
        session.accept(result, select);
        if (!first) {
          // Never clear a dialog or typed input when the scan finishes after navigation.
          if (!blocked()) render();
          notify(
            'Synced ' +
              result.updated +
              (result.updated === 1 ? ' build' : ' builds') +
              ' from PoB2. See History for changes.'
          );
        }
      }
    } catch (error) {
      describe('PoB2 sync paused');
      if (first || /changed|reload/i.test(error.message)) notify(error.message);
    } finally {
      syncing = false;
    }
  }
  return {
    sync,
    get label() {
      return label;
    },
    pause() {
      paused = true;
      preference();
    },
    resume() {
      paused = false;
      preference();
    }
  };
}
