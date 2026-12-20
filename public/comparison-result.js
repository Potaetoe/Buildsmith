import { esc } from './views.js';

const number = new Intl.NumberFormat('en', { maximumFractionDigits: 3 });
const value = n => (Number.isFinite(n) ? number.format(n) : '—');

/** Show changed PoB2 values first, preserving unchanged values for inspection. */
export function comparisonResult({ before, after, skill, warnings = [] }) {
  const changed = [],
    same = [];
  for (const label of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = before[label],
      b = after[label];
    const diff = Number.isFinite(a) && Number.isFinite(b) ? b - a : null;
    const delta = diff === null ? '—' : (diff > 0 ? '+' : '') + value(diff);
    const rows = value(a) === value(b) ? same : changed;
    rows.push(
      `<tr><th scope="row">${esc(label)}</th><td>${value(a)}</td><td>${value(b)}</td><td>${delta}</td></tr>`
    );
  }
  const table = rows =>
    `<table><thead><tr><th>Stat</th><th>Before</th><th>After</th><th>Change</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
  const dps = 'Skill DPS',
    gain = before[dps] > 0 ? (after[dps] / before[dps] - 1) * 100 : 0;
  const change = Math.abs(gain) >= 0.05 ? ' · ' + (gain > 0 ? '+' : '') + gain.toFixed(1) + '% DPS' : '';
  return `<h3>${esc(skill)}${change}</h3>
 ${warnings.map(w => '<p class="character-warning">' + esc(w) + '</p>').join('')}
 ${changed.length ? table(changed) : '<p>No visible change in the stats PoB2 reported.</p>'}
 ${same.length ? '<details><summary>Unchanged stats (' + same.length + ')</summary>' + table(same) + '</details>' : ''}
 <p class="hint">PoB2 uses your saved settings. Damage is for the selected skill. Actual fights and your full rotation may differ.</p>`;
}

/** Require the same slot, selected skill and baseline as the original trial. */
export function targetResult(test, result, changes) {
  if (!test?.target) return '';
  if (changes.gear?.slot !== test.target.slot || changes.skill || changes.plan || result.skill !== test.skill)
    return '<p class="hint">Test only the target slot with the original skill to compare this recommendation.</p>';
  const labels = {
    Lightning: 'Lightning resist (%)',
    Cold: 'Cold resist (%)',
    Fire: 'Fire resist (%)',
    Chaos: 'Chaos resist (%)',
    Life: 'Life',
    Strength: 'Strength',
    Dexterity: 'Dexterity',
    Intelligence: 'Intelligence'
  };
  const stat = Object.entries(labels).find(([name]) => test.target.line.includes(name))?.[1];
  if (
    !stat ||
    !Number.isFinite(result.after[stat]) ||
    !(test.after[stat] > test.before[stat]) ||
    Object.keys(test.before).some(k => test.before[k] !== result.before[k])
  )
    return '<p class="stale">The baseline or target could not be matched. Refresh the review first.</p>';
  const losses = Object.keys(result.before).filter(k =>
    k === 'Mana cost' ? result.after[k] > result.before[k] : result.after[k] < result.before[k]
  );
  const met = result.after[stat] >= test.after[stat];
  const title = !met
    ? 'Below target'
    : losses.length || result.warnings.length
      ? 'Target reached · check trade-offs'
      : 'Target reached';
  return (
    '<h3>' +
    title +
    '</h3><p>' +
    esc(stat) +
    ' · Target ' +
    value(test.after[stat]) +
    ' · Replacement ' +
    value(result.after[stat]) +
    '</p>' +
    losses
      .map(
        k =>
          '<p class="stale">' +
          esc(k) +
          ' ' +
          value(result.before[k]) +
          ' → ' +
          value(result.after[k]) +
          '</p>'
      )
      .join('')
  );
}
