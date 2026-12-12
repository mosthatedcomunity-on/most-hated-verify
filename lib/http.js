import { normalizeIp } from './ip.js';

const IP_HEADERS = [
  'cf-connecting-ip',
  'true-client-ip',
  'x-real-ip',
  'x-client-ip',
  'x-forwarded-for',
  'forwarded'
];

function headerParts(value) {
  if (!value) return [];
  const text = Array.isArray(value) ? value.join(',') : String(value);
  return text.split(',').map((part) => part.trim()).filter(Boolean);
}

function forwardedIp(value) {
  const match = String(value || '').match(/for=(?:"?)([^;,\s"]+)/i);
  return match ? match[1] : value;
}

export function getClientIpCandidates(req) {
  const headers = req?.headers || {};
  const candidates = [];

  for (const name of IP_HEADERS) {
    for (const part of headerParts(headers[name])) {
      const ip = normalizeIp(name === 'forwarded' ? forwardedIp(part) : part);
      if (ip && ip !== 'unknown' && !candidates.includes(ip)) candidates.push(ip);
    }
  }

  const remote = normalizeIp(req?.socket?.remoteAddress || '');
  if (remote && remote !== 'unknown' && !candidates.includes(remote)) candidates.push(remote);

  return candidates;
}

export function getClientIp(req) {
  const headers = req?.headers || {};

  for (const name of IP_HEADERS) {
    const parts = headerParts(headers[name]);
    if (!parts.length) continue;

    const ip = normalizeIp(name === 'forwarded' ? forwardedIp(parts[0]) : parts[0]);
    if (ip && ip !== 'unknown') return ip;
  }

  const remote = normalizeIp(req?.socket?.remoteAddress || '');
  return remote || 'unknown';
}

export function getHeader(req, name) {
  const value = req?.headers?.[String(name || '').toLowerCase()];
  if (Array.isArray(value)) return value[0] || null;
  return value ?? null;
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
