import crypto from 'node:crypto';

const VERSION = 1;

function b64url(value) {
  return Buffer.from(value).toString('base64url');
}

function sign(data, secret) {
  return crypto.createHmac('sha256', secret).update(data).digest('base64url');
}

export function signSession(payload, secret, ttlSeconds = 900) {
  if (!secret) throw new Error('SESSION_SECRET is required');
  if (!payload || typeof payload !== 'object') throw new Error('payload is required');

  const now = Math.floor(Date.now() / 1000);
  const body = {
    v: VERSION,
    iat: now,
    exp: now + Math.max(60, Number(ttlSeconds) || 900),
    ...payload
  };
  const data = b64url(JSON.stringify(body));
  return `${data}.${sign(data, secret)}`;
}

export function verifySession(token, secret) {
  if (!token || !secret) return null;

  const parts = String(token).split('.');
  if (parts.length !== 2) return null;
  const [data, signature] = parts;

  const expected = sign(data, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (payload.v !== VERSION) return null;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}
