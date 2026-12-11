import { finishVerification } from '../lib/flow.js';

export default async function handler(req, res) {
  try {
    const result = await finishVerification(req);
    if (result.cookie) res.setHeader('Set-Cookie', result.cookie);
    res.statusCode = result.status;
    res.setHeader('Location', result.location);
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.end();
  } catch (error) {
    console.error('[api/callback]', error);
    res.statusCode = 302;
    res.setHeader('Location', '/callback.html?status=error');
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.end();
  }
}
