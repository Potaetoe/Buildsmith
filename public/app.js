import { createSession } from './session.js';
import { createChecks } from './checks.js';
import { createUpdates } from './updates.js';
import { createSync } from './sync.js';
import { openCharacters } from './characters.js';
import { showStep } from './workflow.js';
import { helpText } from './navigation.js';
import { importBackup, libraryActions } from './library.js';
import { preferenceActions } from './preferences.js';
import { reviewActions } from './review-actions.js';
import { sourceActions } from './sources.js';
import { exportPlanner, importPlanner } from './planner.js';
import { mountTree } from './passive-editor.js';
import { $, confirmAction, dialog, modal, notify } from './dialogs.js';

const session = createSession({ canChange: signal => !checks.busy || checks.owns(signal) });
let section = 'overview',
  view = {},
  selected;

const checks = createChecks({
  api: session.request,
  act: session.act,
  notify,
  settings: session.exportSettings,
  render: () => {
    // A check can finish while the player is editing a goal on another step.
    if (section === 'goal' && $('#goal-form[data-dirty=true]')) {
      $('.build-context [data-act=stop]')?.remove();
      return;
    }
    render();
  },
  keepDraft: session.keepDraft,
  counter: () => $('#news-elapsed'),
  show: () => go('discoveries')
});
const updates = createUpdates({ api: session.request, modal, $, dialog, notify, hasDraft: session.hasDraft });
const sync = createSync(session, {
  render,
  notify,
  blocked: () =>
    checks.busy || modal.open || !['overview', 'sources', 'history', 'discoveries'].includes(section),
  status: message => {
    const el = $('#sync-status');
    if (el) {
      el.textContent = message;
      el.dataset.status = message === 'PoB2 sync on' ? 'on' : 'off';
    }
  }
});

function render(reset = false) {
  if (selected !== session.active) {
    selected = session.active;
    checks.reset();
    if (!reset || !session.build()) {
      section = 'overview';
      view = {};
    }
  }
  showStep({ session, checks, sync, updates, section, go, ...view });
  if (reset) $('#main').scrollTop = 0;
}

function go(destination, options = {}) {
  section = destination;
  view = options;
  $('#toast').hidden = true;
  render(true);
  $('.steps [aria-current]')?.focus({ preventScroll: true });
}

async function update(op, data, message, reset = false) {
  await session.act(op, data);
  modal.close();
  if (reset) go('overview');
  else render();
  if (message) notify(message);
}

function showCharacters(target) {
  return openCharacters(
    {
      $,
      modal,
      dialog,
      notify,
      characterAPI: session.characterAPI,
      state: session.state,
      active: session.active,
      onReview: actions['review-character'],
      onSaved(result) {
        session.accept(result, true);
        go('goal');
      }
    },
    target
  );
}

const context = { session, checks, sync, updates, render, go, update };
const actions = {
  ...libraryActions(context),
  ...sourceActions(context),
  ...reviewActions(context),
  ...preferenceActions(context),
  tab: destination => {
    if (destination !== section) go(destination);
  },
  close: () => modal.close(),
  help: () => dialog('Using Buildsmith', helpText()),
  characters: () => showCharacters(),
  'refresh-character': () => showCharacters(session.build().character),
  planner: () => exportPlanner(session),
  'import-plan': () => importPlanner(session, (b, external) => mountTree(session, checks, b, external)),
  updates: updates.open,
  'recheck-update': updates.refresh,
  'download-update': updates.download,
  'install-update': updates.install
};

async function dispatch(action, value) {
  if (!Object.hasOwn(actions, action)) return;
  if (session.state?.recoveryRequired && !['backup', 'close', 'help'].includes(action))
    throw new Error('Review the backup first.');
  if (checks.busy && !['close', 'stop', 'tab'].includes(action))
    throw new Error('Finish or stop the current request first.');
  if (
    ['research', 'retry', 'review-character', 'explore-news', 'cli-review'].includes(action) &&
    !session.prefs().cloud
  )
    throw new Error('Live searches are off. Enable Codex in Settings.');
  if (action === 'stop') return actions.stop();
  if (action === 'tab' && value === section) return;
  if (checks.busy && section === 'goal' && $('#goal-form[data-dirty=true]'))
    throw new Error('Stop the check or wait for it to finish before leaving your goal.');
  if (!modal.open && $('#goal-form[data-dirty=true]') && !['help', 'close'].includes(action)) {
    return confirmAction(
      'Discard goal edits?',
      'Your saved goal will stay unchanged.',
      'Discard edits',
      async () => {
        modal.close();
        $('#goal-form').reset();
        $('#goal-form').oninput();
        await actions[action](value);
      }
    );
  }
  await actions[action](value);
}

document.addEventListener('click', event => {
  const button = event.target.closest('button[data-act]');
  if (button || !event.target.closest('.tool-menu')) $('.tool-menu')?.removeAttribute('open');
  if (button) dispatch(button.dataset.act, button.dataset.value).catch(error => notify(error.message));
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !modal.open && $('.tool-menu[open]')) {
    $('.tool-menu').open = false;
    $('.tool-menu summary').focus();
  }
});
document.addEventListener('change', event => {
  if (event.target.id === 'import')
    importBackup(event.target, session, go).catch(error => notify(error.message));
});

/** Open the local library before starting sync and release polling. */
async function start() {
  session.accept({ state: await session.request('state') });
  await sync.sync(true);
  render(true);
  void updates.poll();
  setInterval(updates.poll, 6 * 60 * 60 * 1000);
  setInterval(() => sync.sync(), 4000);
  window.addEventListener('focus', () => sync.sync());
}
start().catch(error => notify(error.message));
