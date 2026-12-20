import { rememberFuture } from './future-techniques.mjs';
import { keys, revise, profile, check } from './build-profile.mjs';
import { exploreNews } from './news.mjs';
import { updateTree } from './plan-history.mjs';

export async function checkNews(b, data, signal, context) {
  check(data.confirmCloud === true, 'Confirm research with Codex first.');
  b.news = await exploreNews(
    b,
    signal,
    context.graph,
    context.progress,
    context.indexRequest,
    data.mode,
    context
  );
  if (context.proof) {
    b.news.pob = await context.proof.verify(b.news, data.mode);
    if (b.news.pob.blocked)
      for (const idea of b.news.ideas) {
        idea.passiveIds = [];
        idea.treePicks = [];
      }
  }
  b.news.passivePool = 'ordinary';
  b.news.profile = profile(b);
  b.news.snapshot = b.character?.date;
  b.news.treeVersion = context.graph?.version;
  b.news.planDate = b.treePlan?.date;
  await context.checkSave?.();
}

function selectedIdea(b, data) {
  const news = b.news;
  check(
    news?.date &&
      news.date === data.date &&
      Number.isInteger(data.index) &&
      data.index >= 0 &&
      data.index < news.ideas.length,
    'Choose an idea from the latest report.'
  );
  return news.ideas[data.index];
}
/** Apply only a current report’s validated passive picks, keeping the imported tree intact. */
export function applyIdea(b, data, context) {
  const idea = selectedIdea(b, data),
    news = b.news;
  check(
    b.character &&
      news.snapshot === b.character.date &&
      news.planDate === b.treePlan?.date &&
      news.treeVersion === context.graph?.version &&
      news.profile &&
      keys.every(k => ['notes', 'name'].includes(k) || news.profile[k] === b[k]),
    'Your setup or plan changed. Refresh Discoveries first.'
  );
  check(
    idea.passiveIds?.length && idea.sourceIds?.length,
    'Choose a supported idea with passive suggestions.'
  );
  const review = {
    origin: 'live',
    searches: news.searches,
    snapshot: news.snapshot,
    profile: { goal: b.goal },
    ideaDate: news.date,
    treePicks: idea.passiveIds.map(id => ({ id, reason: idea.change }))
  };
  const update = updateTree(b, context, false, review);
  update.index = data.index;
  update.names = update.added.map(id => review.treePicks.find(p => p.id === id).name);
  if (update.canUndo) b.ideaReview = review;
  news.planUpdate = update;
  return update;
}
export function deferIdea(b, data) {
  const idea = selectedIdea(b, data),
    news = b.news;
  check(
    news.mode === 'techniques' &&
      idea.origin === 'player' &&
      (idea.addition || idea.applicability === 'later'),
    'Choose a player technique with a requirement.'
  );
  check(
    news.snapshot === b.character?.date &&
      news.planDate === b.treePlan?.date &&
      news.profile &&
      keys.every(k => ['notes', 'name'].includes(k) || news.profile[k] === b[k]),
    'Refresh Discoveries for this setup.'
  );
  const count = b.futureTechniques?.length || 0;
  rememberFuture(b, { ...news, ideas: [idea] }, true);
  check(b.futureTechniques?.length > count, 'This technique is already tracked or lacks a verified source.');
}

export function saveIdea(b, data) {
  const news = b.news,
    idea = selectedIdea(b, data);
  const links = idea.sourceIds.map(i => {
    const source = news.sources[i];
    check(source, 'This idea is missing a source. Refresh the report first.');
    return [source.title, source.published, source.link].filter(Boolean).join(' · ');
  });
  const entry = [
    idea.title,
    idea.origin,
    idea.confidence,
    idea.change,
    idea.difference,
    idea.rule,
    idea.relevance,
    idea.mechanism,
    idea.gain,
    idea.requirements,
    idea.timing,
    idea.test,
    idea.measure,
    idea.tradeoff,
    ...links
  ]
    .filter(Boolean)
    .join('\n');
  check(!b.notes.includes(entry), 'This idea is already in your notes.');
  revise(
    b,
    { notes: [b.notes, entry].filter(Boolean).join('\n\n') },
    'Saved research idea',
    idea.sourceIds.map(i => news.sources[i].title)
  );
}
