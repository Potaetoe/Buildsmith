import { check } from './build-profile.mjs';
import { checkNews } from './build-ideas.mjs';
import { research } from './build-review.mjs';
import { discoveryContext, restoreDiscoveries } from './discoveries.mjs';
import { experimentContext } from './experiments.mjs';

const unsupported = [
  'request',
  'prompt',
  'provider',
  'model',
  'history',
  'sources',
  'review',
  'confirmReview'
];

/** Reject free-form requests. Only a local source action may select source IDs. */
export function validateGuidedAction(data) {
  if (!['sourceAction', 'research', 'news'].includes(data.op)) return;
  const hasSources = data.op !== 'sourceAction' && Object.hasOwn(data, 'sourceIds');
  check(!hasSources && !unsupported.some(key => Object.hasOwn(data, key)), 'Use a guided build action.');
}

function savePrevious(build, op) {
  const previous = op === 'news' ? build.news : build.research;
  const key = op === 'news' ? previous?.mode : previous?.snapshot && 'review';
  if (!['impact', 'techniques', 'review'].includes(key)) return;

  // Retain one answer per question. Historical copies cannot replay plan edits.
  const { summaries, planUpdate, audit, ...report } = previous;
  if (key === 'review') {
    report.references = build.sources
      .filter(source => previous.sourceIds.includes(source.id))
      .map(({ title, link, summary }) => ({ title, link, summary }));
  }
  build.savedChecks ??= {};
  build.savedChecks[key] = structuredClone(report);
}

/** Apply privacy and plan preferences to a live check against the pending library revision. */
export async function runGuidedCheck(build, data, signal, context, preferences) {
  check(preferences.cloud !== false, 'Live searches are off. Enable Codex in Settings.');
  restoreDiscoveries(build);
  savePrevious(build, data.op);
  const requestContext = { ...context };
  if (preferences.shareTrials) requestContext.outcomes = experimentContext(build);
  if (data.op === 'news') {
    await checkNews(build, data, signal, requestContext);
    return;
  }
  requestContext.memory = discoveryContext(build);
  // An older library with no preference must still let the player review each pick.
  const request = preferences.autoApply === true ? data : { ...data, previewOnly: true };
  return research(build, request, signal, requestContext);
}
