import { must, text } from './research-fields.mjs';

/** Validate an external source link before storing it with a build. */
export function publicLink(value) {
  let u;
  try {
    u = new URL(text(value, 2048));
  } catch {
    throw new Error('Research needs a valid source URL.');
  }
  must(
    u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname) &&
      !/(?:^|\.)(?:localhost|local|internal|lan|invalid|test|home|example|onion)$/i.test(u.hostname) &&
      !/(^|\.)example\.(com|org|net)$/i.test(u.hostname) &&
      (u.pathname !== '/' || u.search.length > 2),
    'Research links must point to a specific public HTTPS page.'
  );
  for (const k of [...u.searchParams.keys()]) {
    if (/^(utm_.*|fbclid|gclid|ref_src)$/i.test(k)) u.searchParams.delete(k);
    if (/^(token|access_token|password|key|api_key|auth|signature)$/i.test(k))
      throw new Error('Source URLs cannot include credentials.');
  }
  return u.href;
}
export function linkKey(link) {
  const u = new URL(publicLink(link));
  u.hash = '';
  u.searchParams.sort();
  u.hostname = u.hostname.replace(/^www\./, '');
  if (u.hostname === 'mobalytics.gg') u.searchParams.delete('weaponSet');
  u.pathname = u.pathname.replace(/\/+$/, '');
  return u.href;
}
