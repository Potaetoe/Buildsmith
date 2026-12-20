import { esc, btn } from './views.js';
import { $, notify } from './dialogs.js';
import { treeReceipt } from './plan-summary.js';
import { exportPlanner } from './planner.js';

/** Bridge the local tree editor to versioned plan saves and explicit exports. */
export async function mountTree(session, checks, b, external = null) {
  const { request: api, build, prefs, exportSettings } = session;
  const container = $('#tree-root');
  if (!container) return;
  const request = { id: b.id, version: session.state.version };
  try {
    const view = await api('tree', request);
    if (!container.isConnected) return;
    if (checks.busy) {
      $('#tree-panel').innerHTML =
        '<div class="notice">Finish the current request before editing passives.</div>';
      return;
    }
    if (view.warning) view.graph.warnings.push(view.warning);
    if (external) {
      view.proposal = { ids: external.ids, label: 'Imported planner · ' + external.name };
      view.graph.warnings.push(
        ...external.warnings,
        'Imported comparison uses the planner’s passives only. Exported gems, gear and weapon sets come from this character.'
      );
    }
    const panel = $('#tree-panel');
    await window.showPassiveTree(panel, {
      build: b,
      api,
      ...view,
      autoExport: prefs().autoExport,
      external: Boolean(external),
      save: async (ids, fromReview) => {
        const settings = exportSettings(b.id);
        const r = fromReview
          ? await api('action', { ...request, op: 'applyTreePicks', settings })
          : await api('save-tree', { ...request, ids, settings });
        session.accept(r);
        request.version = r.state.version;
        if (fromReview && !r.files)
          throw new Error(r.planUpdate?.message || 'Check the latest review before applying it.');
        if (panel.isConnected) {
          if (Object.values(r.files || {}).some(f => f.error))
            notify('Plan saved. Check the file placement warning.');
        }
        return r.files;
      },
      afterSave: () => {
        if (panel.isConnected && $('#tree-receipt'))
          $('#tree-receipt').innerHTML = treeReceipt(build(), session);
      },
      exportPlan: ids => exportPlanner(session, ids)
    });
    if (panel.isConnected && $('#tree-receipt')) $('#tree-receipt').innerHTML = treeReceipt(b, session);
  } catch (e) {
    if (container.isConnected)
      $('#tree-panel').innerHTML =
        '<p class="notice failure">' +
        esc(e.message) +
        '</p>' +
        btn('characters', 'Check PoB2 import', 'import');
  }
}
