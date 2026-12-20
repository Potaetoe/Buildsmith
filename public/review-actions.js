import { btn, esc, rows } from './views.js';
import { $, confirmAction, dialog, modal, notify } from './dialogs.js';
import { openExperiment } from './coach.js';

async function showCodex({ request: api, build }) {
  dialog('Codex CLI', '<p id="cli-check" class="hint">Checking the local installation and login…</p>');
  const here = $('#cli-check');
  try {
    const s = await api('codex-status');
    if (!here.isConnected) return;
    const messages = [];
    if (!s.installed) messages.push('Install the Codex CLI and sign in with codex login.');
    else {
      if (!s.signedIn) messages.push('Sign in using codex login under your Windows account.');
      if (!s.supported) messages.push('Update the Codex CLI to use structured output and search.');
      if (s.restricted)
        messages.push(
          'This process is running with network access disabled. Open the desktop application from your regular Windows session.'
        );
      if (s.advisory)
        messages.push(
          'Windows reported a local state or temporary file access error. Check that Codex starts under this Windows account.'
        );
    }
    here.outerHTML =
      '<div class="choices">' +
      rows({
        Installation: s.installed ? 'codex-cli ' + s.version : 'Unavailable',
        Login: s.signedIn ? 'Signed in' : 'Unconfirmed',
        Capabilities: s.supported ? 'Structured reviews supported' : 'Unconfirmed',
        Network: s.restricted ? 'Restricted by host' : 'No host restriction reported'
      }) +
      '</div>' +
      messages.map(t => '<p class="character-warning">' + esc(t) + '</p>').join('') +
      '<p class="hint">Installation and login checks use no model calls. Improve my build uses Codex with your setup, rotation, goal and discoveries. Choose how to apply passives and save files in Settings.</p><div class="actions">' +
      btn('close', 'Close', '', 'plain') +
      btn('codex-status', 'Recheck', 'refresh') +
      (build()?.character && s.signedIn && s.supported && !s.restricted
        ? btn('cli-review', 'Improve my build', 'spark', 'solid')
        : '') +
      '</div>';
  } catch (e) {
    if (here.isConnected) here.textContent = e.message;
  }
}

function revealIdea(index) {
  const idea = document.querySelectorAll('.canvas article.idea')[Number(index)];
  if (!idea) return;
  for (let parent = idea.closest('details'); parent; parent = parent.parentElement.closest('details'))
    parent.open = true;
  idea.focus({ preventScroll: true });
  idea.scrollIntoView({ block: 'center' });
}

/** Coordinate deliberate research actions and guard local drafts against plan changes. */
export function reviewActions({ session, checks, go, render, update }) {
  const { act, build, prefs, keepDraft, exportSettings } = session;
  function requireSavedTree() {
    if (keepDraft()) throw new Error('Save or discard your edits in Passives first.');
  }
  async function review() {
    if (!build()?.character) throw new Error('Choose an imported character first.');
    await checks.review();
  }
  async function changePicks(op) {
    requireSavedTree();
    const result = await act(op, { settings: exportSettings() });
    render();
    notify(result.planUpdate.message);
  }
  function applyIdea(value) {
    requireSavedTree();
    const b = build();
    const index = Number(value);
    const effect = prefs().autoExport ? ' and save both PoE2 files' : ' without writing game files';
    confirmAction(
      'Apply to plan?',
      `Add compatible passives from “${b.news.ideas[index].title}” to your saved plan${effect}. Your imported character stays unchanged.`,
      'Apply to plan',
      async () => {
        const result = await act('applyIdea', { index, date: b.news.date, settings: exportSettings() });
        modal.close();
        render();
        $('#idea-receipt')?.focus();
        notify(result.planUpdate.message);
      }
    );
  }
  const idea = (op, message) => value =>
    update(op, { index: Number(value), date: build().news.date }, message);
  return {
    'log-trial': value => openExperiment(build(), value, { dialog, modal, act, render, notify }),
    'apply-picks': () => changePicks('applyTreePicks'),
    'undo-picks': () => changePicks('undoTreePicks'),
    'view-idea': revealIdea,
    'explore-news': checks.news,
    'review-character': review,
    'cli-review': () => {
      modal.close();
      return review();
    },
    'codex-status': () => showCodex(session),
    'saved-check': savedMode => {
      checks.reset();
      go('discoveries', { savedMode });
    },
    'target-item': value => go('compare', { gearTarget: build().research?.pob?.tests[Number(value)] }),
    research: checks.research,
    retry: checks.retry,
    stop: checks.stop,
    experiment: async () => {
      requireSavedTree();
      await act('experiment');
      go('discoveries');
      notify('Experimental copy created. Your original build is unchanged.');
    },
    'apply-idea': applyIdea,
    'defer-idea': idea('deferIdea', 'Saved for later.'),
    'save-idea': idea('saveIdea', 'Saved the idea and sources to Notes. Undo it in History.'),
    'forget-future': date =>
      confirmAction(
        'Stop tracking this technique?',
        'This removes the reminder. Your earlier research stays in Previous discoveries.',
        'Stop tracking',
        () => update('forgetFuture', { date }, 'Removed the reminder.')
      ),
    proposeStarter: async () => {
      await update('proposeStarter');
      $('.proposal')?.closest('details')?.setAttribute('open', '');
    }
  };
}
