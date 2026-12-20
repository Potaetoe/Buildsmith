import { checks } from './report-checks.js';

// A tab can disappear during a search. Resolve the counter again on each tick.
function trackProgress(signal, api, counter) {
  const started = Date.now();
  let pending = false;
  return setInterval(async () => {
    const target = counter();
    if (!target || pending || signal.aborted) return;
    const seconds = Math.floor((Date.now() - started) / 1000) + 's';
    pending = true;
    try {
      const { count, channels, limit } = await api('news-progress', undefined, signal);
      if (!signal.aborted)
        target.textContent = [seconds, count + (limit ? ' of ' + limit : '') + ' searches', ...channels].join(
          ' · '
        );
    } catch {
      if (!signal.aborted) target.textContent = seconds;
    } finally {
      pending = false;
    }
  }, 2000);
}

/** Own one cancellable guided request and retain the last failure for a deliberate retry. */
export function createChecks({ api, act, counter, show, render, notify, settings, keepDraft }) {
  let current = null,
    lastMode = '',
    lastError = '',
    lastCharacterReview = false;

  function progress() {
    return {
      busy: Boolean(current),
      requestMode: current?.mode,
      newsMode: current?.newsMode,
      lastMode,
      lastError,
      lastCharacterReview
    };
  }

  async function run(mode, { newsMode, characterReview = false } = {}) {
    if (current) return;
    const ctrl = new AbortController();
    current = { mode, newsMode, ctrl };
    lastError = '';
    lastMode = mode;
    lastCharacterReview = characterReview;
    let timer;
    try {
      show(mode);
      if (mode === 'news' || characterReview) timer = trackProgress(ctrl.signal, api, counter);
      if (mode === 'news') {
        await act('news', { mode: newsMode, confirmCloud: true }, ctrl.signal);
      } else {
        const result = await act(
          'research',
          { confirmCloud: true, characterReview, keepDraft: keepDraft(), settings: settings() },
          ctrl.signal
        );
        if (characterReview && result?.planUpdate) notify(result.planUpdate.message);
      }
    } catch (e) {
      if (ctrl.signal.aborted) notify('Request stopped.');
      else
        lastError =
          mode === 'news'
            ? 'This check couldn’t finish. ' + (e.message || 'Check the connection and try again.')
            : e.message || 'The request failed. Try again.';
    } finally {
      clearInterval(timer);
      ctrl.abort();
      current = null;
      render();
    }
  }
  return {
    progress,
    get busy() {
      return Boolean(current);
    },
    owns: signal => current?.ctrl.signal === signal,
    stop: () => current?.ctrl.abort(),
    reset() {
      lastMode = '';
      lastError = '';
      lastCharacterReview = false;
    },
    news: mode => run('news', { newsMode: Object.hasOwn(checks, mode) ? mode : 'overview' }),
    research: () => run('research'),
    review: () => run('research', { characterReview: true }),
    retry: () => run('research', { characterReview: lastCharacterReview })
  };
}
