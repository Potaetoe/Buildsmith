import { experimentButton } from './coach.js';
import { evidence, newsSource } from './report-evidence.js';
import { btn, esc, fields, fileStatus, icon } from './views.js';

const line = (label, value) => (value ? `<p><b>${label}</b> · ${esc(value)}</p>` : '');

function comparison(build, idea, technique) {
  const current = build.character?.fields || build;
  const plan = build.treePlan;
  const additions = plan?.ids?.filter(id => !plan.base?.includes(id)).length;
  const identity = [current.className, current.level && 'Level ' + current.level, current.patch];
  const meta = [
    { now: 'Try now', later: 'Plan for later', unknown: 'Requirements unconfirmed' }[idea.applicability],
    { experiment: 'AI experiment', player: 'Player strategy' }[idea.origin],
    idea.confidence && idea.confidence + ' confidence',
    !technique && idea.timing
  ];
  const details = ['skills', 'gear', 'passives']
    .filter(k => current[k])
    .map(k => `<details><summary>${fields[k]}</summary><p class="preserve">${esc(current[k])}</p></details>`);
  return `<details><summary>Compare with my build</summary>
    <div class="report-meta">${esc(meta.filter(Boolean).join(' · '))}</div>
    ${line('Why it matters', idea.relevance)}${line('Gain', idea.gain)}${technique ? '' : line('Tradeoff', idea.tradeoff)}
    <div class="idea-compare">
      <div><h3>${build.character ? 'Imported character' : 'Current build'}</h3>
        <p>${esc(identity.filter(Boolean).join(' · '))}</p>
        ${line('Goal', build.goal)}${line('Saved rotation', build.rotation)}
        ${additions ? line('Planned additions', additions + ' passive points') : ''}
        ${details.join('')}
      </div>
      <div><h3>Proposed change</h3>
        ${technique ? '' : `<p>${esc(idea.change)}</p>`}
        ${technique ? '' : line('Difference', idea.difference)}${line('PoE2 rule', idea.rule)}${line('How it works', idea.mechanism)}
        ${technique ? '' : line('Requirements', idea.requirements) + line('Test', idea.test)}
        ${line('Measure', idea.measure)}
      </div>
    </div>
  </details>`;
}

function canTrack(build, idea, sources) {
  if (!idea.addition && idea.applicability !== 'later') return false;
  if (build.futureTechniques?.some(item => item.title === idea.title && item.change === idea.change))
    return false;
  return sources.some(
    s =>
      s.evidence === 'observed' &&
      !s.cached &&
      !s.supersededBy &&
      ['discovery', 'demonstration'].includes(s.status)
  );
}

function ideaCard(build, idea, index, stale) {
  const { news } = build;
  const key = String(index);
  const sources = (idea.sourceIds || []).map(i => news.sources?.[i]).filter(Boolean);
  const legacy = idea.passiveIds?.length && news.passivePool !== 'ordinary';
  const ids = legacy ? [] : idea.passiveIds || [];
  const technique = news.mode === 'techniques' && idea.origin === 'player';
  const measured = news.pob?.tests?.find(t => t.ideaTitle === idea.title);
  const status = !measured
    ? 'Needs an in-game test'
    : measured.future || measured.active
      ? 'Partial PoB2 test'
      : 'PoB2 measured skill stats';
  const supported = sources.length > 0 && sources.length === idea.sourceIds.length;
  const apply = !stale && supported && ids.length && build.character;
  const track = !stale && technique && canTrack(build, idea, sources);
  const passives = ids.map((id, i) => idea.treePicks?.[i]?.name || 'Passive ' + id);
  const actions = [
    apply && btn('apply-idea', 'Apply to plan', 'check', 'solid', key),
    technique && !stale && experimentButton(index),
    track && btn('defer-idea', 'Save for later', 'book', '', key),
    supported && btn('save-idea', 'Save idea to notes', 'book', '', key)
  ].filter(Boolean);
  return `<article class="ref idea" tabindex="-1">
    <div class="block-head">${icon(idea.kind === 'replay' ? 'refresh' : 'bolt')}<h3>${esc(idea.title)}</h3></div>
    <small>${esc(evidence(sources))} · ${status}</small>
    ${technique && idea.change !== news.answer ? `<p>${esc(idea.change)}</p>` : ''}
    ${technique ? line('Difference', idea.difference) + line('When', idea.timing) + line('Tradeoff', idea.tradeoff) + line('Before trying', idea.requirements) + line('Test', idea.test) : ''}
    ${comparison(build, idea, technique)}
    ${sources.length ? `<details><summary>Supporting sources (${sources.length})</summary>${sources.map(newsSource).join('')}</details>` : ''}
    ${legacy ? '<p class="hint">Earlier passive picks may include Ascendancy points. Review the tree before making changes.</p>' : line('Suggested passives', passives.join(', '))}
    ${ids.length ? `<details><summary>Passive IDs</summary>${esc(ids.join(', '))}</details>` : ''}
    ${actions.length ? `<div class="flex wrap">${actions.join('')}</div>` : ''}
  </article>`;
}

function receipt(build, files) {
  const previous = build.ideaReview?.planUpdate;
  const change = previous?.canUndo ? previous : build.news.planUpdate;
  if (!change || change.superseded) return '';
  const additions = (change.added || []).map(
    (_id, i) => `<li>Added ${esc(change.names?.[i] || 'passive')}</li>`
  );
  return `<section class="plan-summary" id="idea-receipt" tabindex="-1"><h3>Passive plan</h3>
    <p role="status">${esc(change.message)}</p>
    ${change.canUndo ? `<ul class="lines">${additions.join('')}</ul>` : ''}
    <div class="flex wrap">${btn('tab', 'Passive tree', 'tree', '', 'tree')}
      ${change.canUndo ? btn('undo-picks', 'Undo plan changes', 'hist') : ''}</div>
    ${fileStatus(files)}
  </section>`;
}

/** Preserve backend indexes when folding extra ideas under their titles. */
export function newsIdeas(build, stale, files) {
  const cards = (build.news.ideas || []).map((idea, index) => {
    const card = ideaCard(build, idea, index, stale);
    return index ? `<details class="ref"><summary>${esc(idea.title)}</summary>${card}</details>` : card;
  });
  return receipt(build, files) + cards.join('');
}
