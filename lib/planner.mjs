import { createHash } from 'node:crypto';
import { plannerCatalogs } from './planner-data.mjs';
import { parsePlanner, plannerCounts, plannerText } from './planner-format.mjs';
import { plannerGear } from './planner-gear.mjs';
import { plannerContext, plannerPassives } from './planner-passives.mjs';
import { plannerSkills } from './planner-skills.mjs';

export { parsePlanner };
export { readPlannerIds } from './planner-passives.mjs';

function describe(counts) {
  const quantity = (value, label) => value + ' ' + label + (value === 1 ? '' : 's');
  return (
    [
      quantity(counts.passives, 'passive'),
      quantity(counts.skills, 'active gem'),
      quantity(counts.supports, 'support'),
      quantity(counts.slots, 'gear hint')
    ].join(', ') + '.'
  );
}

/**
 * Generate a validated PoE2 V1 planner in memory. This never writes a game file.
 * @param {object} build Selected PoE2 build, with the original character snapshot.
 * @param {object} [options] Selected IDs, hints, optional milestone and trusted local PoB2 data.
 * @returns {Promise<object>} File contents, counts and any unsupported mappings for preview.
 */
export async function makePlanner(build, options = {}) {
  const context = await plannerContext(build, options);
  const { install, asc } = context;
  const { gems, slots } = await plannerCatalogs(install);
  const warnings = [];
  const goal = options.goal === true && /\bEviscerate\b/i.test(build.goal || '');
  const level = /^(?:100|[1-9]\d?)$/.test(build.level) ? ' L' + build.level : '';
  const title = plannerText(asc?.name, 60) || 'PoE2';
  const name = plannerText(options.name, 100);
  const plan = {
    name: name || 'Buildsmith ' + title + level + (goal ? ' • Eviscerate' : ''),
    author: 'Buildsmith',
    description: goal
      ? 'Keep your campaign setup until Eviscerate is available and Frenzy charges are reliable. Check both sword requirements in PoB2.'
      : 'Planned passives, gem links and gear priorities. Check requirements before changing your setup.',
    ...(asc?.internalId ? { ascendancy: asc.internalId } : {}),
    passives: plannerPassives(context, options, warnings),
    skills: plannerSkills(build, gems, goal, warnings),
    inventory_slots: plannerGear(build, slots, goal, warnings)
  };
  if (!asc) warnings.push('No matching ascendancy was found. The plan has no ascendancy field.');
  if (!plan.passives.length)
    warnings.push('No passive nodes selected. Only available gem and gear hints are included.');
  if (!plan.passives.length && !plan.skills.length && !plan.inventory_slots.length) {
    throw new Error(
      'No exportable material found. Select a PoB2 character with a matching tree or recognized gems.'
    );
  }

  // Identify distinct versions in the game picker as well as on disk.
  const digest = createHash('sha256').update(JSON.stringify(plan)).digest('hex').slice(0, 8);
  if (!name) plan.name += ' · ' + digest;
  const content = JSON.stringify(plan, null, 2) + '\n';
  parsePlanner(content);
  const counts = plannerCounts(plan);
  const prefix = 'Buildsmith-PoE2-' + (goal ? 'Eviscerate-' : '') + (level ? level.trim() + '-' : '');
  return { filename: prefix + digest + '.build', content, summary: describe(counts), counts, warnings, plan };
}
