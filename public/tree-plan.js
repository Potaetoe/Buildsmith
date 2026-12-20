import { ascendancyLimitMessage, ascendancySpent, costsAscendancy } from './passive-rules.js';

// The draft lives in this window. Imported allocations and history stay read-only.
const drafts = new Map();
const setOf = ids => new Set(Array.from(ids ?? [], Number).filter(Number.isSafeInteger));
const sorted = ids => [...ids].sort((a, b) => a - b);
const same = (a, b) => a.size === b.size && [...a].every(id => b.has(id));
const minus = (a, b) => [...a].filter(id => !b.has(id));

export const hasTreeDraft = id => drafts.has(id);
export const isStart = node => node.type === 'start' || node.type === 'ascendancyStart';

function indexTree(graph) {
  const nodes = graph.nodes.filter(n => Number.isFinite(n.x) && Number.isFinite(n.y));
  const usable = nodes.filter(n => n.type !== 'mastery');
  const byId = new Map(usable.map(n => [n.id, n]));
  const starts = setOf(graph.start);
  const adjacency = new Map(usable.map(n => [n.id, []]));
  for (const [a, b] of graph.edges) {
    if (!byId.has(a) || !byId.has(b)) continue;
    adjacency.get(a).push(b);
    adjacency.get(b).push(a);
  }

  // Implicit starts and off-tree choices remain in the source snapshot.
  function selectable(ids) {
    return new Set([...setOf(ids)].filter(id => byId.has(id) && !isStart(byId.get(id))));
  }

  function reachable(ids) {
    const seen = new Set(starts);
    for (const here of seen) {
      for (const id of adjacency.get(here) ?? []) {
        if (ids.has(id) && !isStart(byId.get(id))) seen.add(id);
      }
    }
    return seen;
  }

  return { nodes, usable, byId, starts, adjacency, selectable, reachable };
}

/**
 * Manage the comparison for a single PoB2 import. Only explicit edits change the
 * draft. Call acceptSave after the host confirms the exact ordered allocation.
 */
export function createTreePlan(graph, options) {
  const { build, proposal, history = [] } = options;
  const index = indexTree(graph);
  const { byId, starts, adjacency, selectable, reachable } = index;
  const version = String(graph.version ?? '').replace('_', '.');
  const source = setOf(options.currentIds ?? graph.allocated);
  const current = selectable(source);
  const ascendancyLimit = ascendancySpent(graph.allocated, byId);
  const originalPaths = reachable(current);
  const snapshots = history
    .filter(h => Array.isArray(h.ids))
    .map(h => ({ label: h.label, ids: selectable(h.ids) }));
  const external = options.external === true && Array.isArray(proposal?.ids);
  const fromReview = !external && proposal?.fromReview === true;
  const suggestion = external || proposal?.ids?.length ? selectable(proposal.ids) : null;
  const proposed = Boolean(suggestion && (external || !same(suggestion, current)));
  const missing = new Set(graph.unknown ?? minus(source, byId));
  const notices = new Set(graph.warnings);
  // A failed rebase displays the import. Only an explicit save may replace the old plan.
  let conflict = options.warning || '';
  if (conflict) notices.add(conflict);
  if (missing.size && ![...notices].some(text => /unmapped/i.test(text))) {
    notices.add(
      'No tree position for #' + [...missing].join(', #') + '. These IDs stay in the source snapshot.'
    );
  }

  let saved = selectable(options.plannedIds ?? current);
  // Two imports can have identical node IDs and different class starts.
  const identity = () =>
    JSON.stringify([
      version,
      build.character?.date,
      graph.className,
      graph.ascendancy,
      sorted(starts),
      sorted(current),
      sorted(saved)
    ]);
  const cache = drafts.get(build.id);
  const recovered = cache?.signature === identity();
  if (cache && !recovered) {
    drafts.delete(build.id);
    notices.add('The import or saved plan changed. Check the current allocation before editing again.');
  }

  let ownDraft = recovered ? cache : undefined;
  let draft = new Set(ownDraft?.ids ?? saved);

  // A save can finish after the player has reopened the tree and edited again.
  function clearDraft() {
    if (ownDraft && drafts.get(build.id) === ownDraft) drafts.delete(build.id);
    ownDraft = undefined;
  }

  let mode = external || (!conflict && !recovered && proposed && same(saved, current)) ? 'proposal' : 'plan';
  let view = compare();

  function compare() {
    const prior = mode.startsWith('history-');
    const base = prior ? snapshots[Number(mode.slice(8))].ids : current;
    const target = prior ? current : mode === 'proposal' ? suggestion : draft;
    const dirty = !same(draft, saved);
    const pending = dirty && mode === 'proposal';
    const warnings = new Set(notices);
    if (pending) warnings.add('Save or discard your changes in My plan before accepting another allocation.');

    const unmapped =
      mode === 'proposal'
        ? proposal.ids.filter(id => !byId.has(Number(id)) && !graph.offTree?.includes(Number(id)))
        : [];
    if (unmapped.length)
      warnings.add('No position for #' + unmapped.join(', #') + '. Verify the plan version before editing.');

    const lost = minus(target, reachable(target));
    if (lost.length) warnings.add('Check the path to a start for #' + lost.join(', #') + '.');
    const nodes = [...target].map(id => byId.get(id));
    const groups = nodes.map(n => n.choiceGroup).filter(group => group != null);
    const multiple = groups.length !== new Set(groups).size;
    // Existing gaps are allowed, but a comparison must not introduce new gaps.
    const invalid =
      multiple ||
      lost.some(id => originalPaths.has(id) || !current.has(id)) ||
      nodes.some(n => !n.eligible && !current.has(n.id));
    if (multiple) warnings.add('Choose just one passive in each choice group.');
    if (invalid) warnings.add('Reconnect or remove unavailable nodes before saving.');
    if (nodes.some(n => n.attribute && !current.has(n.id))) {
      warnings.add('Verify each new attribute choice in the game planner.');
    }
    const ascendancyUsed = ascendancySpent(target, byId);
    const overspent = ascendancyUsed > ascendancyLimit;
    if (overspent) warnings.add(ascendancyLimitMessage(ascendancyLimit));
    const valid = !prior && !invalid && !unmapped.length && !overspent;
    return {
      mode,
      prior,
      base,
      target,
      dirty,
      pending,
      warnings,
      conflict,
      ascendancyUsed,
      unmapped,
      added: minus(target, base),
      removed: minus(base, target),
      canSave: valid && !pending && (Boolean(conflict) || !same(target, saved)),
      canExport: valid && target.size > 0
    };
  }

  const active = id => starts.has(id) || view.target.has(id);
  function status(id) {
    if (view.target.has(id)) return view.base.has(id) ? 'base' : 'added';
    return view.base.has(id) ? 'removed' : 'unallocated';
  }

  function unavailable(n) {
    if (!n || !byId.has(n.id) || isStart(n)) return 'Class and ascendancy starts stay fixed.';
    if (view.prior) return 'Choose My plan to edit. This comparison shows the previous import.';
    if (view.pending) return 'Save or discard your pending plan before editing this allocation.';
    if (view.unmapped.length) return 'Verify the missing passive IDs before editing this comparison.';
    const { target } = view;
    if (!target.has(n.id)) {
      if (!n.eligible) return 'This passive is unavailable for this class or needs a special choice in PoB2.';
      if (!adjacency.get(n.id).some(active))
        return 'Select an adjacent passive first. No path was allocated.';
      if (costsAscendancy(n) && view.ascendancyUsed >= ascendancyLimit)
        return ascendancyLimitMessage(ascendancyLimit);
      if (n.choiceGroup != null && [...target].some(id => byId.get(id).choiceGroup === n.choiceGroup)) {
        return 'Refund the other choice in this group first.';
      }
      return '';
    }
    const before = reachable(target);
    const next = new Set(target);
    next.delete(n.id);
    const after = reachable(next);
    if ([...next].some(id => before.has(id) && !after.has(id))) {
      return 'Refund the dependent nodes first. Removing this passive would break a connection.';
    }
    return '';
  }

  function switchMode(next) {
    if (next === 'proposal' && !proposed) return;
    if (next !== 'proposal' && next !== 'plan' && !snapshots.some((_, i) => next === 'history-' + i)) return;
    mode = next;
    view = compare();
  }

  function edit(n, refund) {
    const reason = unavailable(n);
    if (reason) return reason;
    if (refund !== view.target.has(n.id)) {
      return refund ? 'This passive is already unallocated.' : 'Already selected. Right-click to refund it.';
    }
    if (mode === 'proposal') draft = new Set(view.target);
    if (refund) draft.delete(n.id);
    else draft.add(n.id);
    switchMode('plan');
    if (view.dirty) {
      ownDraft = { ids: [...draft], signature: identity() };
      drafts.set(build.id, ownDraft);
    } else clearDraft();
    return '';
  }

  function discard() {
    draft = new Set(saved);
    clearDraft();
    switchMode('plan');
  }

  function acceptSave(ids) {
    saved = new Set(ids);
    if (conflict) {
      notices.delete(conflict);
      conflict = '';
    }
    discard();
  }

  return {
    ...index,
    graph,
    version,
    ascendancyLimit,
    current,
    snapshots,
    missing,
    external,
    fromReview,
    proposed,
    get view() {
      return view;
    },
    active,
    status,
    unavailable,
    switchMode,
    edit,
    discard,
    acceptSave
  };
}
