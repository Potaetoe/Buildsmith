import { btn, esc, fields, icon } from './views.js';
import { characterPanel } from './characters.js';

const sample = b => !b.character && b.research?.origin === 'starter';
const identity = b =>
  [b.level && 'Level ' + b.level, b.className, b.character?.league].filter(Boolean).join(' · ');

/** Keep the bundled example visibly distinct from a player's imported snapshot. */
export function buildRows(builds, active, home = false) {
  return builds
    .map(
      b => `<div class="saved-row">
    <span class="sigil">${icon('sword', 23)}</span>
    <div><div class="flex wrap"><h3>${esc(b.name)}</h3>
      ${sample(b) ? '<span class="sample-label">Sample</span>' : ''}
      ${!home && b.id === active ? '<small class="status">Selected</small>' : ''}</div>
      <small>${esc(identity(b) || b.game)}</small></div>
    ${btn(home && sample(b) ? 'tab' : 'select', home && sample(b) ? 'Try sample' : 'Open', 'arrow', 'next', home && sample(b) ? 'goal' : b.id)}
  </div>`
    )
    .join('');
}

function profileFields(b) {
  const items = Object.entries(fields).filter(([key]) => !['level', 'className'].includes(key));
  return `<details class="profile-fields ref"><summary>Skills, gear and build notes</summary>
    ${items
      .map(
        ([key, label]) => `<div class="row"><div class="bar"><b>${esc(label)}</b>
      ${btn('edit', '', 'edit', 'ghost tiny', key, 'Edit ' + label.toLowerCase())}</div>
      <div class="preserve">${esc(b[key] || 'Not set')}</div></div>`
      )
      .join('')}
  </details>`;
}

function welcome(builds, b) {
  return `<section class="hero">
    <div class="hero-copy">
      <div class="eyebrow">${icon('sword')} Build planner</div>
      <h1>Choose your character</h1>
      <p>Start with a Path of Building 2 save to plan upgrades, pick passives and create your game files.</p>
      <div class="flex wrap">${btn('characters', 'Import from PoB2', 'import', 'solid')}${btn('new', 'Create manually', 'plus')}</div>
    </div>
  </section>
  <div class="library-label bar"><h2>Saved builds</h2>${btn('import', 'Import backup', 'file', 'plain')}</div>
  ${builds.length ? buildRows(builds, b?.id, true) : '<p class="hint">Your saved builds will appear here.</p>'}
  ${!b ? btn('archive-list', 'Restore from archive', 'archive', 'plain') + btn('backup', 'Restore last save', 'hist', 'plain') : ''}`;
}

export function characterView(b, builds) {
  if (!b || (sample(b) && !b.setupComplete)) return welcome(builds, b);
  const c = b.character;
  const edited =
    c &&
    ['level', 'className', 'skills', 'gear', 'passives'].some(
      key => (c.fields[key] || '') !== (b[key] || '')
    );
  const description = [identity(b), b.patch && 'Patch ' + b.patch].filter(Boolean).join(' · ');
  return `<section class="hero">
    <div class="hero-copy">
      <div class="eyebrow">${icon('sword')} ${sample(b) ? 'Sample build' : c ? 'Imported character' : 'Manual build'}</div>
      <h1>${esc(b.name)}</h1><p>${esc(description || b.game)}</p>
      <div class="flex wrap">${btn('tab', b.setupComplete ? 'Review goal' : 'Set a goal', 'arrow', 'solid next', 'goal')}
        ${btn('characters', 'Import from PoB2', 'import')}${btn('options', '', 'dots', 'ghost', '', 'Manage build')}</div>
    </div>
  </section>
  ${edited ? '<p class="character-warning">You edited this build. Reviews use the original import and your current goal.</p>' : ''}
  ${c ? characterPanel(b) : '<p class="hint">Import a PoB2 character to unlock the passive tree and in-game build planner.</p>'}
  ${b.goal ? `<section class="ref goal-line"><div class="bar"><h3>Current goal</h3>${btn('tab', 'Edit goal', 'edit', 'plain', 'goal')}</div><p>${esc(b.goal)}</p></section>` : ''}
  ${profileFields(b)}`;
}
