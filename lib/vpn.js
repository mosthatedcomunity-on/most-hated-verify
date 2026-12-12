import { normalizeIp, isPrivateIp, isIpv4 } from './ip.js';

export { normalizeIp, isPrivateIp };

const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 500;
const cache = new Map();

const VPN_PROVIDER_RE = /\b(vpn|virtual private|proxy|tor|relay|mullvad|nordvpn|nord vpn|surfshark|expressvpn|express vpn|cyberghost|ipvanish|windscribe|tunnelbear|protonvpn|proton ag|hidemyass|hide\.me|perfect privacy|airvpn|ivacy|purevpn|vyprvpn|zoogvpn|atlas vpn|ovpn|openvpn|wireguard|shadowsocks|socks5|private internet access|pia vpn)\b/i;
const HOSTING_PROVIDER_RE = /\b(datacamp|cdn77|m247|leaseweb|ovh|hetzner|digitalocean|digital ocean|linode|vultr|contabo|choopa|quadranet|psychz|frantech|buyvm|colocrossing|wholesale internet|hostinger|hostwinds|ionos|server|hosting|datacenter|data center|colocation|cloudflare|fastly|akamai|amazon|aws|google cloud|azure|oracle cloud|alibaba cloud)\b/i;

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

export function looksLikeVpnProvider(value) {
  return VPN_PROVIDER_RE.test(String(value || ''));
}

export function looksLikeHostingProvider(value) {
  return HOSTING_PROVIDER_RE.test(String(value || ''));
}

function providerText(result) {
  return [result?.isp, result?.org, result?.asn, result?.verdict].filter(Boolean).join(' ');
}

function normalizeScore(score) {
  if (typeof score !== 'number' || !Number.isFinite(score) || score < 0) return null;
  if (score <= 1) return Math.round(score * 100);
  if (score <= 100) return Math.round(score);
  return null;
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
    org: info.org || null,
    asn: info.asn || null,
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
  const risk = typeof entry.risk === 'number' ? entry.risk : null;
  const vpn = String(entry.proxy || '').toLowerCase() === 'yes'
    || ['vpn', 'tor', 'proxy', 'compromised server', 'compromised'].includes(type);

  return {
    vpn,
    country: entry.isocode || entry.country || null,
    isp: entry.provider || entry.organisation || null,
    org: entry.organisation || null,
    asn: entry.asn || null,
    score: risk,
    source: 'proxycheck',
    unknown: false,
    hosting: type === 'hosting' || entry.hosting === true,
    verdict: entry.type || null
  };
}

function coordinates(lat, lon) {
  if (lat === null || lat === undefined || lon === null || lon === undefined) {
    return { lat: null, lon: null };
  }

  const latitude = Number(lat);
  const longitude = Number(lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { lat: null, lon: null };
  }
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    return { lat: null, lon: null };
  }
  return { lat: latitude, lon: longitude };
}

export function classifyIpApi(data) {
  if (!data || typeof data !== 'object' || data.status !== 'success') return null;
  const { lat, lon } = coordinates(data.lat, data.lon);

  return {
    vpn: data.proxy === true,
    country: data.countryCode || data.country || null,
    isp: data.isp || data.org || null,
    org: data.org || null,
    asn: data.as || null,
    score: null,
    source: 'ip-api',
    unknown: false,
    hosting: data.hosting === true,
    verdict: null,
    city: data.city || null,
    region: data.regionName || data.region || null,
    lat,
    lon
  };
}

export function classifyIpapiIs(data) {
  if (!data || typeof data !== 'object' || data.error) return null;
  if (!data.ip && !data.country && !data.asn && !data.company) return null;

  const vpn = Boolean(
    data.is_vpn
    || data.is_proxy
    || data.is_tor
    || data.is_relay
    || data.is_abuser
  );
  const { lat, lon } = coordinates(data.lat, data.lon);

  return {
    vpn,
    country: data.country_code || data.country || null,
    isp: data.company || data.asn || null,
    org: data.asn || null,
    asn: data.asn || null,
    score: null,
    source: 'ipapi.is',
    unknown: false,
    hosting: data.is_datacenter === true,
    verdict: data.type || null,
    city: data.city || null,
    region: data.region || null,
    lat,
    lon
  };
}

/**
 * Combina las respuestas de varios proveedores. Si cualquiera marca la IP
 * como VPN/proxy/TOR se bloquea. Tambien bloquea IPs de hosting cuando hay
 * consenso entre proveedores y el nombre del ISP es de un datacenter conocido.
 */
export function combineChecks(results, ip = '') {
  const valid = (Array.isArray(results) ? results : []).filter(Boolean);

  if (!valid.length) {
    return {
      ip,
      vpn: false,
      country: null,
      isp: null,
      score: null,
      source: 'none',
      unknown: true,
      hosting: false,
      verdict: null,
      reasons: [],
      providers: [],
      city: null,
      region: null,
      lat: null,
      lon: null
    };
  }

  const reasons = [];
  const explicit = valid.some((result) => result.vpn === true);
  const providerVpn = valid.some((result) => looksLikeVpnProvider(providerText(result)));
  const hostingVotes = valid.filter((result) => result.hosting).length;
  const hostingProvider = valid.some((result) => looksLikeHostingProvider(providerText(result)));

  let risk = 0;
  for (const result of valid) {
    const score = normalizeScore(result.score);
    if (score !== null) risk = Math.max(risk, score);
  }

  if (explicit) {
    risk = Math.max(risk, 100);
    reasons.push('Un proveedor marco la IP como VPN, proxy o TOR.');
  }
  if (providerVpn) {
    risk = Math.max(risk, 95);
    reasons.push('El proveedor de la IP es una VPN conocida.');
  }
  if (hostingVotes >= 2 && hostingProvider) {
    risk = Math.max(risk, 85);
    reasons.push('La IP pertenece a un hosting o datacenter.');
  } else if (hostingVotes > 0) {
    risk = Math.max(risk, 40);
  }

  const vpn = explicit || providerVpn || (hostingVotes >= 2 && hostingProvider) || risk >= 85;

  const bySource = (name) => valid.find((result) => result.source === name);
  const country = valid.find((result) => result.country)?.country || null;
  const isp = bySource('ip-api')?.isp
    || bySource('proxycheck')?.isp
    || bySource('ipapi.is')?.isp
    || bySource('iplogs')?.isp
    || null;

  // La geolocalizacion se usa solo para el mapa aproximado del log.
  const geoSource = bySource('ip-api') || bySource('ipapi.is') || null;
  const city = geoSource?.city || null;
  const region = geoSource?.region || null;
  const { lat, lon } = coordinates(geoSource?.lat, geoSource?.lon);

  return {
    ip,
    vpn,
    country,
    isp,
    score: risk,
    source: valid.length > 1 ? 'multiple' : valid[0].source,
    unknown: false,
    hosting: hostingVotes > 0,
    verdict: vpn ? 'vpn' : 'clean',
    reasons,
    providers: valid.map((result) => result.source),
    city,
    region,
    lat,
    lon
  };
}

export async function checkIp(ip) {
  const value = normalizeIp(ip);

  if (isPrivateIp(value)) {
    return {
      ip: value,
      vpn: false,
      country: null,
      isp: 'Red local',
      score: null,
      source: 'local',
      unknown: false,
      hosting: false,
      verdict: 'private',
      reasons: ['IP privada o local'],
      providers: [],
      city: null,
      region: null,
      lat: null,
      lon: null
    };
  }

  const cached = cacheGet(value);
  if (cached) return cached;

  const targets = [
    ['iplogs', `https://iplogs.com/v1/check/${encodeURIComponent(value)}`, classifyIplogs],
    ['proxycheck', `https://proxycheck.io/v2/${encodeURIComponent(value)}?vpn=1&asn=1&risk=1`, (data) => classifyProxycheck(data, value)],
    ['ip-api', `http://ip-api.com/json/${encodeURIComponent(value)}?fields=status,country,countryCode,proxy,hosting,isp,org,as,lat,lon,city,regionName`, classifyIpApi],
    ['ipapi.is', `https://ipapi.is/json/?q=${encodeURIComponent(value)}`, classifyIpapiIs]
  ];

  const errors = [];
  const settled = await Promise.allSettled(targets.map(async ([name, url, classify]) => {
    try {
      const data = await fetchJson(url);
      const result = classify(data);
      if (!result) throw new Error('sin datos utiles');
      return result;
    } catch (error) {
      errors.push(`${name}: ${error.message}`);
      return null;
    }
  }));

  const results = settled
    .map((item) => (item.status === 'fulfilled' ? item.value : null))
    .filter(Boolean);

  const combined = combineChecks(results, value);
  if (!results.length) {
    combined.error = errors.join('; ');
  } else if (results.length < targets.length) {
    combined.warnings = errors;
  }

  if (results.length) cacheSet(value, combined);
  return combined;
}

export function isIpv4Address(ip) {
  return isIpv4(normalizeIp(ip));
}
