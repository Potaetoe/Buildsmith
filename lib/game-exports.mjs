import { generateFilter } from './filter.mjs';
import { filterOptions } from './filter-profile.mjs';
import { canInstall, saveGameFile } from './game-files.mjs';
import { makePlanner } from './planner.mjs';
import { readPlannerIds } from './planner-passives.mjs';
import { treeMap } from './tree-map.mjs';
import { planData, validatedPlan } from './upgrades.mjs';

export const treeRoutes = new Set([
  '/api/tree',
  '/api/save-tree',
  '/api/planner',
  '/api/install-planner',
  '/api/read-planner'
]);

function placement(game, kind, output) {
  try {
    const saved = saveGameFile(game, kind, output, { allowAlternate: true });
    const details = kind === 'planner' ? { name: output.plan.name, summary: output.summary } : {};
    return { ...saved, warnings: output.warnings, ...details };
  } catch (error) {
    return { error: error.message, filename: output.filename, warnings: output.warnings };
  }
}

function preview(game, kind, output, install) {
  return {
    ...output,
    canInstall: canInstall(game, kind),
    ...(install === true ? { placement: placement(game, kind, output) } : {})
  };
}

function selectedBuild(state, data, path) {
  const writes = data.autoInstall === true || path === '/api/save-tree' || path.startsWith('/api/install-');
  if (state.recoveryRequired && writes) {
    throw new Error('Restore the previous library before saving a plan or game file.');
  }
  if (data.version !== state.version) {
    throw Object.assign(new Error('This snapshot changed. Reload your latest build before continuing.'), {
      status: 409
    });
  }
  const build = state.builds.find(item => item.id === data.id && !item.archived);
  if (!build) throw Object.assign(new Error('Choose an active build.'), { status: 404 });
  return build;
}

// Explicit preview choices override this build's saved defaults. Paths and raw file contents
// are never taken from the browser, including when the same settings are used after a save.
function filterFor(build, settings) {
  return generateFilter(build, {
    focus: settings?.focus === undefined ? build.preferences?.focus : settings.focus,
    stage: settings?.stage === undefined ? build.preferences?.stage : settings.stage
  });
}

async function plannerFor(build, graph, plan, install, goal) {
  const output = await makePlanner(build, {
    install,
    ids: plan.ids,
    notes: plan.notes,
    goal: goal ?? build.preferences?.goalGem ?? true
  });
  // Imported quest flags and unavailable passives are outside the editable selection.
  if (graph.offTree?.length) {
    output.warnings.push(
      'Skipped ' + graph.offTree.length + ' imported IDs outside the selected passive tree.'
    );
  }
  return output;
}

/** Bind game file operations to the selected library and trusted local install paths. */
export function gameExports({ db, gameFolder, pobInstall }) {
  function requireCurrent(version) {
    if ((db.syncState?.() ?? db.read()).version !== version) {
      throw Object.assign(new Error('The plan changed. Generate again from the latest version.'), {
        status: 409
      });
    }
  }

  // A committed plan survives either export failing. Report the two outcomes independently.
  async function exportSaved(result, graph, settings) {
    const { state, id } = result;
    const files = {};
    if (state.preferences?.autoExport !== true || settings?.autoExport === false) return { ...result, files };
    const build = state.builds.find(item => item.id === id);
    try {
      const view = planData(build, graph);
      if (view.warning) throw new Error(view.warning);
      const plan = validatedPlan(build, graph, view.plannedIds);
      const output = await plannerFor(build, graph, plan, pobInstall, settings?.goal);
      requireCurrent(state.version);
      files.planner = placement(gameFolder, 'planner', output);
    } catch (error) {
      files.planner = { error: error.message };
    }
    try {
      const output = filterFor(build, settings);
      requireCurrent(state.version);
      files.filter = placement(gameFolder, 'filter', output);
    } catch (error) {
      files.filter = { error: error.message };
    }
    return { ...result, files };
  }

  async function tree(path, data, signal) {
    const state = db.read();
    const build = selectedBuild(state, data, path);
    if (!build.character) throw new Error('Choose an imported PoE2 character first.');
    const graph = await treeMap(build, pobInstall);
    signal?.throwIfAborted();
    const info = planData(build, graph);
    if (path === '/api/tree') return { graph, ...info };
    if (path === '/api/read-planner') {
      return readPlannerIds(build, data.text, { install: pobInstall, level: data.level, graph });
    }
    if (data.ids == null && info.warning) throw new Error(info.warning);

    const plan = validatedPlan(build, graph, data.ids ?? info.plannedIds);
    if (path === '/api/save-tree') {
      const command = { op: 'saveTree', version: data.version, id: build.id };
      const saved = await db.act(command, signal, undefined, undefined, { plan });
      return exportSaved(saved, graph, data.settings);
    }

    const output = await plannerFor(build, graph, plan, pobInstall, data.goal);
    signal?.throwIfAborted();
    requireCurrent(state.version);
    if (path === '/api/planner') return preview(gameFolder, 'planner', output, data.autoInstall);
    if (data.filename !== output.filename) throw new Error('Preview the latest planner file before saving.');
    return saveGameFile(gameFolder, 'planner', output);
  }

  function filter(path, data) {
    const build = selectedBuild(db.read(), data, path);
    const output = filterFor(build, data);
    if (path === '/api/install-filter') return saveGameFile(gameFolder, 'filter', output);
    return { ...preview(gameFolder, 'filter', output, data.autoInstall), options: filterOptions };
  }

  return { tree, filter, exportSaved };
}
