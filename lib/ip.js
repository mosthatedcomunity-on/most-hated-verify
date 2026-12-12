const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export function isIpv4(value) {
  const match = IPV4_RE.exec(String(value || '').trim());
  if (!match) return false;
  return match.slice(1).every((part) => Number(part) <= 255);
}

export function isIpv6(value) {
  const text = String(value || '').trim();
  if (!text.includes(':') || text.startsWith('::ffff:') || text.startsWith('::FFFF:')) return false;
  return /^[0-9a-fA-F:.]+$/.test(text) && text.split(':').length >= 3;
}

function hexPairToIpv4(first, second) {
  const a = Number.parseInt(first, 16);
  const b = Number.parseInt(second, 16);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
}

/**
 * Devuelve la representacion mas util de una IP para los logs.
 * Convierte IPv4 mapeada en IPv6, 6to4, NAT64 y IPv4-compatible a IPv4.
 */
export function normalizeIp(ip) {
  let value = String(ip || '').trim();
  if (!value) return '';

  value = value.replace(/^for=/i, '').replace(/^"|"$/g, '').trim();

  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    if (end > 0) value = value.slice(1, end);
  } else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(value)) {
    value = value.replace(/:\d+$/, '');
  }

  if (value.includes('%')) value = value.split('%')[0];

  const mapped = value.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (mapped && isIpv4(mapped[1])) return mapped[1];

  const mappedHex = value.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (mappedHex) {
    const ipv4 = hexPairToIpv4(mappedHex[1], mappedHex[2]);
    if (ipv4) return ipv4;
  }

  const sixToFour = value.match(/^2002:([0-9a-f]{1,4}):([0-9a-f]{1,4})(?::|$)/i);
  if (sixToFour) {
    const ipv4 = hexPairToIpv4(sixToFour[1], sixToFour[2]);
    if (ipv4) return ipv4;
  }

  const nat64 = value.match(/^64:ff9b::(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (nat64 && isIpv4(nat64[1])) return nat64[1];

  const compatible = value.match(/^::(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (compatible && isIpv4(compatible[1])) return compatible[1];

  return value;
}

export function ipVersion(ip) {
  const value = normalizeIp(ip);
  if (isIpv4(value)) return 4;
  if (isIpv6(value)) return 6;
  return 0;
}

export function isPublicIpv4(ip) {
  const value = normalizeIp(ip);
  return isIpv4(value) && !isPrivateIp(value);
}

export function isPrivateIp(ip) {
  const value = normalizeIp(ip);
  if (!value || value === 'unknown') return true;

  if (value === '::' || value === '::1') return true;

  if (isIpv4(value)) {
    const [a, b, c] = value.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 198 && b === 51 && c === 100) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    if (a >= 224) return true;
    return false;
  }

  if (/^(fc|fd|fe80|ff)/i.test(value)) return true;
  if (/^2001:db8/i.test(value)) return true;
  return false;
}
