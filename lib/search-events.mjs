import { linkKey } from './source-links.mjs';
import { must } from './research-fields.mjs';

/** Use CLI events as evidence. Ignore links that appear only in model-authored text. */
export function searchTrace(onSearch, onActivity) {
  let searches = 0,
    final = '',
    complete = false,
    failed = false,
    buffer = '';
  const seen = new Set(),
    urls = new Set();
  function collect(v, depth = 0) {
    if (!v || depth > 7) return;
    if (typeof v === 'string' && v.startsWith('https://')) {
      try {
        urls.add(linkKey(v));
      } catch {}
    } else if (typeof v === 'object') {
      for (const [k, x] of Object.entries(v))
        if (!['query', 'queries', 'text', 'snippet'].includes(k)) collect(x, depth + 1);
    }
  }
  function accept(line) {
    if (!line.trim()) return;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      return;
    }
    if (e?.type === 'turn.failed') failed = true;
    if (e?.type === 'turn.completed') complete = true;
    if (['item.started', 'item.completed'].includes(e?.type) && e.item?.type === 'web_search')
      onActivity?.(e.item);
    if (e?.type !== 'item.completed') return;
    const item = e.item;
    if (item?.type === 'web_search' && !['failed', 'cancelled'].includes(item.status)) {
      if (item.id && seen.has(item.id)) return;
      if (item.id) seen.add(item.id);
      searches++;
      collect(item.action);
      collect(item.results);
      onSearch?.(item, searches);
    }
    if (item?.type === 'agent_message' && typeof item.text === 'string' && item.text.trim())
      final = item.text;
  }
  function write(chunk) {
    // CLI records may cross pipe chunks or arrive without a trailing newline.
    const lines = chunk.split('\n');
    if (lines.length === 1) {
      buffer += chunk;
      return;
    }
    accept(buffer + lines[0]);
    for (let i = 1; i < lines.length - 1; i++) accept(lines[i]);
    buffer = lines.at(-1);
  }
  function finish() {
    accept(buffer);
    must(!failed, 'The Codex search failed. Your previous research is still available.');
    must(complete && final, 'Codex did not finish a structured response. Update the Codex CLI and retry.');
    must(searches, 'Codex returned no web-search activity. The last saved report was kept.');
    let result;
    try {
      result = JSON.parse(final);
    } catch {
      throw new Error('Codex returned unreadable research. Try the search again.');
    }
    return { result, searches, urls };
  }
  return { write, finish };
}

export function readEvents(output) {
  const trace = searchTrace();
  trace.write(output);
  return trace.finish();
}
