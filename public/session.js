import { defaults } from './settings.js';
import { createReceipts } from './receipts.js';

/** Use the local host's session token for every request, including read-only previews. */
export async function api(path, body, signal) {
  const token = document.querySelector('meta[name=buildsmith]').content;
  const response = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-buildsmith': token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The request failed.');
  return result;
}

export const filterFor = b => ({
  focus: b?.preferences?.focus || 'auto',
  stage: b?.preferences?.stage || 'auto'
});

/** Keep one selection and reject late responses from an earlier library revision. */
export function createSession({ request = api, storage = localStorage, canChange = () => true } = {}) {
  let state,
    active = storage.getItem('active');
  const receipts = createReceipts();
  const build = () => state?.builds.find(b => b.id === active && !b.archived);
  const prefs = () => ({
    ...defaults,
    ...state?.preferences,
    goalGem: build()?.preferences?.goalGem ?? true
  });
  const exportSettings = () => ({
    ...filterFor(build()),
    goal: prefs().goalGem,
    autoExport: prefs().autoExport
  });

  function choose(id) {
    active = id;
    storage.setItem('active', active || '');
  }

  function accept(result, select = false) {
    if (state && result.state.version < state.version) return false;
    state = result.state;
    if (result.files)
      receipts.remember(
        state.builds.find(b => b.id === result.id),
        result.files
      );
    if (select || !build()) {
      const available = state.builds.filter(b => !b.archived);
      const next =
        available.find(b => b.id === result.id) ||
        available.toSorted((a, b) => (b.updated || '').localeCompare(a.updated || ''))[0];
      if (next?.id !== active) choose(next?.id);
    }
    return true;
  }

  async function act(op, data = {}, signal) {
    if (!canChange(signal)) throw new Error('Finish or stop the current request first.');
    if (op === 'research' && data.characterReview) data = { ...data, previewOnly: !prefs().autoApply };
    const result = await request('action', { version: state.version, id: active, op, ...data }, signal);
    accept(result, true);
    return result;
  }

  return {
    get state() {
      return state;
    },
    get active() {
      return active;
    },
    request,
    build,
    prefs,
    choose,
    accept,
    act,
    receipts,
    exportSettings,
    keepDraft: () => Boolean(window.hasTreeDraft?.(active)),
    hasDraft: () => state.builds.some(b => window.hasTreeDraft?.(b.id)),
    characterAPI: (op, options = {}) => request('characters', { op, ...options })
  };
}
