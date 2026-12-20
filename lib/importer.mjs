import { checkLength, importText } from './import-limits.mjs';
import { pobReference } from './pob-build.mjs';

export { parseSavedCharacter } from './pob-build.mjs';

const labels = new Map(
  Object.entries({
    class: 'className',
    classname: 'className',
    level: 'level',
    skills: 'skills',
    gems: 'skills',
    gear: 'gear',
    equipment: 'gear',
    talents: 'passives',
    passives: 'passives',
    rotation: 'rotation',
    goal: 'goal',
    notes: 'notes'
  })
);

function parse(text, game) {
  if (/^https?:\/\/\S+$/i.test(text)) {
    let url;
    try {
      url = new URL(text);
    } catch {
      throw new Error('Check the source URL.');
    }
    return {
      kind: 'link',
      fields: {},
      summary: 'Link to ' + url.hostname,
      warnings: ['The page has not been read. Paste a build export or an excerpt to extract details.']
    };
  }
  const preview = pobReference(game, text);
  if (preview) return preview;
  const wow = /^(?:world\s*of\s*warcraft|wow)\b/i.test(game);
  if (wow && /^(?:talents?\s*:\s*)?[A-Za-z0-9+/]{32,}={0,2}$/i.test(text)) {
    return {
      kind: 'wow',
      fields: {},
      summary: 'Possible World of Warcraft talent code',
      warnings: [
        'The code is saved as a reference. Verify the talents in the correct game version before use.'
      ]
    };
  }
  if (/^[A-Za-z0-9_+/-]{100,}={0,2}$/.test(text)) {
    throw new Error('Unrecognized build code. Check the game and paste the full export.');
  }
  const fields = {},
    warnings = [];
  for (const line of text.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon < 1) continue;
    const key = labels.get(line.slice(0, colon).trim().toLowerCase());
    const value = line.slice(colon + 1).trim();
    if (!key || !value) continue;
    if (key === 'level' && !/^[1-9]\d{0,3}$/.test(value)) {
      warnings.push('Skipped an invalid level.');
      continue;
    }
    if (wow && key === 'passives' && /^[A-Za-z0-9+/]{32,}={0,2}$/.test(value)) {
      warnings.push('Talent codes stay in the source. Verify the talents in the game.');
      continue;
    }
    fields[key] = fields[key] && !['className', 'level'].includes(key) ? fields[key] + '\n' + value : value;
    checkLength(key, fields[key].length);
  }
  const keys = Object.keys(fields);
  return keys.length
    ? {
        kind: 'template',
        fields,
        warnings,
        summary: 'Recognized ' + keys.map(k => (k === 'className' ? 'class' : k)).join(', ')
      }
    : {
        kind: 'note',
        fields,
        warnings,
        summary: text.slice(0, 160).trim().replace(/\s+/g, ' ') + (text.length > 160 ? '…' : '')
      };
}

/** Preview trusted labels and supported exports locally. Linked pages are never fetched. */
export function parseReference({ game, text }) {
  const input = importText(text, 'Paste an export, a link or a community note.');
  const result = parse(input, String(game ?? '').trim());
  for (const [key, value] of Object.entries(result.fields)) checkLength(key, value.length);
  result.summary = result.summary.slice(0, 500);
  result.warnings = [...new Set(result.warnings.filter(Boolean))];
  return result;
}
