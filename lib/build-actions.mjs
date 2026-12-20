import { attachSource, prepareBuild } from './build-creation.mjs';
import { applyIdea, deferIdea, saveIdea } from './build-ideas.mjs';
import { check, editable, keys, pick, profile, revise } from './build-profile.mjs';
import { compareSource, removeSource } from './build-sources.mjs';
import { recordExperiment } from './experiments.mjs';
import { runGuidedCheck, validateGuidedAction } from './guided-checks.mjs';
import { saveTree, undoTree, updateTree } from './plan-history.mjs';
import { configure } from './preferences.mjs';
import { loadCapture, propose } from './research-records.mjs';

function resolveProposal(build, data) {
  const message = build.messages.find(item => item.id === data.messageId && item.status === 'pending');
  check(message, 'That suggestion is no longer current. Run the check again with your latest build.');
  if (data.op === 'dismiss') {
    message.status = 'dismissed';
    return;
  }
  const { fields } = data;
  const offered = key => editable.includes(key) && Object.hasOwn(message.changes, key);
  check(Array.isArray(fields) && fields.length && fields.every(offered), 'Select the changes to apply.');
  const changes = pick(message.changes, fields);
  message.status = 'applied';
  message.applied = Object.keys(changes);
  const reason = message.provider === 'commands' ? 'Applied local edit' : 'Applied research suggestion';
  revise(build, changes, reason, message.sourceNames);
}

function forgetFuture(build, date) {
  const index = build.futureTechniques?.findIndex(item => item.date === date);
  check(index >= 0, 'This technique is no longer tracked.');
  build.futureTechniques.splice(index, 1);
}

function restoreRevision(build, revision) {
  const target = build.history.find(entry => entry.id === revision);
  check(target, 'This version is no longer available.');
  revise(build, target.snapshot, 'Restored earlier version');
}

async function editBuild(state, build, data, { signal, sessionCapture, context }) {
  switch (data.op) {
    case 'configure':
      return configure(state, build, data);
    case 'recordExperiment':
      return recordExperiment(build, data);
    case 'archive':
      build.archived = !build.archived;
      return;
    case 'edit':
      return revise(build, pick({ ...profile(build), ...data.build }, keys), 'Manual edit');
    case 'restore':
      return restoreRevision(build, data.revision);
    case 'removeSource':
      return removeSource(build, data.sourceId);
    case 'sourceAction':
      return compareSource(build, data);
    case 'research':
    case 'news':
      return runGuidedCheck(build, data, signal, context, state.preferences ?? {});
    case 'applyIdea':
    case 'applyTreePicks':
    case 'undoTreePicks':
      await context.checkSave?.();
      if (data.op === 'applyIdea') return applyIdea(build, data, context);
      return data.op === 'applyTreePicks' ? updateTree(build, context) : undoTree(build, context);
    case 'deferIdea':
      return deferIdea(build, data);
    case 'forgetFuture':
      return forgetFuture(build, data.date);
    case 'saveIdea':
      return saveIdea(build, data);
    case 'saveTree':
      check(context.plan && build.character, 'Choose a valid tree in the passive viewer.');
      return saveTree(build, context.plan);
    case 'sessionResearch':
      check(sessionCapture, 'A Codex workspace result is required.');
      loadCapture(build, sessionCapture);
      return propose(build);
    case 'proposeStarter':
      check(build.research?.origin === 'starter', 'There is no starter report for this character.');
      check(
        !build.messages.some(message => message.starter && message.status === 'pending'),
        'The starter changes are already awaiting review.'
      );
      return propose(build, true);
    case 'apply':
    case 'dismiss':
      return resolveProposal(build, data);
    default:
      throw new Error('Unknown action.');
  }
}

/** Change a detached revision. Only the workspace may commit the result. */
export async function runBuildAction(state, data, services) {
  validateGuidedAction(data);
  const current = state.builds.find(item => item.id === data.id);
  let build = prepareBuild(current, data, services.snapshot);
  let planUpdate;
  if (!build) {
    check(current, 'This build could not be found.');
    check(!current.archived || data.op === 'archive', 'Restore the build before editing it.');
    if (data.op === 'source') {
      build = attachSource(current, data);
    } else {
      build = current;
      planUpdate = await editBuild(state, build, data, services);
    }
  }
  if (build !== current) state.builds.unshift(build);
  return { build, planUpdate };
}
