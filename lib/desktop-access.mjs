import { randomBytes } from 'node:crypto';

/** Exchange the one-use launch URL for a window cookie before serving assets or API tokens. */
export function desktopAccess(port) {
  let ticket = '/desktop/' + randomBytes(32).toString('hex');
  const cookie = 'bs_' + port + '=' + randomBytes(32).toString('hex');
  return {
    path: ticket,
    allow(req, res, send) {
      if (ticket && req.method === 'GET' && req.url === ticket) {
        ticket = null;
        res.writeHead(303, {
          Location: '/',
          'Set-Cookie': cookie + '; Path=/; HttpOnly; SameSite=Strict',
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer'
        });
        res.end();
        return false;
      }
      if (req.headers.cookie?.split(/;\s*/).includes(cookie)) return true;
      send(403, { error: 'Use the Buildsmith desktop window.' });
      return false;
    }
  };
}
