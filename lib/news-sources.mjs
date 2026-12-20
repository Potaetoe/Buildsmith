import { game, statuses } from './news-schema.mjs';
import { optionalText, text, validDate } from './news-fields.mjs';
import { postKey } from './patch-index.mjs';
import { must } from './research-fields.mjs';
import { publicLink, linkKey } from './source-links.mjs';

const sourceKey = link => postKey(link) || linkKey(link);

/** Check the normalized source classification after attribution and date validation. */
export const official = source => source.status === 'live' || source.status === 'upcoming';

function officialPage(link) {
  const url = new URL(link);
  if (
    /^(?:www\.)?pathofexile2\.com$/.test(url.hostname) &&
    /^\/(?:[a-z]{2}\/)?community\/post\/\d+\/?$/i.test(url.pathname)
  )
    return true;
  return (
    /^(?:www\.)?pathofexile2?\.com$/.test(url.hostname) &&
    /^\/(?:forum\/view-thread\/\d+|(?:news|patch-notes|announcements)\/[^/]+)\/?$/i.test(url.pathname)
  );
}

function sourceFrom(source, urls, today, warn) {
  must(source?.game === game && statuses.includes(source.status), 'Wrong game or status.');
  const link = publicLink(source.link);
  const key = sourceKey(link);
  must(!urls.size || urls.has(key), 'Missing search record.');
  const published = text(source.published, 10);
  must(published === 'unknown' || validDate(published, today), 'Invalid date.');
  const author = text(source.author, 100),
    title = text(source.title, 240);
  must(!/\b(?:path of exile|poe)\s*(?:1|i)\b/i.test(title), 'Wrong game.');
  let status = source.status;
  if (
    official(source) &&
    (!officialPage(link) || author !== 'Grinding Gear Games' || published === 'unknown')
  ) {
    status = 'theory';
    warn(
      'Treat “' +
        title +
        '” as unconfirmed. Its attribution, page or date could not establish an official change.'
    );
  }
  return {
    key,
    source: {
      title,
      author,
      link,
      published,
      patch: text(source.patch, 80),
      status,
      evidence: urls.has(key) ? 'observed' : 'cited',
      summary: optionalText(source.summary, 2500),
      supersededBy: optionalText(source.supersededBy, 240)
    }
  };
}

/** Maintain a map from the model's citation positions to the accepted pages of this search only. */
export function collectSources(trace, today, warn) {
  const urls = new Set([...trace.urls].map(url => postKey(url) || url));
  const sources = [],
    seen = new Map(),
    index = new Map();
  const raw = Array.isArray(trace.result.sources) ? trace.result.sources : [];
  for (const [position, candidate] of raw.entries()) {
    try {
      const { key, source } = sourceFrom(candidate, urls, today, warn);
      if (!seen.has(key)) {
        seen.set(key, sources.length);
        sources.push(source);
      }
      index.set(position, seen.get(key));
    } catch {
      warn('Coverage is incomplete. Some pages had invalid metadata or were missing from the search record.');
    }
  }
  must(sources.length, 'No usable PoE2 pages were returned. Your previous news report is unchanged.');
  if (!urls.size)
    warn('Codex reported web searches without a URL list. Open the cited pages to verify the claims.');
  return { sources, index };
}

/** Map references after filtering and deduplication without promoting a missing index. */
export function citationIds(raw, index) {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map(i => index.get(i)).filter(Number.isInteger))];
}

/** Add same-league history for display without changing the evidence available for new claims. */
export function withCachedPages(current, previous, league) {
  if (previous?.league !== league || league === 'unknown' || !Array.isArray(previous.sources)) return current;
  const seen = new Set(current.map(source => sourceKey(source.link)));
  const pages = [...current];
  for (const source of previous.sources) {
    if (!official(source)) continue;
    const key = sourceKey(source.link);
    if (seen.has(key)) continue;
    seen.add(key);
    pages.push({ ...source, cached: true });
  }
  return pages;
}
