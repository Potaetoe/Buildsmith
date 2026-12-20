import { plannerText } from './planner-format.mjs';

function gemNames(line) {
  const group = line
    .replace(/^Main - /, '')
    .replace(/ \[(?:requires |off in weapon set ).*$/, '')
    .trim();
  return group
    .split(/\s+\+\s+/)
    .map(part => part.replace(/ \((?:level |quality |[0-9]+% quality|corrupted).*?\)$/i, '').trim());
}

function campaignHint(build, main) {
  if (!/^1\.0(?:\.|$)/.test(build.patch || '') || !(Number(build.level) >= 31 && Number(build.level) < 41)) {
    return;
  }
  if (/^Perforate$/i.test(main)) {
    return 'Aim for gem level 9 at 32 Strength and Dexterity. At character level 36, gem level 10 needs 37 of each.';
  }
  if (/^Engage$/i.test(main)) {
    return 'Hit a Parried target to gain a Frenzy charge. Test this on a boss before switching to Eviscerate.';
  }
}

function addMilestone(skills, gems, seen, warnings) {
  const target = gems.get('Eviscerate');
  if (!target || target.unavailable || target.support) {
    warnings.push('Eviscerate could not be resolved from the local PoB2 gem list.');
  } else if (!seen.has(target.id)) {
    skills.push({
      id: target.id,
      level_interval: [41, 100],
      additional_text:
        'Optional transition. Check both sword requirements and sustain Frenzy charges on bosses before switching.'
    });
  }
}

/** Resolve active gems and their linked supports, omitting ambiguous or unavailable IDs. */
export function plannerSkills(build, gems, goal, warnings) {
  if (!gems.size) {
    warnings.push('PoB2 gem data is unavailable. No gem IDs were guessed.');
    return [];
  }
  const skills = [];
  const seen = new Set();
  const skipped = new Set();
  const lines = build.skills ?? build.character?.fields?.skills ?? '';
  for (const line of lines.split('\n')) {
    const [main, ...supports] = gemNames(line);
    if (!main) continue;
    const active = gems.get(main);
    if (!active || active.unavailable || active.support || seen.has(active.id)) {
      skipped.add(main);
      continue;
    }
    seen.add(active.id);
    const entry = { id: active.id };
    const hint = goal && campaignHint(build, main);
    if (hint) entry.additional_text = hint;
    const links = new Set();
    for (const name of supports) {
      const gem = gems.get(name);
      if (!gem?.support || gem.unavailable || links.has(gem.id)) skipped.add(name);
      else links.add(gem.id);
    }
    if (links.size) entry.support_skills = [...links];
    skills.push(entry);
  }
  if (skipped.size) {
    const sample = [...skipped]
      .slice(0, 8)
      .map(name => plannerText(name, 45))
      .join(', ');
    warnings.push(
      'Omitted granted, ambiguous, unsupported or duplicate gems (' +
        sample +
        (skipped.size > 8 ? ', …' : '') +
        ').'
    );
  }
  if (/\[off in weapon set /.test(lines)) {
    warnings.push(
      'Check the active weapon sets in PoE2. Gem links do not include the saved weapon-set restrictions.'
    );
  }
  if (goal) addMilestone(skills, gems, seen, warnings);
  return skills;
}
