import { missingRequirements } from './future-techniques.mjs';
import { optionalText, validDate } from './news-fields.mjs';
import { collectIdeas } from './news-ideas.mjs';
import { game } from './news-schema.mjs';
import { citationIds, collectSources, official, withCachedPages } from './news-sources.mjs';
import { rotationLabel } from './novelty.mjs';
import { auditPatches } from './patch-index.mjs';
import { must } from './research-fields.mjs';

export { official };

function leagueDetails(result, today, mode, sources, warn) {
  const hasOfficial = sources.some(official);
  if (mode !== 'techniques' && !hasOfficial) {
    warn('Official coverage is incomplete. No dated GGG change was confirmed by this search.');
  }
  const league = optionalText(result.league, 120) || 'unknown';
  const leagueStart = hasOfficial && validDate(result.leagueStart, today) ? result.leagueStart : 'unknown';
  const currentPatch = (hasOfficial && optionalText(result.currentPatch, 80)) || 'unknown';
  if ([league, leagueStart, currentPatch].includes('unknown')) {
    warn('Some current league, start date or patch details remain unconfirmed.');
  }
  return { league, leagueStart, currentPatch };
}

function impactDecision(verdict, evidence, draft) {
  const released = evidence.some(
    s => s.status === 'live' && s.evidence === 'observed' && !s.supersededBy && s.summary
  );
  const reported = evidence.some(
    s => ['discovery', 'demonstration', 'theory'].includes(s.status) && !s.supersededBy
  );
  if (
    (verdict === 'affected' && released) ||
    (verdict === 'reported' && reported) ||
    (verdict === 'no-confirmed-impact' && evidence.length)
  )
    return { ...draft, verdict };
  const answer =
    verdict === 'uncertain' && evidence.length
      ? draft.answer
      : 'I couldn’t verify the claimed impact on your setup. Keep your plan and check the available sources before making changes.';
  return { ...draft, verdict: 'uncertain', answer };
}

function techniqueDecision(result, profile, options, { ideas, reason, matched }, draft) {
  if (!ideas.length) {
    if (!reason && result.alreadyUsed === true && profile.rotation?.trim()) reason = 'rotation';
    if (reason === 'rotation') matched ||= rotationLabel(profile, result.skippedSteps);
    const explanations = {
      rotation: matched ? matched + ' is already in your saved rotation.' : 'Skipped a familiar rotation.',
      discovered: 'You already have this technique in your discoveries.',
      tracked: 'That technique is already saved for later.',
      setup: 'Your build or saved plan already includes this change.'
    };
    const answer =
      (reason ? explanations[reason] + ' ' : '') + 'No new technique was verified for your setup today.';
    return {
      ...draft,
      verdict: 'no-match',
      answer,
      ...(reason ? { reason, ...(matched ? { matched } : {}) } : {})
    };
  }

  const [first] = ideas;
  if (first.applicability === 'later') {
    const missing = missingRequirements(options.requirements ?? profile, first);
    const answer = first.change + ' Missing from your setup · ' + missing.join(', ') + '.';
    return { verdict: 'future', answer, answerIds: [...first.sourceIds] };
  }
  // A filtered suggestion can invalidate the original headline and its citations.
  if (
    !draft.answerIds.length ||
    ideas.length !== result.ideas.length ||
    first.title !== result.ideas[0]?.title
  ) {
    return { verdict: 'techniques-found', answer: first.change, answerIds: [...first.sourceIds] };
  }
  return { ...draft, verdict: 'techniques-found' };
}

function decision(result, profile, options, { index, sources }, candidates) {
  const answer = optionalText(result.answer, 6000) || 'Review the evidence and opportunities below.';
  const answerIds = citationIds(result.answerIds, index);
  const draft = { answer, answerIds, verdict: undefined };
  if (options.mode === 'impact')
    return impactDecision(
      result.verdict,
      answerIds.map(i => sources[i]),
      draft
    );
  if (options.mode === 'techniques') return techniqueDecision(result, profile, options, candidates, draft);
  return draft;
}

/** Resolve advice against the current search, then include same-league history for the patch audit. */
export function reportFrom(trace, profile, date, previous, options, inventory) {
  const { result, searches } = trace;
  const { mode } = options;
  const today = date.slice(0, 10);
  must(
    result?.game === game && result.patch === profile.patch,
    'The news report was for a different game or build patch.'
  );
  const warnings = new Set();
  const warn = message => warnings.add(message);
  const evidence = collectSources(trace, today, warn);
  const season = leagueDetails(result, today, mode, evidence.sources, warn);
  const candidates = collectIdeas(result.ideas, profile, evidence, options, warn);
  const outcome = decision(result, profile, options, evidence, candidates);
  const sources = withCachedPages(evidence.sources, previous, season.league);

  for (const check of Array.isArray(result.checks) ? result.checks : []) {
    const message = optionalText(check, 1000);
    if (message) warn(message);
  }
  const coverage =
    optionalText(result.coverage, 1800) || 'Coverage is incomplete. The search did not document its scope.';
  const audit =
    mode === 'techniques'
      ? undefined
      : auditPatches({ league: season.league, sources }, inventory, result.corrections, evidence.index);
  return {
    mode,
    ...outcome,
    date,
    searches,
    checks: [...warnings],
    ideas: candidates.ideas,
    sources,
    ...season,
    coverage,
    audit
  };
}
