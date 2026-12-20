// Native .build V1 contract. https://www.pathofexile.com/developer/docs/game#buildplanner
const maxBytes = 2 * 1024 * 1024;
const ascendancyId = /^[A-Za-z0-9_]{1,80}$/;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validString = (value, max = 1024) =>
  typeof value === 'string' &&
  value.length <= max &&
  value.isWellFormed() &&
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Only tabs and line breaks are valid controls in planner text.
  !/[\0-\x08\x0b\x0c\x0e-\x1f]/.test(value);

export const passiveId = /^[A-Za-z_][A-Za-z0-9_+.-]{0,199}$/;
export const gemId = /^Metadata\/[Ii]tems\/Gems?\/[a-zA-Z][a-zA-Z0-9_+-]{0,199}$/;
export const uint = value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
export const entryId = entry => (typeof entry === 'string' ? entry : entry.id);

/** Strip markup and control characters before putting a label into game text. */
export function plannerText(value, limit = 200) {
  if (typeof value !== 'string') return '';
  return (
    value
      .replace(/<[^<>]{1,64}>/g, '')
      // biome-ignore lint/suspicious/noControlCharactersInRegex: Planner labels must fit on a single line.
      .replace(/[<>{}\x00-\x1f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, limit)
      .toWellFormed()
  );
}

/** Count all stages of a validated native plan, including shorthand entries. */
export function plannerCounts(plan) {
  return {
    passives: plan.passives?.length ?? 0,
    skills: plan.skills?.length ?? 0,
    supports: (plan.skills ?? []).reduce((total, gem) => total + (gem.support_skills?.length ?? 0), 0),
    slots: plan.inventory_slots?.length ?? 0
  };
}

function check(valid, message) {
  if (!valid) throw new Error(message);
}

function validateInterval(value) {
  if (value === undefined || uint(value)) return;
  check(
    Array.isArray(value) && value.length === 2 && value.every(uint) && value[0] <= value[1],
    'Invalid planner level interval.'
  );
}

function validateSlot(entry) {
  check(
    validString(entry.inventory_id, 100) && /^\w+$/.test(entry.inventory_id),
    'Invalid planner inventory slot.'
  );
  for (const key of ['slot_x', 'slot_y']) {
    check(entry[key] === undefined || uint(entry[key]), 'Invalid planner slot index.');
  }
  check(entry.unique_name === undefined || validString(entry.unique_name), 'Invalid planner unique name.');
}

function validateGroup(entries, kind) {
  if (entries === undefined) return;
  check(
    Array.isArray(entries) && entries.length <= (kind === 'passive' ? 6000 : 500),
    'Invalid planner ' + kind + ' list.'
  );
  for (const entry of entries) {
    const shorthand = typeof entry === 'string';
    check(record(entry) || shorthand, 'Invalid planner ' + kind + '.');
    if (kind === 'slot') {
      validateSlot(entry);
    } else {
      const id = entryId(entry);
      const pattern = kind === 'passive' ? passiveId : gemId;
      check(validString(id, 260) && pattern.test(id), 'Invalid planner ' + kind + ' ID.');
    }
    if (shorthand) continue;
    validateInterval(entry.level_interval);
    check(
      entry.additional_text === undefined || validString(entry.additional_text, 65536),
      'Invalid planner hint.'
    );
    if (kind === 'skill') validateGroup(entry.support_skills, 'support');
    else check(entry.support_skills === undefined, 'Unexpected nested support skills.');
    if (kind === 'passive') {
      check(
        entry.weapon_set === undefined || [0, 1, 2].includes(entry.weapon_set),
        'Planner weapon sets must be 0, 1 or 2.'
      );
    }
  }
}

/**
 * Validate native JSON before comparison or download. Embedded links stay inert.
 * @param {string} text Contents of a local .build file.
 * @returns {object} Validated plan, with shorthand and level intervals preserved.
 */
export function parsePlanner(text) {
  check(
    typeof text === 'string' && Buffer.byteLength(text) <= maxBytes,
    'Choose a .build JSON file up to 2 MiB.'
  );
  let plan;
  try {
    plan = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Invalid .build JSON. Choose a native PoE2 plan.');
  }
  check(record(plan) && validString(plan.name, 512) && plan.name.trim(), 'A .build file needs a build name.');
  for (const key of ['author', 'description', 'link']) {
    check(plan[key] === undefined || validString(plan[key], 65536), 'Invalid planner ' + key + '.');
  }
  check(
    plan.ascendancy === undefined || (validString(plan.ascendancy, 80) && ascendancyId.test(plan.ascendancy)),
    'Invalid planner ascendancy.'
  );
  validateGroup(plan.passives, 'passive');
  validateGroup(plan.skills, 'skill');
  validateGroup(plan.inventory_slots, 'slot');
  return plan;
}
