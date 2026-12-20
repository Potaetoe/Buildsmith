import { check } from './build-profile.mjs';
import { planData, validatedPlan } from './upgrades.mjs';

const slots = /^(?:Weapon [12]|Helmet|Body Armour|Gloves|Boots|Amulet|Ring [123]|Belt)$/;

/** List editable skill groups and equipped slots, preferring the first skill in the saved rotation. */
export function choices(meta, build, source) {
  check(
    Array.isArray(meta?.skills) && Array.isArray(meta.slots),
    'PoB2 could not read the saved skills and slots.'
  );
  const skills = meta.skills.filter(skill => skill.name && skill.gems?.length);
  const enabled = skills.filter(skill => skill.enabled);
  check(enabled.length, 'Enable a skill in a saved PoB2 skill group first.');
  const rotation = (build.rotation || '').toLowerCase();
  const position = skill => rotation.indexOf(skill.name.toLowerCase());
  const first = enabled.filter(skill => position(skill) >= 0).sort((a, b) => position(a) - position(b))[0];
  const main = first ?? enabled.find(skill => skill.id === meta.main) ?? enabled[0];
  return {
    main: main.id,
    skills,
    slots: meta.slots.filter(slot => slots.test(slot)),
    plan: !!build.treePlan,
    source
  };
}

/** Rebuild a manual comparison from the allowed controls. Internal trials have a separate entry point. */
export function validateChanges(input, menu) {
  const main = menu.skills.find(skill => skill.id === input?.main && skill.enabled);
  check(main, 'Choose a saved skill to measure.');
  const result = { main: main.id };
  const { gear, skill, plan } = input;
  if (gear) {
    const valid =
      menu.slots.includes(gear.slot) &&
      typeof gear.text === 'string' &&
      gear.text.length <= 16384 &&
      !gear.text.includes('\0') &&
      /^Rarity: /im.test(gear.text);
    check(valid, 'Choose an equipped slot and paste the full English item text.');
    result.gear = { slot: gear.slot, text: gear.text.replaceAll('\r', '') };
  }
  if (skill) {
    const { group, gem, enabled, level } = skill;
    const target = menu.skills
      .find(item => item.id === group && item.enabled)
      ?.gems.find(item => item.id === gem);
    const valid =
      target && typeof enabled === 'boolean' && Number.isInteger(level) && level > 0 && level <= 40;
    check(valid, 'Choose a saved gem and a valid level.');
    check(
      group !== main.id || gem !== 1 || enabled,
      'Choose a different skill to measure before turning this one off.'
    );
    result.skill = { group, gem, enabled, level };
  }
  if (plan === true) result.plan = true;
  check(result.plan || result.gear || result.skill, 'Pick a change to compare.');
  return result;
}

/** Derive exact additions and refunds from the selected plan without editing the source or trial. */
export function planChanges(changes, build, graph) {
  const view = planData(build, graph);
  check(!view.warning, view.warning);
  const { ids } = validatedPlan(build, graph, changes.target ?? view.plannedIds);
  const selected = new Set(ids);
  const allocated = new Set(graph.allocated);
  const add = ids.filter(id => !allocated.has(id));
  const removed = graph.allocated.filter(id => !selected.has(id));
  const needsChoice = graph.nodes.some(
    node => (node.variant || node.attribute) && selected.has(node.id) && !allocated.has(node.id)
  );
  check(!needsChoice, 'Choose new attributes or variants in PoB2 first, then save and refresh.');
  return { ...changes, add, remove: Object.fromEntries(removed.map(id => [id, true])) };
}
