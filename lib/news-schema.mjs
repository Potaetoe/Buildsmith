export const game = 'Path of Exile 2';
export const statuses = ['live', 'upcoming', 'demonstration', 'discovery', 'theory'];

const string = { type: 'string' };
const integer = { type: 'integer' };
const list = items => ({ type: 'array', items });
const choice = (...values) => ({ type: 'string', enum: values });
const object = properties => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false
});

export const details = {
  relevance: string,
  mechanism: string,
  gain: string,
  requirements: string,
  timing: string,
  measure: string
};

const source = object({
  game: choice(game),
  title: string,
  author: string,
  link: string,
  published: string,
  patch: string,
  status: choice(...statuses),
  summary: string,
  supersededBy: string
});
const reportFields = {
  game: choice(game),
  patch: string,
  answer: string,
  checks: list(string),
  league: string,
  leagueStart: string,
  currentPatch: string,
  coverage: string,
  corrections: list(object({ earlier: integer, later: integer, topic: string })),
  sources: list(source)
};
const ideaFields = {
  kind: choice('upgrade', 'replay'),
  title: string,
  change: string,
  test: string,
  tradeoff: string,
  ...details,
  origin: choice('experiment', 'player'),
  confidence: choice('low', 'medium', 'high'),
  sourceIds: list(integer),
  passiveIds: list(integer)
};
const techniqueFields = {
  steps: list(string),
  addition: string,
  revisit: integer,
  minLevel: integer,
  minStrength: integer,
  minDexterity: integer,
  minIntelligence: integer,
  freeSpirit: integer,
  requiredSkills: list(string),
  requiredGear: list(string)
};

/** Build a strict reply schema with only the fields needed by the requested check. */
export function focusedSchema(mode) {
  if (mode === 'overview') return object({ ...reportFields, ideas: list(object(ideaFields)) });
  const techniques = mode === 'techniques';
  const idea = object({
    ...ideaFields,
    difference: string,
    rule: string,
    applicability: choice('now', 'later', 'unknown'),
    ...(techniques ? techniqueFields : {})
  });
  return object({
    ...reportFields,
    ideas: list(idea),
    answerIds: list(integer),
    ...(techniques ? { alreadyUsed: { type: 'boolean' }, skippedSteps: list(string) } : {}),
    verdict:
      mode === 'impact'
        ? choice('affected', 'reported', 'uncertain', 'no-confirmed-impact')
        : choice('techniques-found', 'no-match')
  });
}
