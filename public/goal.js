import { btn, esc, icon } from './views.js';

const goals = ['Finish campaign', 'Survive more hits', 'Beat bosses', 'Clear faster', 'Budget gear upgrades'];

/** A goal belongs to one build. Merely visiting this step never starts a review. */
export function goalView(b) {
  return `<form id="goal-form" class="goal-form">
    <h1>What’s your goal?</h1>
    <p>Pick a preset or describe your build.</p>
    <div class="presets" role="group" aria-label="Goal suggestions">
      ${goals.map(g => `<button type="button" data-preset="${esc(g)}" aria-pressed="${b.goal === g}">${esc(g)}</button>`).join('')}
    </div>
    <label class="field">Build goal
      <textarea name="goal" rows="2" required maxlength="12000" placeholder="For example, switch to Eviscerate and dual wield two-handed swords.">${esc(b.goal)}</textarea>
    </label>
    <label class="field">Skill rotation <small>(optional)</small>
      <textarea name="rotation" rows="2" maxlength="12000" placeholder="Packs: …&#10;Bosses: …">${esc(b.rotation)}</textarea>
    </label>
    <p class="hint">Saved on this PC. A live check shares your goal and rotation with Codex.</p>
    <div class="step-actions">${btn('tab', 'Character', 'back', 'plain', 'overview')}
      <button type="submit" class="solid">Save and continue ${icon('arrow')}</button></div>
  </form>`;
}

export function bindGoal(form, build, save, notify) {
  const { goal, rotation } = form.elements;
  const buttons = form.querySelectorAll('[data-preset]');
  function refresh() {
    goal.setCustomValidity('');
    form.dataset.dirty = String(
      goal.value !== (build.goal || '') || rotation.value !== (build.rotation || '')
    );
    for (const button of buttons)
      button.setAttribute('aria-pressed', String(button.dataset.preset === goal.value));
  }
  for (const button of buttons)
    button.onclick = () => {
      goal.value = button.dataset.preset;
      refresh();
      goal.focus();
    };
  form.oninput = refresh;
  form.onsubmit = async event => {
    event.preventDefault();
    if (!goal.value.trim()) {
      goal.setCustomValidity('Describe your goal or choose a suggestion.');
      return goal.reportValidity();
    }
    form.inert = true;
    try {
      await save({ goal: goal.value, rotation: rotation.value });
    } catch (error) {
      notify(error.message);
    } finally {
      form.inert = false;
    }
  };
}
