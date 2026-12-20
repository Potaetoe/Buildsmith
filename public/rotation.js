import { esc, btn } from './views.js';
import { routines, sequenceCost, resourceBalance } from './rotation-costs.js';
export { routines, sequenceCost, resourceBalance };

/** Keep both editable sequences local to this report. */
export function mountRotation(root, b, proof) {
  if (!root || !proof?.costs?.length) return;
  const names = [
    ...new Set([
      ...proof.costs.map(c => c.name),
      ...(b.character?.fields.skills || '')
        .split('\n')
        .map(line => line.split(/[+([]/)[0].trim())
        .filter(Boolean)
    ])
  ];
  const saved = routines(b.rotation, names);
  if (!saved.length) saved.push({ label: 'Rotation', steps: [proof.skill] });
  const tests = proof.tests.filter(
    t =>
      !t.future &&
      !t.active &&
      Number.isFinite(t.after['Mana cost']) &&
      t.before['Mana cost'] !== t.after['Mana cost'] &&
      t.before['Mana cost'] === proof.costs.find(c => c.name === t.skill)?.mana
  );
  const options = (rows, selected) =>
    rows
      .map(
        (s, i) =>
          '<option value="' + i + '" ' + (i === selected ? 'selected' : '') + '>' + esc(s) + '</option>'
      )
      .join('');
  root.innerHTML =
    '<summary>Compare rotations</summary><p class="hint">Check the steps inferred from your saved rotation. Count one use per step. Remove conditional skills or add repeats as needed. Edits stay here.</p>' +
    '<details><summary>Saved rotation</summary><p>' +
    esc(b.rotation) +
    '</p></details>' +
    '<div class="filter-controls"><label class="field">Routine<select data-routine>' +
    options(
      saved.map(r => r.label),
      0
    ) +
    '</select></label>' +
    '<label class="field">Second sequence<select data-change>' +
    options(['Current gems', ...tests.map(t => t.label)], 0) +
    '</select></label></div>' +
    '<details data-resource><summary>Track charges or Rage</summary><p class="hint">Enter observed gains (+) and spending (−) per step. Zero means no change. Assumes no expiry or cap.</p><select aria-label="Resource"><option>Frenzy charges</option><option>Rage</option><option>Power charges</option><option>Endurance charges</option></select></details>' +
    '<div class="overview" data-sequences></div><p role="status"></p><p class="hint">Check Frenzy, Rage, cooldowns and recovery in combat. Channel duration, damage over time and conditional effects are outside this estimate.</p>';
  const list = root.querySelector('[data-sequences]'),
    routine = root.querySelector('[data-routine]'),
    change = root.querySelector('[data-change]');
  const resource = root.querySelector('[data-resource]');
  let sides, changes;
  resource.ontoggle = draw;
  resource.onchange = () => {
    changes = sides.map(steps => steps.map(() => 0));
    draw();
  };
  function update() {
    const test = tests[Number(change.value) - 1];
    const costs = proof.costs.map(c =>
      test && test.skill === c.name ? { ...c, mana: test.after['Mana cost'] } : c
    );
    const totals = sides.map((steps, i) => sequenceCost(steps, i ? costs : proof.costs));
    const available = proof.stats['Free mana'];
    list.querySelectorAll('output').forEach((out, i) => {
      const { mana, unknown } = totals[i];
      out
        .closest('section')
        .querySelectorAll('small')
        .forEach((el, j) => {
          const step = sequenceCost([sides[i][j]], i ? costs : proof.costs);
          el.textContent = step.unknown.length ? '? mana' : step.mana + ' mana';
        });
      const balance = resource.open && resourceBalance(changes[i]);
      out.textContent =
        mana +
        ' mana' +
        (unknown.length ? ' counted · unknown cost for ' + unknown.join(', ') : '') +
        (mana > available ? ' · exceeds free mana' : '') +
        (balance
          ? ' · ' +
            resource.querySelector('select').value +
            ' · need ' +
            balance.required +
            ' at start · net ' +
            (balance.net > 0 ? '+' : '') +
            balance.net
          : resource.open
            ? ' · Enter whole numbers'
            : '');
    });
    const diff = totals[1].mana - totals[0].mana;
    root.querySelector('[role=status]').textContent =
      (totals.some(t => t.unknown.length)
        ? 'Partial totals. Check unknown steps in game.'
        : diff
          ? Math.abs(diff) + (diff > 0 ? ' more' : ' less') + ' mana per sequence.'
          : 'Same mana per sequence.') +
      (Number.isFinite(available) ? ' Free mana · ' + available : '') +
      (Number.isFinite(proof.stats['Free Spirit']) ? ' · Free Spirit ' + proof.stats['Free Spirit'] : '');
  }
  function draw() {
    list.innerHTML = sides
      .map(
        (steps, i) =>
          '<section><h3>' +
          (i ? 'Try instead' : 'Current') +
          '</h3>' +
          steps
            .map(
              (name, j) =>
                '<div class="flex"><label>' +
                (j + 1) +
                ' <select aria-label="' +
                (i ? 'Proposed' : 'Current') +
                ' step ' +
                (j + 1) +
                '">' +
                options(names, names.indexOf(name)) +
                '</select></label><small></small>' +
                (resource.open
                  ? '<input type="number" aria-label="' +
                    (i ? 'Proposed' : 'Current') +
                    ' resource change step ' +
                    (j + 1) +
                    '" value="' +
                    esc(changes[i][j]) +
                    '" min="-999" max="999">'
                  : '') +
                (steps.length > 1
                  ? btn('drop-step', '', 'close', 'ghost tiny', String(j), 'Remove step ' + (j + 1))
                  : '') +
                '</div>'
            )
            .join('') +
          (steps.length < 20 ? btn('add-step', 'Add step', 'plus', 'plain') : '') +
          '<output></output></section>'
      )
      .join('');
    list.querySelectorAll('section').forEach((el, i) => {
      el.querySelectorAll('select').forEach((s, j) => {
        s.onchange = () => {
          sides[i][j] = names[s.value];
          changes[i][j] = 0;
          const input = el.querySelectorAll('input')[j];
          if (input) input.value = 0;
          update();
        };
      });
      el.querySelectorAll('input').forEach((input, j) => {
        input.oninput = () => {
          changes[i][j] = input.valueAsNumber;
          update();
        };
      });
      el.querySelectorAll('button').forEach(button => {
        button.onclick = e => {
          e.stopPropagation();
          if (button.dataset.act === 'add-step') {
            sides[i].push(sides[i].at(-1));
            changes[i].push(0);
          } else {
            sides[i].splice(Number(button.dataset.value), 1);
            changes[i].splice(Number(button.dataset.value), 1);
          }
          draw();
        };
      });
    });
    update();
  }
  routine.onchange = () => {
    sides = [0, 1].map(() => [...saved[routine.value].steps]);
    changes = sides.map(steps => steps.map(() => 0));
    draw();
  };
  change.onchange = update;
  routine.onchange();
}
