import { isCharacterReview } from './build-review.mjs';
import { prepareProof } from './recommendations.mjs';
import { treeMap } from './tree-map.mjs';

const planEdits = new Set(['applyTreePicks', 'undoTreePicks', 'applyIdea']);
const exportable = new Set(['applied', 'undone', 'unchanged']);

function conflict(message) {
  throw Object.assign(new Error(message), { status: 409 });
}

/** Resolve privileged PoB2 inputs on this PC. Never accept a graph or proof from a command. */
async function prepareContext({ db, roster, compare, pobInstall }, data, signal, context) {
  const editing = planEdits.has(data.op);
  const review = data.op === 'research' && isCharacterReview(data);
  if (data.op === 'research' && !review) return;

  const state = db.read();
  const build = state.builds.find(item => item.id === data.id && !item.archived);
  if (!build?.character) return;

  context.keepDraft = data.keepDraft === true;
  context.checkSave = () => roster.checkSave(build.character);
  await context.checkSave();
  if (!editing && (data.confirmCloud !== true || state.preferences?.cloud === false)) return;
  signal.throwIfAborted();
  try {
    context.graph = await treeMap(build, pobInstall);
  } catch (error) {
    // A review can describe missing tree data. Applying points requires the graph.
    if (editing) throw error;
  }
  signal.throwIfAborted();
  if (review || (data.op === 'news' && ['impact', 'techniques'].includes(data.mode))) {
    context.proof = await prepareProof(compare, db, data, signal, build, context.graph);
  }
}

/** Coordinate one active Codex request and its progress per local server. */
export function createReviewSession(services) {
  const { db, files } = services;
  let active;

  async function run(data, signal) {
    const researching = data.op === 'news' || data.op === 'research';
    if (active && data.op === 'restoreBackup') conflict('Stop research before restoring.');
    if (active && researching) conflict('A build check is already in progress.');
    if (!researching && !planEdits.has(data.op)) return db.act(data, signal);

    const context = {};
    if (researching) {
      // Late progress events belong to the original request, even after a retry.
      const request = {};
      active = request;
      context.progress = value => {
        request.progress = value;
      };
      if (data.op === 'news') context.indexRequest = fetch;
    }
    try {
      await prepareContext(services, data, signal, context);
      signal.throwIfAborted();
      const result = await db.act(data, signal, undefined, undefined, context);
      // A refresh can change gear or gems even when every passive is already planned.
      if (!context.keepDraft && exportable.has(result.planUpdate?.status)) {
        return await files.exportSaved(result, context.graph, data.settings);
      }
      return result;
    } finally {
      if (researching) active = undefined;
    }
  }

  return {
    run,
    get busy() {
      return Boolean(active);
    },
    get progress() {
      return active?.progress ?? { count: 0, channels: [] };
    }
  };
}
