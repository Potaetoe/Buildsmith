import { ascendancyLimitMessage, ascendancySpent, isAscendancy } from '../public/passive-rules.js';

// Validate explicit choices against the local PoB2 graph. No paths are filled in.
const requireThat = (ok, message) => {
  if (!ok) throw new Error(message);
};
const distinct = ids => [...new Set(ids)];
export function graphIndex(graph) {
  const nodes = new Map(graph.nodes.map(n => [n.id, n])),
    adj = new Map();
  for (const [a, b] of graph.edges) {
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push(b);
    adj.get(b).push(a);
  }
  return { nodes, adj };
}
function detached(ids, starts, adj) {
  const pending = new Set(ids),
    stack = [...starts];
  while (stack.length) {
    const id = stack.pop();
    for (const n of adj.get(id) || []) if (pending.delete(n)) stack.push(n);
  }
  return pending;
}
export function validateIds(graph, input) {
  requireThat(
    Array.isArray(input) && input.length <= 1200 && input.every(Number.isSafeInteger),
    'Select numeric passive nodes in the current tree.'
  );
  const ids = distinct(input),
    { nodes, adj } = graphIndex(graph);
  requireThat(ids.length === input.length, 'Each node can only be selected once.');
  const current = new Set(graph.allocated);
  for (const id of ids)
    requireThat(
      nodes.has(id) && !graph.start.includes(id) && (current.has(id) || nodes.get(id).eligible === true),
      'Choose nodes available to this character. Check class, ascendancy and patch.'
    );
  const budget = ascendancySpent(current, nodes);
  if (ascendancySpent(ids, nodes) > budget) {
    throw Object.assign(new Error(ascendancyLimitMessage(budget)), { code: 'ASCENDANCY_BUDGET' });
  }
  const groups = new Set();
  for (const id of ids) {
    const group = nodes.get(id)?.choiceGroup;
    if (group != null) {
      requireThat(!groups.has(group), 'Only one option is available per choice group.');
      groups.add(group);
    }
  }
  const oldGaps = detached(graph.allocated, graph.start, adj);
  const gaps = detached(ids, graph.start, adj);
  requireThat(
    [...gaps].every(id => oldGaps.has(id)),
    'This would disconnect a passive. Connect additions to your tree and refund outer nodes first.'
  );
  return ids;
}
/** Offer ordinary passives beside the connected plan, keeping the player's refunds intact. */
export function candidateNodes(graph, plannedIds = graph.allocated) {
  const { nodes, adj } = graphIndex(graph);
  const existing = new Set([...graph.start, ...graph.allocated]);
  const gaps = detached(plannedIds, graph.start, adj);
  const anchors = [...graph.start, ...plannedIds].filter(id => !gaps.has(id) && !isAscendancy(nodes.get(id)));
  const occupied = new Map();
  for (const id of plannedIds) {
    const group = nodes.get(id)?.choiceGroup;
    if (group != null) occupied.set(group, id);
  }
  const possible = distinct(anchors.flatMap(id => adj.get(id) || [])).filter(id => {
    const node = nodes.get(id);
    if (existing.has(id) || !node?.eligible || isAscendancy(node) || node.free) return false;
    const choice = occupied.get(node.choiceGroup);
    return choice === undefined || choice === id;
  });
  return possible.slice(0, 90).map(id => {
    const node = nodes.get(id);
    return {
      id,
      name: node.name,
      stats: node.stats.slice(0, 3),
      ...(node.attribute ? { choices: ['Strength', 'Dexterity', 'Intelligence'] } : {}),
      ...(node.choiceGroup != null ? { choiceGroup: node.choiceGroup } : {})
    };
  });
}
// Rebase first. A review must preserve manual additions and refunds and
// must never silently replace an incompatible target with the import.
function savedTarget(build, graph) {
  const prior = build.treePlan;
  const plannedIds = graph.allocated;
  if (!prior) return { plannedIds };
  if (prior.version?.replace('_', '.') !== graph.version.replace('_', '.'))
    return { plannedIds, warning: 'A saved plan for a different tree version was left untouched.' };
  try {
    const previous = new Set(prior.base),
      goal = new Set(prior.ids);
    const rebased = distinct([
      ...plannedIds.filter(id => !previous.has(id) || goal.has(id)),
      ...prior.ids.filter(id => !previous.has(id))
    ]);
    return { plannedIds: validateIds(graph, rebased) };
  } catch (error) {
    if (error.code === 'ASCENDANCY_BUDGET') {
      return {
        plannedIds,
        warning:
          'Saved plan exceeds the Ascendancy points in your import. Review the imported tree and save a replacement or undo the earlier change.'
      };
    }
    return {
      plannedIds,
      warning:
        'Your saved plan conflicts with the new allocation. Compare against History before saving a replacement.'
    };
  }
}
// Planned passives are context for the next review, never evidence of current stats.
export function reviewCandidates(build, graph) {
  const { plannedIds, warning } = savedTarget(build, graph);
  if (warning) return [];
  const planned = new Set(plannedIds);
  return candidateNodes(graph, plannedIds).map(node =>
    planned.has(node.id) ? { ...node, planned: true } : node
  );
}
export function planReview(build) {
  return build.research?.snapshot ? build.research : build.lastPlanReview;
}
function matchesReview(build) {
  const r = planReview(build);
  return (
    r?.origin === 'live' &&
    r.snapshot &&
    r.snapshot === build.character?.date &&
    (!r.profile || r.profile.goal === build.goal)
  );
}
export function mergeTreePicks(build, graph) {
  const report = planReview(build);
  const added = [],
    skipped = [];
  const blocked = message => ({ message, status: 'blocked', added, skipped, canUndo: false });
  if (!matchesReview(build))
    return blocked('This review belongs to an earlier import or goal. Review the current character first.');
  if (!graph) return blocked('Plan unchanged. The matching PoB2 tree is unavailable.');
  const { plannedIds, warning } = savedTarget(build, graph);
  if (warning) return blocked(warning);
  const available = new Set(candidateNodes(graph, plannedIds).map(n => n.id));
  const ids = [...plannedIds],
    notes = { ...build.treePlan?.notes };
  const picks = Array.isArray(report.treePicks) ? report.treePicks.slice(0, 3) : [];
  for (const pick of picks) {
    const id = pick?.id;
    if (!Number.isSafeInteger(id) || ids.includes(id)) continue;
    if (!available.has(id) || typeof pick.reason !== 'string' || !pick.reason.trim()) {
      skipped.push(id);
      continue;
    }
    // Validate each addition in priority order. A conflicting choice cannot
    // invalidate a good one or displace a saved node.
    try {
      validateIds(graph, [...ids, id]);
    } catch {
      skipped.push(id);
      continue;
    }
    ids.push(id);
    added.push(id);
    notes[id] = pick.reason.trim().slice(0, 220);
  }
  const omitted = skipped.length + (report.invalidPicks || 0);
  const conflicts = omitted
    ? ' Skipped ' + omitted + ' incompatible ' + (omitted === 1 ? 'choice.' : 'choices.')
    : '';
  if (!added.length) {
    const present = picks.some(p => available.has(p?.id) && plannedIds.includes(p.id));
    if (!present && omitted) return blocked('Plan unchanged.' + conflicts);
    const message = present
      ? 'The compatible suggestions are already in your plan.' + conflicts
      : 'Codex suggested no new passive nodes. Your plan is unchanged.';
    return { status: 'unchanged', message, added, skipped, canUndo: false };
  }
  const plan = {
    ids,
    base: graph.allocated,
    version: graph.version,
    notes: Object.fromEntries(Object.entries(notes).filter(([id]) => ids.includes(+id)))
  };
  const message =
    'Codex added ' +
    added.length +
    (added.length === 1 ? ' passive' : ' passives') +
    ' to your plan.' +
    conflicts +
    ' Your imported character is unchanged.';
  return { status: 'applied', message, added, skipped, canUndo: true, plan };
}
export function recommendation(build, graph) {
  const now = new Set(graph.allocated),
    skills = build.character?.fields?.skills || '',
    level = Number(build.character?.fields?.level);
  const review = planReview(build);
  if (review?.planUpdate) return null;
  if (matchesReview(build) && review.treePicks?.length) {
    const { plan, added } = mergeTreePicks(build, graph);
    if (!plan) return null;
    return {
      fromReview: true,
      ids: plan.ids,
      notes: plan.notes,
      label: 'Codex review · ' + added.map(id => plan.notes[id]).join(' ')
    };
  }
  const { plannedIds, warning } = savedTarget(build, graph);
  if (warning) return null;
  const available = new Set(candidateNodes(graph, plannedIds).map(n => n.id));
  for (const id of plannedIds) available.delete(id);
  const notes = {},
    chosen = [];
  let label = '';
  if (
    /^1[._]0$/.test(graph.version) &&
    /Master at Arms|Duelist1/i.test(build.character?.fields?.className || '') &&
    /Perforate/i.test(skills) &&
    /Eviscerate/i.test(build.goal) &&
    level >= 30 &&
    level <= 40
  ) {
    const details = build.character.pobTotals || build.character.fields.gear || '';
    const dex = Number(details.match(/\bDex (\d+)\b/)?.[1]);
    if (now.has(49657) && available.has(58109) && (!dex || dex < 41)) {
      chosen.push(58109);
      notes[58109] = 'Choose Dexterity (+5). Check the 41 Dexterity requirement for Eviscerate.';
    }
    if ((now.has(42981) || now.has(14091)) && available.has(23993)) {
      chosen.push(23993);
      notes[23993] = '12% increased Physical Damage. Compare your bleed and hit damage in PoB2.';
    }
    if (chosen.length) label = 'Campaign suggestion · ' + chosen.map(id => notes[id]).join(' ');
  }
  if (!chosen.length) return null;
  return { ids: validateIds(graph, [...plannedIds, ...chosen]), notes, label };
}
export function planData(build, graph) {
  const present = new Set(graph.nodes.map(n => n.id));
  const clean = ids => ids.filter(id => present.has(id) && !graph.start.includes(id));
  const currentIds = graph.allocated;
  const sameVersion = v => v?.replace('_', '.') === graph.version.replace('_', '.');
  const history = (build.treeHistory || [])
    .filter(h => sameVersion(h.version))
    .map(h => ({
      label: h.label + ' · ' + h.date.slice(0, 16).replace('T', ' ') + ' UTC',
      ids: clean(h.ids)
    }));
  const { plannedIds, warning = '' } = savedTarget(build, graph);
  return { currentIds, plannedIds, history, proposal: recommendation(build, graph), warning };
}
/** Check allocation rules and return a target suitable for both plan saves and planner export. */
export function validatedPlan(build, graph, ids) {
  const selected = validateIds(graph, ids);
  const proposal = recommendation(build, graph);
  const notes = { ...proposal?.notes, ...build.treePlan?.notes };
  return {
    ids: selected,
    base: graph.allocated,
    version: graph.version,
    notes: Object.fromEntries(Object.entries(notes).filter(([id]) => selected.includes(+id)))
  };
}
