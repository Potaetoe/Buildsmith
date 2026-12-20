export const fields = Object.freeze(['skills', 'rotation', 'gear', 'passives', 'goal', 'notes']);

export function must(condition, message) {
  if (!condition) throw new Error(message);
}
/** Validate a bounded text field from a structured model response. */
export function text(value, limit, empty = false) {
  must(
    typeof value === 'string' &&
      value.length <= limit &&
      (empty || value.trim()) &&
      // biome-ignore lint/suspicious/noControlCharactersInRegex: Allow tabs and line breaks in multiline research fields.
      !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value),
    'Codex returned an invalid research field. Try again.'
  );
  return value.trim();
}
