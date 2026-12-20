import { must, text as researchText } from './research-fields.mjs';

/** Restrict free-form news text to plain claims. Only validated source records may contain links. */
export function text(value, limit) {
  const clean = researchText(value, limit);
  must(!/https?:\/\//i.test(clean), 'The news report contained invalid text. Try the search again.');
  return clean;
}

/** Discard an invalid optional field without losing the rest of a verified source. */
export function optionalText(value, limit) {
  try {
    return text(value, limit);
  } catch {
    return '';
  }
}

/** Require a real calendar day on or before the date of this search. */
export function validDate(value, today) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    value <= today &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().startsWith(value)
  );
}
