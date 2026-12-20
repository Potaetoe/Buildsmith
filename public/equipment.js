import { esc, heading } from './views.js';

const priorities = {
  balanced: 'Balanced',
  defence: 'Defence first',
  offence: 'Offence first',
  attributes: 'Attributes first'
};
import { compareEquipment, equipmentRows, isSample } from './item-stats.js';
export { compareEquipment, equipmentRows };

const sampleBoots = [
  'Item Class: Boots',
  'Rarity: Rare',
  'Storm Step',
  'Iron Greaves',
  '--------',
  'Armour: 64',
  '--------',
  'Requirements:',
  'Level: 20',
  '--------',
  '+28 to maximum Life',
  '15% increased Movement Speed',
  '+12% to Lightning Resistance'
].join('\n');
const amount = (n, unit) => (n === null ? '?' : n + unit);
function renderChanges(result, priority) {
  if (result.error) return '<p class="stale">' + esc(result.error) + '</p>';
  if (result.partial)
    return '<p class="stale">Some item stats are missing or unsupported. Check both full items in PoB2 before swapping.</p>';
  const groups = result.stats.toSorted((a, b) => Number(b.group === priority) - Number(a.group === priority));
  const changed = groups.filter(s => s.delta !== 0);
  const lines = changed
    .map(s => {
      const difference =
        s.delta === null ? 'Check manually' : (s.delta > 0 ? '+' : '') + amount(s.delta, s.unit);
      return `<div class="row bar"><span>${esc(s.label)}</span><span>${amount(s.from, s.unit)} → ${amount(s.to, s.unit)} &nbsp; <b class="${s.delta > 0 ? 'status' : 'stale'}">${difference}</b></span></div>`;
    })
    .join('');
  const check = result.locked
    ? 'Requires level ' + result.required + '. Wait before equipping.'
    : 'Check level, attributes and skill requirements in PoB2.';
  return `<h3>${esc(result.name)}</h3><p class="${result.locked ? 'stale' : 'hint'}">${check}${result.unknownSlot ? ' Confirm slot and weapon compatibility.' : ''}</p>
 ${lines || '<p>No changes in the stats we could compare.</p>'}
 <p class="hint">Item stats only. Missing bonuses count as zero. A question mark means a property could not be compared. Check conditional effects and full build damage in PoB2.</p>
 <details><summary>Other lines to check</summary><div class="overview">${[result.oldOther, result.other].map((items, i) => '<div><b>' + (i ? 'New' : 'Equipped') + '</b><p class="preserve">' + esc(items.join('\n') || 'None') + '</p></div>').join('')}</div></details>`;
}

export function equipment(build) {
  const rows = equipmentRows(build);
  const title = heading('Compare gear', '', 'Free on this PC. Your items and plan stay unchanged.');
  if (!rows.length)
    return title + '<div class="empty">Import a character with equipment to compare items.</div>';
  return (
    title +
    `<div class="ref"><div class="overview">
 <label class="field">Equipped item<select id="gear-slot">${rows.map((row, i) => '<option value="' + i + '" data-slot="' + esc(row.slot) + '">' + esc(row.slot + ' · ' + row.name) + '</option>').join('')}</select></label>
 <label class="field">Gear priority<select id="gear-priority">${Object.entries(priorities)
   .map(([key, value]) => '<option value="' + key + '">' + value + '</option>')
   .join('')}</select></label></div>
 <label class="field">New item<textarea id="gear-paste" rows="4" spellcheck="false" placeholder="Hover over an item in PoE2, press Ctrl+C, then paste its English text here."></textarea></label>
 <div class="flex">${isSample(build) && rows[0].name === 'Sample boots' ? '<button type="button" id="gear-example" class="solid">Try sample boots</button><span class="hint">Practice with made-up items.</span>' : ''}
 ${build.character ? '<button type="button" id="gear-build" class="solid" hidden>Test in my build</button>' : ''}
 <button type="button" id="gear-clear">Clear item</button></div></div>
 <section id="gear-results" aria-live="polite" class="ref">Paste one item to see what you gain and lose.</section>`
  );
}

/** Bind a single comparison, keeping clipboard text local to the current view. */
export function bindEquipment(container, build, preferences = {}, savePref = () => {}) {
  const find = id => container.querySelector('#gear-' + id);
  const paste = find('paste');
  if (!paste) return;
  const slot = find('slot'),
    priority = find('priority'),
    result = find('results'),
    rows = equipmentRows(build);
  if (Object.hasOwn(priorities, preferences.gearPriority)) priority.value = preferences.gearPriority;
  function update() {
    if (find('build')) find('build').hidden = !paste.value.trim();
    if (!paste.value.trim()) {
      result.textContent = 'Paste one item to see what you gain and lose.';
      return;
    }
    result.innerHTML = renderChanges(
      compareEquipment(rows[Number(slot.value)], paste.value, build.character?.fields?.level ?? build.level),
      priority.value
    );
  }
  paste.oninput = slot.onchange = update;
  priority.onchange = () => {
    update();
    savePref({ gearPriority: priority.value });
  };
  if (find('example'))
    find('example').onclick = () => {
      paste.value = sampleBoots;
      update();
    };
  find('clear').onclick = () => {
    paste.value = '';
    update();
    paste.focus();
  };
}
