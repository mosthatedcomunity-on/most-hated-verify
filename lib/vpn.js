const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 500;
const cache = new Map();

function cacheGet(ip) {
  const hit = cache.get(ip);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(ip);
    return null;
  }
  return hit.value;
}

function cacheSet(ip, value) {
  if (cache.size >= CACHE_MAX) {
    const first = cache.keys().next().value;
    if (first) cache.delete(first);
  }
  cache.set(ip, { at: Date.now(), value });
}

export function normalizeIp(ip) {
  let value = String(ip || '').trim();
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    if (end > 0) value = value.slice(1, end);
  } else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(value)) {
    value = value.replace(/:\d+$/, '');
  }
  value = value.replace(/^::ffff:/i, '');
  if (value.includes('%')) value = value.split('%')[0];
  return value;
}

export function isPrivateIp(ip) {
  const value = normalizeIp(ip);
  if (!value || value === 'unknown') return true;
  if (value === '::1') return true;
  if (/^127\./.test(value)) return true;
  if (/^10\./.test(value)) return true;
  if (/^192\.168\./.test(value)) return true;
  if (/^169\.254\./.test(value)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(value)) return true;
  if (/^0\./.test(value)) return true;
  if (/^(fc|fd|fe80)/i.test(value)) return true;
  return false;
}

async function fetchJson(url, timeoutMs = 4500) {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'MostHatedVerify/1.0'
    },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('respuesta no JSON');
  }
}

export function classifyIplogs(data) {
  if (!data || typeof data !== 'object') return null;
  const hasSignal = typeof data.is_vpn === 'boolean'
    || typeof data.is_proxy === 'boolean'
    || typeof data.score === 'number';
  if (!hasSignal) return null;

  const verdict = String(data.verdict || '').toLowerCase();
  const score = typeof data.score === 'number' ? data.score : null;
  const info = data.ip_info || {};

  const vpn = Boolean(
    data.is_vpn
    || data.is_proxy
    || data.is_tor
    || data.is_relay
    || (score !== null && score >= 0.6)
    || /vpn|proxy|tor|relay|abuse|malicious/.test(verdict)
  );

  return {
    vpn,
    country: info.country_code || info.country || data.country || null,
    isp: info.isp || info.org || data.isp || null,
    score,
    source: 'iplogs',
    unknown: false,
    hosting: Boolean(info.is_datacenter || data.is_hosting),
    verdict: data.verdict || null
  };
}

export function classifyProxycheck(data, ip) {
  if (!data || typeof data !== 'object') return null;
  if (data.status && !['ok', 'warning'].includes(String(data.status).toLowerCase())) return null;

  const entry = data[ip] || Object.values(data).find((value) => (
    value && typeof value === 'object' && typeof value.proxy === 'string'
  ));
  if (!entry || typeof entry !== 'object') return null;

  const type = String(entry.type || '').toLowerCase();
  const vpn = String(entry.proxy || '').toLowerCase() === 'yes'
    || ['vpn', 'tor', 'proxy', 'compromised server', 'compromised'].includes(type);

  return {
    vpn,
    country: entry.isocode || entry.country || null,
    isp: entry.provider || entry.organisation || null,
    score: null,
    source: 'proxycheck',
    unknown: false,
    hosting: false,
    verdict: entry.type || null
  };
}

export function classifyIpApi(data) {
  if (!data || typeof data !== 'object' || data.status !== 'success') return null;
  return {
    vpn: data.proxy === true,
    country: data.countryCode || data.country || null,
    isp: data.isp || data.org || null,
    score: null,
    source: 'ip-api',
    unknown: false,
    hosting: data.hosting === true,
    verdict: null
  };
}

export async function checkIp(ip) {
  const value = normalizeIp(ip);

  if (isPrivateIp(value)) {
    return {
      vpn: false,
      country: null,
      isp: 'Red local',
      score: null,
      source: 'local',
      unknown: false,
      hosting: false,
      verdict: null
    };
  }

  const cached = cacheGet(value);
  if (cached) return cached;

  const errors = [];

  try {
    const data = await fetchJson(`https://iplogs.com/v1/check/${encodeURIComponent(value)}`);
    const result = classifyIplogs(data);
    if (result) {
      cacheSet(value, result);
      return result;
    }
    errors.push('iplogs: sin datos');
  } catch (error) {
    errors.push(`iplogs: ${error.message}`);
  }

  try {
    const data = await fetchJson(`https://proxycheck.io/v2/${encodeURIComponent(value)}?vpn=1&asn=1`);
    const result = classifyProxycheck(data, value);
    if (result) {
      cacheSet(value, result);
      return result;
    }
    errors.push('proxycheck: sin datos');
  } catch (error) {
    errors.push(`proxycheck: ${error.message}`);
  }

  try {
    const data = await fetchJson(`http://ip-api.com/json/${encodeURIComponent(value)}?fields=status,country,countryCode,proxy,hosting,isp,org`);
    const result = classifyIpApi(data);
    if (result) {
      cacheSet(value, result);
      return result;
    }
    errors.push('ip-api: sin datos');
  } catch (error) {
    errors.push(`ip-api: ${error.message}`);
  }

  const fallback = {
    vpn: false,
    country: null,
    isp: null,
    score: null,
    source: 'none',
    unknown: true,
    hosting: false,
    verdict: null,
    error: errors.join('; ')
  };
  cacheSet(value, fallback);
  return fallback;
}
