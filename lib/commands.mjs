// Local commands create proposals only. Text inside a reference is always data.
const labels = {
  className: 'Class', level: 'Level', skills: 'Skills', gear: 'Gear',
  passives: 'Passives', rotation: 'Rotation', goal: 'Goal', notes: 'Notes'
};
const aliases = new Map(Object.entries({
  class: 'className', classname: 'className', 'class name': 'className', spec: 'className',
  level: 'level', lvl: 'level', skill: 'skills', skills: 'skills', abilities: 'skills',
  gear: 'gear', equipment: 'gear', items: 'gear', passives: 'passives', passive: 'passives',
  'passive tree': 'passives', talents: 'passives', rotation: 'rotation', combo: 'rotation',
  goal: 'goal', goals: 'goal', note: 'notes', notes: 'notes'
}));
const maxLength = 12000;
const field = name => aliases.get(name.trim().toLowerCase().replace(/^(?:my|the)\s+/, ''));
const reply = (answer, changes = {}, checks = []) => ({answer, changes, checks});
const clean = value => typeof value === 'string' ? value.trim() : '';
const brief = (value, length = 130) => {
  const text = clean(value).replace(/\s+/g, ' ');
  return text.length > length ? text.slice(0, length - 1) + '…' : text;
};
const showFields = keys => keys.map(key => labels[key]).join(', ');
const sourceName = source => brief(source.title, 90) || 'Selected source';
const help = 'Offline commands can edit or compare saved facts. Try “Set level to 25”, “Add a boss test to notes”, “Compare” or “What should I check next?” For open-ended build advice, choose a connected model.';

function invalid(key, value) {
  if (key === 'level' && value && !/^[1-9]\d{0,3}$/.test(value)) return 'Enter a positive level with one to four digits.';
  if (value.length > maxLength) return labels[key] + ' would exceed 12,000 characters. Shorten the text and try again.';
  return '';
}

function edit(build, key, value, append = false) {
  if (!key) return reply(help);
  if (append && ['level', 'className'].includes(key)) return reply('Use “Set ' + labels[key].toLowerCase() + ' to …” to replace that value.');
  const before = clean(build[key]);
  if (append && before) {
    if (before === value || before.endsWith('\n' + value)) return reply('That entry is already in ' + labels[key] + '.');
    value = before + '\n' + value;
  }
  const error = invalid(key, value);
  if (error) return reply(error);
  if (value === before) return reply(labels[key] + ' is already up to date.');
  const action = value ? 'Review the proposed change to ' : 'Review the request to clear ';
  return reply(action + labels[key] + '.', {[key]: value});
}

function summary(build) {
  const header = [build.name, build.game, build.patch, build.className, build.level && 'Level ' + build.level]
    .map(x => brief(x)).filter(Boolean).join(' · ');
  const rows = ['goal', 'skills', 'rotation', 'gear', 'passives', 'notes']
    .filter(key => clean(build[key])).map(key => labels[key] + ' — ' + brief(build[key], 220));
  return reply([header, ...rows].filter(Boolean).join('\n') || 'Add a class, skills or target to start a build summary.');
}

function checklist(build, sources) {
  const game = brief(build.game, 70);
  const character = [build.className, build.level && 'level ' + build.level].map(x => brief(x, 60)).filter(Boolean).join(' · ');
  const checks = [];
  if (!clean(build.goal)) checks.push('Choose a goal you can test, such as a faster boss kill or fewer deaths in the same encounter.');
  if (!clean(build.className) || !clean(build.level)) checks.push('Record your current class and level before comparing with another character.');
  if (!clean(build.patch)) checks.push('Record the game version or league before using another player’s advice.');
  if (!clean(build.skills) || !clean(build.rotation)) checks.push('List the skills you actually use, then write down one full sequence against a single target.');
  else checks.push('Run “' + brief(build.rotation) + '” against the same target twice. Note where it stalls and record your time or deaths.');
  if (!clean(build.gear)) checks.push('Record your equipped weapons and any items you have to keep.');
  else checks.push('Keep “' + brief(build.gear) + '” as your baseline. Test one change at a time before replacing any gear.');
  const allocation = /world of warcraft|\bwow\b/i.test(game) ? 'talents' : /path of exile|\bpoe[12]?\b/i.test(game) ? 'passive allocations' : 'character upgrades';
  if (!clean(build.passives)) checks.push('Save your current ' + allocation + ' so you can restore them after a test.');
  if (sources.length) checks.push('Check that “' + sourceName(sources[0]) + '” matches your game version and level before copying its choices.');
  else checks.push('Attach a player build or tip for the same game version, then run “Compare” to review its differences.');
  const identity = [game, brief(build.patch, 50), character].filter(Boolean).join(' · ');
  const goal = clean(build.goal) ? 'Test your progress toward “' + brief(build.goal, 190) + '”.' : 'Establish a baseline for your next test.';
  return reply([identity, goal].filter(Boolean).join('\n'), {}, checks);
}

function opaqueText(text) {
  // A code in an unsupported game, or nested inside a template, can look like prose.
  return /<\?xml|<PathOfBuilding|^<\w+[^>]*>|^https?:\/\/\S+$/i.test(text) ||
    /(?:^|\s)[A-Za-z0-9_+/=-]{48,}/.test(text) || /^[A-Za-z0-9_+/=-]{32,}$/.test(text);
}

function saveTrick(build, source) {
  const text = ['note', 'text', undefined].includes(source.kind) ? clean(source.text) : source.kind === 'template' ? clean(source.fields?.notes) : '';
  if (!text || opaqueText(text)) {
    return reply('Select a plain-text tip or a template with Notes. Keep links and export codes in Sources.');
  }
  const link = clean(source.link);
  const credit = sourceName(source) + (/^https?:\/\/\S+$/i.test(link) ? ' (' + link + ')' : '');
  return edit(build, 'notes', text + '\n— ' + credit, true);
}

function compareOrCopy(build, source, requested, compare) {
  const changes = {};
  const matching = [], missing = [], differences = [];
  const checks = Array.isArray(source.warnings) ? source.warnings.slice(0, 4).map(w => brief(w, 240)).filter(Boolean) : [];
  for (const key of requested || Object.keys(labels)) {
    const value = clean(source.fields?.[key]);
    if (!value) {
      if (requested) missing.push(key);
      continue;
    }
    if (key === 'notes' && opaqueText(value)) {
      checks.push('Kept the raw export or link in Sources.');
      continue;
    }
    if (!compare && key === 'passives' && source.kind === 'pob' && clean(build.passives)) {
      checks.push('Your passives stay intact. The export preview contains a count, so check the allocation in Path of Building.');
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
    else lines.push('Review the proposed replacement of ' + showFields(keys) + '. All other fields stay as they are.');
  }
  if (matching.length) lines.push('Already matching — ' + showFields(matching));
  if (missing.length) lines.push('Missing from this source — ' + showFields(missing));
  if (!keys.length && !matching.length && !missing.length && !Object.keys(source.fields || {}).length) {
    lines.push('No comparable fields were found. Try a labeled line like “Skills: Cleave”, or select a plain-text tip and use “Save this trick”.');
  } else if (lines.length === 1) lines.push('No fields are available to copy. See the checks below.');
  return reply(lines.join('\n'), compare ? {} : changes, checks);
}

function selectFields(argument) {
  const words = argument.toLowerCase()
    .replace(/\s+from\s+(?:(?:the|this|my|selected)\s+)*(?:source|reference|build|import)$/, '')
    .replace(/^(?:only|just)\s+/, '').replace(/\s+only$/, '').trim();
  if (!words || /^(?:all|everything|all fields|all recognized fields|(?:the |this |my |selected |the selected )?(?:source|reference|build|import))$/.test(words)) return null;
  return [...new Set(words.split(/\s*(?:,\s*(?:and\s+)?|\band\b|&|\+)\s*/).map(field))];
}

/** Synchronous offline command interpreter. Does not mutate build or sources. */
export function runCommand({request, build = {}, sources = []}) {
  const input = clean(request).replace(/^(?:please\s+|(?:can|could|would) you\s+)(?:please\s+)?/i, '').trim();
  const command = input.replace(/[?!.]+$/, '').trim();
  if (/^(?:summari[sz]e(?: (?:my |this |the )?build)?|summary|show my build)$/i.test(command)) return summary(build);
  if (/^(?:what (?:should|can|do) I (?:check|test|do|try) next|what(?:'s| is) next|next(?: steps?)?|checklist|check (?:my )?build)$/i.test(command)) return checklist(build, sources);

  let match = input.match(/^(?:set|change|update|replace)\s+(.{1,32}?)(?:\s+(?:to|with)\s+|\s*[:=]\s*)([\s\S]+)$/i);
  if (match && clean(match[2])) {
    const key = field(match[1]);
    const value = key === 'level' ? clean(match[2]).replace(/\.$/, '') : clean(match[2]);
    return edit(build, key, value);
  }
  match = command.match(/^clear\s+(.+)$/i);
  if (match) return edit(build, field(match[1]), '');
  match = input.match(/^(?:add|append)\s+([\s\S]+)\s+to\s+(.{1,32}?)\.?$/i);
  if (match && clean(match[1])) return edit(build, field(match[2]), clean(match[1]), true);

  const save = /^save (?:this |the |selected )?(?:trick|tip)(?: to (?:my )?notes)?$/i.test(command);
  match = command.match(/^(compare|copy|use|import)(?:\s+(.+))?$/i);
  if (!match && !save) return reply(help);
  const compare = match && match[1].toLowerCase() === 'compare';
  const requested = save ? null : selectFields((match[2] || '').replace(/^(?:my build )?(?:with|to|against) /i, ''));
  if (requested?.includes(undefined)) return reply(help);
  if (!sources.length) return reply('Select a source first, then run that command again.');
  if (sources.length !== 1 && !compare) return reply('Select just one source so the proposed changes have a clear origin.');
  if (save) return saveTrick(build, sources[0]);
  if (!compare) return compareOrCopy(build, sources[0], requested, false);
  const results = sources.map(source => compareOrCopy(build, source, requested, true));
  return reply(results.map(r => r.answer).join('\n\n'), {}, [...new Set(results.flatMap(r => r.checks))]);
}
