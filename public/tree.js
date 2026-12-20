import { createTreePlan, hasTreeDraft } from './tree-plan.js';
import { createTreePanel, el, nodeName } from './tree-panel.js';
import { createTreeCanvas } from './tree-canvas.js';
import { bindTreeControls } from './tree-controls.js';
import { bindTreeSearch } from './tree-search.js';

/**
 * Open the local PoB2 comparison. The host provides the snapshot, save and
 * preview callbacks. Removing the panel stops all observers and input handlers.
 */
export async function showPassiveTree(container, options) {
  const root = el('section', 'pt-wrap');
  root.setAttribute('aria-label', 'Passive tree');
  root.append(el('p', 'hint', 'Opening your local Path of Building 2 tree.'));
  container.replaceChildren(root);
  const controller = new AbortController();
  try {
    const response = options.graph ?? (await options.api('tree', { id: options.build.id }));
    if (!root.isConnected) return;
    const graph = response.graph ?? response;
    if (!Array.isArray(graph.nodes) || !graph.nodes.length || !Array.isArray(graph.edges)) {
      throw new Error('Open a PoB2 character with a matching installed passive tree first.');
    }
    mount(root, graph, options, controller.signal);
    const lifecycle = new MutationObserver(() => {
      if (root.isConnected) return;
      controller.abort();
      lifecycle.disconnect();
    });
    lifecycle.observe(document.body, { subtree: true, childList: true });
  } catch (error) {
    controller.abort();
    if (!root.isConnected) return;
    const retry = el('button', 'outline', 'Retry');
    retry.type = 'button';
    retry.onclick = () => showPassiveTree(container, options);
    root.replaceChildren(
      el('h2', '', 'Passive tree unavailable'),
      el('p', 'hint', error.message || 'Check your PoB2 installation.'),
      retry
    );
  }
}

function mount(root, graph, options, signal) {
  const plan = createTreePlan(graph, options);
  const focus = { selected: null, hover: null, matches: new Set() };
  const panel = createTreePanel(root, plan, options, focus, { edit, locate, signal });
  const renderer = createTreeCanvas(panel, plan, focus, signal);
  const controls = bindTreeControls(panel, plan, renderer, focus, { edit, signal });
  const search = bindTreeSearch(panel, plan, focus, { draw: renderer.draw, locate, signal });
  let busy = false;

  function refresh(resetList = false) {
    panel.refresh(busy, resetList);
    renderer.draw();
  }

  function locate(n) {
    search.close();
    controls.locate(n);
  }

  function edit(n, refund) {
    if (busy || !n) return;
    const reason = plan.edit(n, refund);
    focus.selected = n;
    controls.hidePop();
    if (reason) {
      panel.select(n);
      panel.message(reason);
      return;
    }
    panel.listMode.value = 'changes';
    refresh();
    panel.message((refund ? 'Refunded ' : 'Allocated ') + nodeName(n) + ' in your plan.', true);
  }

  async function commit(exporting) {
    const { target, mode, canExport, canSave } = plan.view;
    if (busy || !(exporting ? canExport : canSave)) return;
    // The planner uses selection order to assign upgrades to stages.
    const ids = [...target];
    busy = true;
    refresh();
    try {
      if (exporting) {
        await options.exportPlan(ids);
        return;
      }
      const files = await options.save(ids, mode === 'proposal' && plan.fromReview);
      plan.acceptSave(ids);
      if (!root.isConnected) return;
      options.afterSave?.();
      const outputs = Object.values(files ?? {});
      const failed = outputs.some(file => file.error);
      if (failed) panel.message('Plan saved. Check the file placement warning.');
      else
        panel.message(
          outputs.length ? 'Plan saved. Game files are ready.' : 'Plan saved. Game files are unchanged.',
          true
        );
    } catch (error) {
      panel.message(
        error.message || (exporting ? 'Could not preview the planner.' : 'Could not save the plan.')
      );
    } finally {
      busy = false;
      if (root.isConnected) refresh(true);
    }
  }

  panel.button('save').onclick = () => commit(false);
  panel.button('export').onclick = () => commit(true);
  panel.button('reset').onclick = () => {
    plan.discard();
    refresh(true);
    controls.fitCharacter();
  };
  panel.comparison.onchange = () => {
    plan.switchMode(panel.comparison.value);
    focus.selected = null;
    search.close();
    refresh(true);
    controls.focusChanges();
  };

  refresh(true);
  renderer.observe(controls.fitCharacter);
  const first = plan.view.added[0] ?? plan.view.removed[0];
  if (first !== undefined) panel.select(plan.byId.get(first));
}

if (typeof window !== 'undefined') {
  window.showPassiveTree = showPassiveTree;
  window.hasTreeDraft = hasTreeDraft;
}
