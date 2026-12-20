export const MAX_BYTES = 4 * 1024 * 1024;
export const MAX_FIELD = 12000;

export const tooLarge = () => new Error('The reference exceeds the 4 MiB import limit.');

/** Count the original bytes, including any padding stripped from the parsed input. */
export function importText(text, missingMessage) {
  const input = typeof text === 'string' ? text.trim() : '';
  if (!input) throw new Error(missingMessage);
  if (Buffer.byteLength(text) > MAX_BYTES) throw tooLarge();
  return input;
}

/** Keep source previews and editable fields within the same text budget. */
export function checkLength(key, length) {
  if (length > MAX_FIELD)
    throw new Error('The ' + key + ' field exceeds 12,000 characters. Shorten the reference.');
}
