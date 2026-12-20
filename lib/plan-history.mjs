import { createHash } from 'node:crypto';
import { mergeTreePicks, planData, planReview, validateIds } from './upgrades.mjs';

const now = () => new Date().toISOString();
function check(condition, message) {
  if (!condition) throw new Error(message);
}

export function saveTree(b, plan) {
  retireUndo(b);
  const review = planReview(b);
  if (review?.planUpdate && review.planUpdate.status !== 'blocked') review.planUpdate.superseded = true;
  const old = b.treePlan || { version: plan.version, ids: plan.base };
  recordTree(b, old, b.treePlan ? 'Previous plan' : 'Before first plan');
  b.treePlan = { ...plan, date: now() };
}

export function recordTree(b, saved, label) {
  b.treeHistory ??= [];
  const list = b.treeHistory;
  list.unshift({ version: saved.version, ids: [...saved.ids], label, date: now() });
  list.length = Math.min(list.length, 25);
  return list[0];
}

export function retireUndo(b) {
  if (b.ideaReview) {
    delete b.ideaReview;
    if (b.news?.planUpdate?.canUndo)
      b.news.planUpdate = { ...b.news.planUpdate, canUndo: false, superseded: true };
  }
  const review = planReview(b);
  if (review?.planUpdate?.canUndo) review.planUpdate.canUndo = false;
  if (review?.planUpdate?.canUndoPrevious) review.planUpdate.canUndoPrevious = false;
  if (b.treeHistory?.[0]) delete b.treeHistory[0].previous;
}

function previewBasis(b, plan) {
  // Reject a stale preview even if a newer graph also accepts the proposed nodes.
  const basis = [
    b.character.date,
    b.goal,
    b.rotation,
    b.className,
    b.level,
    b.skills,
    b.gear,
    b.passives,
    b.treePlan,
    plan
  ];
  return createHash('sha256').update(JSON.stringify(basis)).digest('hex');
}

/** Preview or apply validated picks against a saved plan, preserving pending manual edits. */
export function updateTree(
  b,
  { graph, keepDraft, previewOnly },
  previousUndo = false,
  report = planReview(b)
) {
  check(
    b.character && report?.origin === 'live' && report.searches > 0 && Array.isArray(report.treePicks),
    'Choose a live character review with passive suggestions.'
  );
  check(!report.planUpdate?.canUndo, 'These passive suggestions are already saved.');
  const { plan, ...update } = mergeTreePicks({ ...b, research: report }, graph);
  const prior = report.planUpdate;
  if (prior?.status === 'preview') {
    check(
      !prior.superseded && plan && prior.basis === previewBasis(b, plan),
      'Your setup or plan changed. Preview the current character again.'
    );
    check(!keepDraft, 'Save or discard your tree edits before applying this preview.');
  }
  // Resolve display names locally, including for reports saved before this
  // feature. Only the numeric ID and the reason come from the CLI.
  if (graph && report.snapshot === b.character.date) {
    for (const pick of report.treePicks) {
      const name = graph.nodes.find(n => n.id === pick?.id)?.name;
      if (name) pick.name = name;
    }
  }
  if (previewOnly) {
    const afterCount = plan?.ids.length ?? b.treePlan?.ids.length ?? graph?.allocated?.length ?? 0;
    const beforeCount = afterCount - update.added.length;
    report.planUpdate = {
      ...update,
      status: update.status === 'blocked' ? 'blocked' : 'preview',
      message: plan
        ? 'Preview · ' + beforeCount + ' → ' + afterCount + ' passives. Your plan and files are unchanged.'
        : update.message,
      beforeCount,
      afterCount,
      canUndo: false,
      canUndoPrevious: !!previousUndo,
      ...(plan ? { basis: previewBasis(b, plan) } : {})
    };
    return report.planUpdate;
  }
  if (previousUndo && update.status === 'unchanged') {
    update.canUndo = true;
    update.message += ' You can still undo the previous Codex update.';
  }
  if (plan) {
    if (keepDraft) {
      report.planUpdate = {
        status: 'blocked',
        added: [],
        skipped: [],
        canUndo: false,
        message:
          'Your unsaved tree edits are safe. Save or discard them before applying the Codex suggestions.'
      };
      return report.planUpdate;
    }
    retireUndo(b);
    const before = { version: plan.version, ids: plan.ids.filter(id => !update.added.includes(id)) };
    const entry = recordTree(b, before, 'Before Codex review');
    // Keep the exact old basis, notes and timestamp for one-step undo, even
    // when the saved plan had been rebased onto a newer character import.
    entry.previous = b.treePlan ?? null;
    b.treePlan = { ...plan, date: now() };
  }
  report.planUpdate = update;
  return report.planUpdate;
}

/** Restore the previous allocation only while the reviewed plan still matches. */
export function undoTree(b, { graph, keepDraft }) {
  const r = b.ideaReview ?? planReview(b),
    entry = b.treeHistory?.[0];
  check(!keepDraft, 'Save or discard your pending tree edits before undoing a review.');
  check(
    graph &&
      b.character &&
      r?.snapshot === b.character.date &&
      (r?.planUpdate?.canUndo || r?.planUpdate?.canUndoPrevious) &&
      entry &&
      Object.hasOwn(entry, 'previous'),
    'This plan has changed. Compare earlier allocations in the passive tree.'
  );
  const previous = entry.previous;
  if (previous) {
    const target = planData({ ...b, treePlan: previous }, graph);
    check(!target.warning, target.warning);
    validateIds(graph, target.plannedIds);
  }
  retireUndo(b);
  recordTree(b, b.treePlan, 'Codex review');
  if (previous) b.treePlan = previous;
  else delete b.treePlan;
  r.planUpdate = {
    status: 'undone',
    message: 'Restored the passive plan from before the Codex review.',
    added: [],
    skipped: [],
    canUndo: false
  };
  if (r.ideaDate && b.news) b.news.planUpdate = r.planUpdate;
  return r.planUpdate;
}
