import { btn, date, esc } from './views.js';
import { localChecks } from './local-checks.js';
export { localChecks };

const labels = {
  better: 'Helped',
  worse: 'Made things worse',
  same: 'No change',
  failed: 'Could not use it'
};
const logButton = (ref, label) => btn('log-trial', label, 'edit', '', ref);
export const experimentButton = index => logButton('idea:' + index, 'Did this help?');

export function coach(b, focus = 'all') {
  const checks = localChecks(b, focus),
    trials = b.experiments || [];
  const row = check =>
    '<p>' + esc(check.message) + '</p>' + (check.ref ? logButton(check.ref, 'Did this help?') : '');
  const results = trials
    .map(
      t =>
        '<details><summary>' +
        esc(t.title) +
        ' · ' +
        esc(labels[t.outcome]) +
        '</summary>' +
        '<p class="hint">' +
        esc(
          [date(t.date), t.setup.level && 'Level ' + t.setup.level, t.setup.patch].filter(Boolean).join(' · ')
        ) +
        '</p>' +
        [t.change, t.measure, t.notes]
          .filter(Boolean)
          .map(text => '<p class="preserve">' + esc(text) + '</p>')
          .join('') +
        logButton('edit:' + t.id, 'Edit result') +
        '</details>'
    )
    .join('');
  return (
    '<section class="ref"><div class="bar"><h3>Quick check</h3><small>On this PC · Free</small></div>' +
    row(checks[0]) +
    (checks.length > 1
      ? '<details><summary>More checks (' +
        (checks.length - 1) +
        ')</summary>' +
        checks.slice(1).map(row).join('') +
        '</details>'
      : '') +
    '<div class="bar">' +
    logButton('new', 'Log a test') +
    (trials.length ? '<small>Last result · ' + esc(labels[trials[0].outcome]) + '</small>' : '') +
    '</div>' +
    (results ? '<details><summary>Test log (' + trials.length + ')</summary>' + results + '</details>' : '') +
    '</section>'
  );
}

/** Save trial notes only when the player submits a result. */
export function openExperiment(b, value, { dialog, modal, act, render, notify }) {
  const [kind, i, j] = value.split(':');
  const prior = b.experiments?.find(t => value === 'edit:' + t.id);
  const idea = kind === 'idea' ? b.news?.ideas[i] : kind === 'saved' ? b.discoveries?.[i]?.ideas[j] : null;
  if (!prior && !idea && value !== 'new') throw new Error('Choose a current tip or test.');
  const linked = prior?.linked || !!idea,
    source = prior || idea;
  dialog(
    prior ? 'Edit result' : 'Log a test',
    '<form id="trial">' +
      (linked
        ? '<h3>' + esc(source.title) + '</h3><p>' + esc(source.change) + '</p>'
        : '<label class="field">What did you try?<input name="title" required maxlength="160" value="' +
          esc(prior?.title) +
          '" placeholder="Swapped a support gem"></label>') +
      (idea?.test ? '<p class="hint">' + esc(idea.test) + '</p>' : '') +
      '<label class="field">What happened?<select name="outcome" required><option value="">Choose a result</option>' +
      Object.entries(labels)
        .map(
          ([key, label]) =>
            '<option value="' +
            key +
            '" ' +
            (prior?.outcome === key ? 'selected' : '') +
            '>' +
            label +
            '</option>'
        )
        .join('') +
      '</select></label>' +
      '<label class="field">Before and after (optional)<input name="measure" maxlength="120" value="' +
      esc(prior?.measure) +
      '" placeholder="Same boss, 45 seconds → 39 seconds"></label>' +
      '<label class="field">Notes (optional)<textarea name="notes" rows="2" maxlength="500">' +
      esc(prior?.notes) +
      '</textarea></label>' +
      '<p class="hint">' +
      (linked
        ? 'With sharing on, Codex can use the tip and result. Measurements and notes stay on this PC.'
        : 'Personal tests stay on this PC.') +
      '</p>' +
      '<div class="actions">' +
      (prior ? '<button type="button" id="remove-trial">Delete result</button>' : '') +
      btn('close', 'Cancel') +
      '<button type="submit" class="solid">Save result</button></div></form>'
  );
  const form = modal.querySelector('#trial');
  async function save(data) {
    if (form.inert) return;
    form.inert = true;
    try {
      await act('recordExperiment', { ref: value, ...data });
      modal.close();
      render();
      notify(data.remove ? 'Result deleted.' : 'Saved in the test log in Review.');
    } catch (e) {
      form.inert = false;
      notify(e.message);
    }
  }
  form.onsubmit = e => {
    e.preventDefault();
    void save(Object.fromEntries(new FormData(form)));
  };
  if (prior)
    form.querySelector('#remove-trial').onclick = e => {
      const button = e.currentTarget;
      if (button.dataset.confirm) return void save({ remove: true });
      button.dataset.confirm = 'yes';
      button.textContent = 'Confirm delete';
    };
}
