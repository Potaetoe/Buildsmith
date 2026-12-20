import { fields, must, text } from './research-fields.mjs';
import { publicLink, linkKey } from './source-links.mjs';

/** Validate the game, build fields and source claims against the completed search trace. */
export function validateResearch(build, result, { searches, urls }) {
  must(
    result && result.game === build.game && result.patch === build.patch,
    'Research returned a different game or patch. No changes were made.'
  );
  must(
    Array.isArray(result.sources) &&
      result.sources.length <= 12 &&
      Array.isArray(result.checks) &&
      result.checks.length <= 16,
    'Invalid research format.'
  );
  const accepted = [],
    seen = new Set(),
    warnings = [];
  for (const r of result.sources) {
    try {
      const link = publicLink(r.link),
        key = linkKey(link);
      if (seen.has(key)) continue;
      if (urls.size && !urls.has(key)) {
        warnings.push('Omitted a URL absent from the web search record.');
        continue;
      }
      const stage = text(r.stage, 16);
      must(['now', 'later', 'reference'].includes(stage), 'Invalid stage.');
      const entry = {
        title: text(r.title, 120),
        author: text(r.author, 100),
        stage,
        link,
        patch: text(r.patch, 80),
        tip: text(r.tip, 1800),
        tradeoff: text(r.tradeoff, 900),
        evidence: urls.has(key) ? 'observed' : 'cited'
      };
      accepted.push(entry);
      seen.add(key);
      if (accepted.length === 7) break;
    } catch {
      warnings.push('Omitted an invalid or incomplete citation.');
    }
  }
  must(
    accepted.length,
    'No usable player or reference pages were returned. Try a wider search. Your last report was kept.'
  );
  if (!urls.size)
    warnings.push('The CLI reported web activity without a URL list. Open the cited pages to check them.');
  if (!accepted.some(r => r.stage !== 'reference'))
    warnings.push('Only reference material was located. Player setups were not confirmed.');
  const proposals = {};
  must(
    result.changes && typeof result.changes === 'object' && !Array.isArray(result.changes),
    'Missing change proposal.'
  );
  for (const [k, v] of Object.entries(result.changes)) {
    must(fields.includes(k), 'Codex proposed changing a protected field.');
    const next = text(v, 12000, true);
    if (next && next !== build[k]) proposals[k] = next;
  }
  if (warnings.some(w => w.startsWith('Omitted')))
    warnings.push('Review the remaining evidence before adopting any suggestion.');
  return {
    answer: text(result.answer, 16000),
    checks: [...new Set([...warnings, ...result.checks.map(c => text(c, 1600))])],
    sources: accepted,
    changes: proposals,
    searches
  };
}
