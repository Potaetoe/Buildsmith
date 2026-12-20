// Local commands create proposals only. Text inside a reference is always data.
const labels = {
  className: 'Class',
  level: 'Level',
  skills: 'Skills',
  gear: 'Gear',
  passives: 'Passives',
  rotation: 'Rotation',
  goal: 'Goal',
  notes: 'Notes'
};
const maxLength = 12000;
const reply = (answer, changes = {}, checks = []) => ({ answer, changes, checks });
const clean = value => (typeof value === 'string' ? value.trim() : '');
const brief = (value, length = 130) => {
  const text = clean(value).replace(/\s+/g, ' ');
  return text.length > length ? text.slice(0, length - 1) + '…' : text;
};
const showFields = keys => keys.map(key => labels[key]).join(', ');
const sourceName = source => brief(source.title, 90) || 'Selected source';

function invalid(key, value) {
  if (key === 'level' && value && !/^[1-9]\d{0,3}$/.test(value))
    return 'Enter a positive level with one to four digits.';
  if (value.length > maxLength)
    return labels[key] + ' would exceed 12,000 characters. Shorten the text and try again.';
  return '';
}

function opaqueText(text) {
  // A code in an unsupported game, or nested inside a template, can look like prose.
  return (
    /<\?xml|<PathOfBuilding|^<\w+[^>]*>|^https?:\/\/\S+$/i.test(text) ||
    /(?:^|\s)[A-Za-z0-9_+/=-]{48,}/.test(text) ||
    /^[A-Za-z0-9_+/=-]{32,}$/.test(text)
  );
}

function saveTrick(build, source) {
  const text = ['note', 'text', undefined].includes(source.kind)
    ? clean(source.text)
    : source.kind === 'template'
      ? clean(source.fields?.notes)
      : '';
  if (!text || opaqueText(text)) {
    return reply('Select a plain-text tip or a template with Notes. Keep links and export codes in Sources.');
  }
  const link = clean(source.link);
  const credit = sourceName(source) + (/^https?:\/\/\S+$/i.test(link) ? ' (' + link + ')' : '');
  const entry = text + '\n— ' + credit;
  const previous = clean(build.notes);
  if (previous.endsWith(entry)) return reply('This tip is already in your notes.');
  const notes = [previous, entry].filter(Boolean).join('\n');
  const error = invalid('notes', notes);
  return error ? reply(error) : reply('Review the addition to your notes.', { notes });
}

function compareOrCopy(build, source, compare) {
  const changes = {};
  const matching = [],
    differences = [];
  const checks = Array.isArray(source.warnings)
    ? source.warnings
        .slice(0, 4)
        .map(w => brief(w, 240))
        .filter(Boolean)
    : [];
  for (const key of Object.keys(labels)) {
    const value = clean(source.fields?.[key]);
    if (!value) continue;
    if (key === 'notes' && opaqueText(value)) {
      checks.push('Kept the raw export or link in Sources.');
      continue;
    }
    if (!compare && key === 'passives' && source.kind === 'pob' && clean(build.passives)) {
      checks.push(
        'Your passives stay intact. The export preview contains a count, so check the allocation in Path of Building.'
      );
      continue;
    }
    const error = invalid(key, value);
    if (error) {
      checks.push(error);
      continue;
    }
    const previous = clean(build[key]);
    if (previous === value) matching.push(key);
    else {
      changes[key] = value;
      differences.push(labels[key] + ' — ' + (brief(previous) || '(empty)') + ' → ' + brief(value));
    }
  }
  const keys = Object.keys(changes);
  const lines = [sourceName(source)];
  if (keys.length) {
    if (compare) lines.push(...differences);
    else
      lines.push(
        'Review the proposed replacement of ' + showFields(keys) + '. All other fields stay as they are.'
      );
  }
  if (matching.length) lines.push('Already matching — ' + showFields(matching));
  if (!keys.length && !matching.length && !Object.keys(source.fields || {}).length) {
    lines.push(
      'No comparable fields were found. Try a labeled line like “Skills: Cleave”, or select a plain-text tip and use the tip button.'
    );
  } else if (lines.length === 1) lines.push('No fields are available to copy. See the checks below.');
  return reply(lines.join('\n'), compare ? {} : changes, checks);
}

/** Build a local proposal from source data. Applying it requires a separate command. */
export function sourceAction(kind, build, source) {
  switch (kind) {
    case 'tip':
      return saveTrick(build, source);
    case 'compare':
      return compareOrCopy(build, source, true);
    case 'copy':
      return compareOrCopy(build, source, false);
    default:
      throw new Error('Choose a supported source action.');
  }
}
