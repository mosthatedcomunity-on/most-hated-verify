export function getClientIp(req) {
  const headers = req?.headers || {};
  const forwarded = headers['x-forwarded-for'];
  const raw = headers['cf-connecting-ip']
    || headers['x-real-ip']
    || (Array.isArray(forwarded) ? forwarded[0] : forwarded)
    || req?.socket?.remoteAddress
    || '';

  let ip = String(raw).split(',')[0].trim();
  if (!ip) return 'unknown';

  if (ip.startsWith('[')) {
    const end = ip.indexOf(']');
    if (end > 0) ip = ip.slice(1, end);
  } else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(ip)) {
    ip = ip.replace(/:\d+$/, '');
  }

  ip = ip.replace(/^::ffff:/i, '');
  if (ip.includes('%')) ip = ip.split('%')[0];
  return ip || 'unknown';
}

export function parseCookies(req) {
  const header = req?.headers?.cookie;
  if (!header) return {};

  const cookies = {};
  for (const part of String(header).split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
  }
  return cookies;
}

export function makeCookie(name, value, options = {}) {
  const parts = [`${name}=${value}`];
  parts.push(`Path=${options.path || '/'}`);
  parts.push('HttpOnly');
  parts.push('SameSite=Lax');

  if (typeof options.maxAge === 'number') parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAge))}`);
  if (options.secure) parts.push('Secure');

  return parts.join('; ');
}

export function getQuery(req) {
  if (req?.query && typeof req.query === 'object') return req.query;
  const url = new URL(req?.url || '/', 'http://localhost');
  return Object.fromEntries(url.searchParams.entries());
}

export function sendJson(res, status, body, extraHeaders = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  for (const [name, value] of Object.entries(extraHeaders)) {
    if (value !== undefined && value !== null) res.setHeader(name, value);
  }
  res.end(JSON.stringify(body));
}

export function sendRedirect(res, location, extraHeaders = {}) {
  res.statusCode = 302;
  res.setHeader('Location', location);
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  for (const [name, value] of Object.entries(extraHeaders)) {
    if (value !== undefined && value !== null) res.setHeader(name, value);
  }
  res.end();
}

export function truncate(value, max = 1024) {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
