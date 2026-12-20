import { comparisonResult } from './comparison-result.js';
import { btn, esc, sourceLink } from './views.js';

const round = n => Number(n.toFixed(2));

function baseline({ skill, stats }) {
  if (!stats) return '';
  return [
    skill,
    Number.isFinite(stats['Skill DPS']) && round(stats['Skill DPS']) + ' DPS',
    Number.isFinite(stats.Life) && round(stats.Life) + ' life'
  ]
    .filter(Boolean)
    .join(' · ');
}

function highlights({ before, after, skill }) {
  const changed = Object.keys(before).filter(
    key =>
      Number.isFinite(before[key]) && Number.isFinite(after[key]) && round(before[key]) !== round(after[key])
  );
  // Keep the short summary focused on DPS when both damage figures changed.
  return changed
    .filter(key => key !== 'Average hit' || !changed.includes('Skill DPS'))
    .slice(0, 4)
    .map(key => {
      const label = key === 'Skill DPS' && skill ? skill + ' DPS' : key;
      return `${label} ${round(before[key])} → ${round(after[key])}`;
    })
    .join(' · ');
}

function testScope(test) {
  if (test.target) return 'One modifier only';
  if (test.active) return 'Mana cost only';
  if (test.future) return 'Partial test';
  return test.warnings?.length ? 'Check requirements' : 'PoB2 measured';
}

function provenance(test) {
  if (test.link) return test.observed ? 'Source link matched' : 'Check source';
  return test.label?.includes('passive') ? 'Local tree comparison' : 'Source unverified';
}

function option(test, index, answer, allowGear, ranked) {
  const delta = highlights(test);
  const warnings = (test.warnings || []).map(w => `<p class="stale">${esc(w)}</p>`).join('');
  const table = `<div class="pob-table">${comparisonResult({ ...test, warnings: [] })}</div>`;
  const noChange = 'No visible change in these stats.';
  if (!ranked && !test.rank && !test.reason) {
    return `<p><strong>${esc(test.label)}</strong><br>${esc(delta || noChange)}</p>${warnings}
      <details><summary>See PoB2 numbers</summary>${table}</details>`;
  }

  const first = !test.future && test.rank === 1;
  const badge = test.future
    ? 'For later'
    : first
      ? '1 · Try first'
      : test.rank
        ? '#' + test.rank
        : 'Unranked';
  const summary = [test.reason?.replace(/\.$/, ''), delta].filter(Boolean).join(' · ');
  const advice = test.advice && !answer.includes(test.advice) ? `<p>${esc(test.advice)}</p>` : '';
  const caution = test.tradeoff ? `<p class="hint">${esc(test.tradeoff)}</p>` : '';
  const context = advice + caution + sourceLink(test);
  const gear =
    allowGear && test.target
      ? `<div>${btn('target-item', 'Test a replacement', 'shield', '', String(index))}</div>`
      : '';
  return `<div class="pob-option${first ? ' pob-first' : ''}">
    <div class="pob-title"><span>${esc(badge)}</span><strong>${esc(test.label)}</strong></div>
    <p class="pob-delta">${esc(summary || noChange)}</p>
    <small>${testScope(test)} · ${provenance(test)}</small>
    ${first ? context : ''}${gear}${warnings}
    <details><summary>See PoB2 numbers</summary>${first ? '' : context}${table}</details>
  </div>`;
}

function unmeasured(item) {
  return `<p>Needs an in-game test · ${esc(item.advice)}</p>
    <small>${esc(item.tradeoff)} · ${item.observed ? 'Source link matched' : 'Check source'}</small>
    ${sourceLink(item)}`;
}

/**
 * Summarize independent PoB2 trials. Only a current character review may link
 * a gear action to the corresponding trial in the active report.
 */
export function measurement(pob, answer = '', allowGear = false) {
  if (!pob) return '';
  const tests = pob.tests || [];
  const title = tests.length
    ? 'PoB2 · Tested on a copy'
    : pob.stats
      ? 'PoB2 · Current build only'
      : 'Not tested in PoB2';
  const current = baseline(pob);
  return `<div class="pob-check"><strong>${title}</strong>
    ${current ? `<p class="hint">${esc(current)}</p>` : ''}
    ${tests.map((test, i) => option(test, i, answer, allowGear, pob.ranking)).join('')}
    ${(pob.unmeasured || []).map(unmeasured).join('')}
    ${pob.ranking && tests.length ? `<details><summary>How these are ranked</summary><p>${esc(pob.ranking)}</p></details>` : ''}
    ${pob.note ? `<p>${esc(pob.note)}</p>` : ''}
    ${tests.length ? '<small>Each test is separate. Check timing and requirements in game.</small>' : ''}
  </div>`;
}
