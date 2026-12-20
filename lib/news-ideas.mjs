import { shortlist } from './discovery-plan.mjs';
import { milestones, missingRequirements, sameTechnique } from './future-techniques.mjs';
import { optionalText, text } from './news-fields.mjs';
import { details } from './news-schema.mjs';
import { citationIds } from './news-sources.mjs';
import { duplicateTechnique, rotationLabel } from './novelty.mjs';
import { must } from './research-fields.mjs';
import { validateIds } from './upgrades.mjs';

const playerSource = source => ['discovery', 'demonstration'].includes(source.status);
const currentPlayerSource = source => playerSource(source) && !source.supersededBy;

function techniqueDetails(idea, result, future, cited, partial) {
  must(
    result.origin === 'player' &&
      !partial &&
      ['now', 'later'].includes(idea.applicability) &&
      cited.some(currentPlayerSource),
    'Unsupported technique.'
  );
  result.steps = Array.isArray(idea.steps) ? idea.steps.slice(0, 12).map(step => text(step, 100)) : [];
  result.addition = optionalText(idea.addition, 100);
  Object.assign(result, milestones(idea));

  const revisit = idea.revisit ?? -1;
  must(Number.isInteger(revisit) && revisit >= -1, 'Invalid saved technique.');
  const saved = revisit >= 0 ? future?.[revisit] : future?.find(item => sameTechnique(item, result));
  if (revisit >= 0) must(saved && sameTechnique(saved, result), 'Unknown saved technique.');
  if (saved) {
    if (!saved.review || idea.applicability !== 'now') result.waiting = true;
    else result.revisitedDate = saved.date;
  }
  if (idea.applicability === 'later' || result.revisitedDate) {
    must(
      cited.some(source => currentPlayerSource(source) && source.evidence === 'observed'),
      'Missing live player evidence.'
    );
  }
}

function passivePicks(picks, { graph, candidates, plannedIds }, partial, warn) {
  if (!picks?.length) return;
  try {
    must(!partial && Array.isArray(picks) && picks.length <= 3, 'Invalid picks.');
    const passiveIds = picks.map(i => (Number.isInteger(i) ? candidates[i]?.id : undefined));
    validateIds(graph, [...plannedIds, ...passiveIds]);
    const treePicks = picks.map(i => ({ id: candidates[i].id, name: candidates[i].name }));
    return { passiveIds, treePicks };
  } catch {
    warn('Some proposed passives could not be verified against the plan and evidence. They were left out.');
  }
}

function ideaFrom(idea, { sources, index }, options, warn) {
  must(['upgrade', 'replay'].includes(idea?.kind) && Array.isArray(idea.sourceIds), 'Invalid idea.');
  const sourceIds = citationIds(idea.sourceIds, index);
  must(sourceIds.length, 'No evidence.');
  const partial = idea.sourceIds.some(i => !index.has(i));
  const cited = sourceIds.map(i => sources[i]);
  const player = idea.origin === 'player' && cited.some(playerSource);
  const uncertain =
    partial || cited.some(s => s.status === 'theory' || s.supersededBy || s.status === 'upcoming');
  if (partial)
    warn('Some supporting links are missing. Review the remaining evidence before trying this idea.');
  const result = {
    kind: idea.kind,
    title: text(idea.title, 160),
    change: text(idea.change, 1500),
    test: text(idea.test, 1000),
    tradeoff: text(idea.tradeoff, 800),
    sourceIds,
    origin: player ? 'player' : 'experiment',
    confidence: uncertain || !['high', 'medium'].includes(idea.confidence) ? 'low' : idea.confidence,
    passiveIds: []
  };
  for (const key of Object.keys(details)) result[key] = optionalText(idea[key], 1000);
  if (options.mode !== 'overview') {
    result.difference = text(idea.difference, 800);
    result.rule = text(idea.rule, 800);
    result.applicability = idea.applicability;
    if (options.mode === 'techniques') techniqueDetails(idea, result, options.future, cited, partial);
    if (idea.applicability !== 'now' || cited.some(s => s.evidence !== 'observed')) result.confidence = 'low';
    // Only an immediately applicable suggestion can alter a guided passive plan.
    if (idea.applicability !== 'now') return result;
  }
  return Object.assign(result, passivePicks(idea.passiveIds, options, partial, warn));
}

function exclusion(idea, profile, options) {
  const missing = missingRequirements(options.requirements ?? profile, idea);
  if (idea.waiting) return 'tracked';
  if (idea.applicability === 'later') must(missing.length, 'Missing future milestone.');
  else must(!missing.length, 'Unmet requirements.');
  const memory = options.history
    ? [...options.history, ...(options.memory || []).filter(item => item.mode !== 'techniques')]
    : options.memory;
  return duplicateTechnique(idea, profile, memory);
}

/** Validate each idea in isolation, preserving usable alternatives when another proposal fails. */
export function collectIdeas(rawIdeas, profile, evidence, options, warn) {
  const ideas = [];
  const supplied = Array.isArray(rawIdeas) ? rawIdeas : [];
  const techniques = options.mode === 'techniques';
  let reason,
    matched = '';
  for (const raw of techniques ? supplied.slice(0, 5) : supplied) {
    try {
      const idea = ideaFrom(raw, evidence, options, warn);
      if (options.mode === 'techniques') {
        const skip = exclusion(idea, profile, options);
        if (skip) {
          reason = skip;
          if (skip === 'rotation') matched = rotationLabel(profile, idea.steps);
          continue;
        }
      }
      if (!techniques && ideas.some(i => i.change === idea.change || i.title === idea.title)) continue;
      if (options.simulation) idea.simulation = raw.simulation;
      ideas.push(idea);
      if (options.mode === 'impact') break;
    } catch {
      warn('An idea was omitted because its evidence or instructions could not be validated.');
    }
  }
  return { ideas: techniques ? shortlist(ideas, evidence.sources) : ideas, reason, matched };
}
