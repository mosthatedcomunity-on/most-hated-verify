import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeIp,
  isPrivateIp,
  classifyIplogs,
  classifyProxycheck,
  classifyIpApi,
  classifyIpapiIs,
  combineChecks,
  looksLikeVpnProvider,
  looksLikeHostingProvider
} from '../lib/vpn.js';
import { isPublicIpv4 } from '../lib/ip.js';

test('normaliza IPv4 mapeada en IPv6', () => {
  assert.equal(normalizeIp('::ffff:1.2.3.4'), '1.2.3.4');
  assert.equal(normalizeIp('[2001:db8::1]:443'), '2001:db8::1');
  assert.equal(normalizeIp('2002:c000:0204::1'), '192.0.2.4');
  assert.equal(normalizeIp('64:ff9b::5.6.7.8'), '5.6.7.8');
});

test('acepta solo IPv4 publicas del cliente', () => {
  assert.equal(isPublicIpv4('8.8.8.8'), true);
  assert.equal(isPublicIpv4('::ffff:1.2.3.4'), true);
  assert.equal(isPublicIpv4('192.168.1.10'), false);
  assert.equal(isPublicIpv4('127.0.0.1'), false);
  assert.equal(isPublicIpv4('2601:58a:8505:7ad0::1'), false);
});

test('detecta rangos privados', () => {
  for (const ip of ['127.0.0.1', '10.0.0.1', '192.168.1.1', '172.16.0.1', '::1', 'unknown']) {
    assert.equal(isPrivateIp(ip), true, ip);
  }
  assert.equal(isPrivateIp('8.8.8.8'), false);
});

test('clasifica iplogs limpio', () => {
  const result = classifyIplogs({
    score: 0.1,
    verdict: 'clean',
    is_vpn: false,
    is_proxy: false,
    is_tor: false,
    ip_info: { country_code: 'ES', isp: 'Movistar' }
  });
  assert.equal(result.vpn, false);
  assert.equal(result.country, 'ES');
});

test('clasifica iplogs VPN', () => {
  const result = classifyIplogs({
    score: 0.9,
    verdict: 'vpn',
    is_vpn: true,
    ip_info: { country_code: 'NL', isp: 'VPN Provider' }
  });
  assert.equal(result.vpn, true);
  assert.equal(result.country, 'NL');
});

test('clasifica proxycheck', () => {
  const result = classifyProxycheck({
    status: 'ok',
    '1.2.3.4': { proxy: 'yes', type: 'VPN', isocode: 'US', provider: 'Proxy Inc' }
  }, '1.2.3.4');
  assert.equal(result.vpn, true);
  assert.equal(result.country, 'US');
});

test('clasifica ip-api y extrae la ubicacion aproximada', () => {
  const result = classifyIpApi({
    status: 'success',
    proxy: true,
    countryCode: 'DE',
    isp: 'Hosting GmbH',
    city: 'Berlin',
    regionName: 'Berlin',
    lat: 52.52437,
    lon: 13.41053
  });
  assert.equal(result.vpn, true);
  assert.equal(result.country, 'DE');
  assert.equal(result.city, 'Berlin');
  assert.equal(result.region, 'Berlin');
  assert.equal(result.lat, 52.52437);
  assert.equal(result.lon, 13.41053);
});

test('clasifica ipapi.is y extrae la ubicacion aproximada', () => {
  const result = classifyIpapiIs({
    ip: '1.2.3.4',
    is_vpn: true,
    country_code: 'NL',
    company: 'VPN Provider',
    city: 'Amsterdam',
    region: 'North Holland',
    lat: 52.3676,
    lon: 4.9041
  });
  assert.equal(result.vpn, true);
  assert.equal(result.country, 'NL');
  assert.equal(result.city, 'Amsterdam');
  assert.equal(result.region, 'North Holland');
  assert.equal(result.lat, 52.3676);
  assert.equal(result.lon, 4.9041);
});

test('combina proveedores y bloquea si uno detecta VPN', () => {
  const result = combineChecks([
    { source: 'iplogs', vpn: false, country: 'ES', isp: 'Movistar', score: 0.05, hosting: false },
    { source: 'proxycheck', vpn: true, country: 'ES', isp: 'VPN Provider', score: 80, hosting: false }
  ], '1.2.3.4');

  assert.equal(result.vpn, true);
  assert.equal(result.verdict, 'vpn');
  assert.equal(result.ip, '1.2.3.4');
  assert.equal(result.score, 100);
});

test('bloquea hosting cuando hay consenso de proveedores', () => {
  const result = combineChecks([
    { source: 'ip-api', vpn: false, country: 'US', isp: 'DataCamp Limited', score: null, hosting: true },
    { source: 'iplogs', vpn: false, country: 'US', isp: 'DataCamp Limited', score: 0.1, hosting: true }
  ]);

  assert.equal(result.vpn, true);
  assert.equal(result.reasons.length > 0, true);
});

test('no bloquea una IP residencial limpia y conserva su ubicacion', () => {
  const result = combineChecks([
    {
      source: 'ip-api',
      vpn: false,
      country: 'ES',
      isp: 'Movistar',
      score: null,
      hosting: false,
      city: 'Madrid',
      region: 'Madrid',
      lat: 40.4168,
      lon: -3.7038
    },
    { source: 'proxycheck', vpn: false, country: 'ES', isp: 'Movistar', score: 0, hosting: false }
  ]);

  assert.equal(result.vpn, false);
  assert.equal(result.score, 0);
  assert.equal(result.city, 'Madrid');
  assert.equal(result.region, 'Madrid');
  assert.equal(result.lat, 40.4168);
  assert.equal(result.lon, -3.7038);
});

test('marca unknown si no hay proveedores', () => {
  const result = combineChecks([], '1.2.3.4');

  assert.equal(result.unknown, true);
  assert.equal(result.vpn, false);
  assert.equal(result.lat, null);
  assert.equal(result.lon, null);
});

test('detecta proveedores VPN y de hosting por nombre', () => {
  assert.equal(looksLikeVpnProvider('ProtonVPN CH2'), true);
  assert.equal(looksLikeVpnProvider('Movistar'), false);
  assert.equal(looksLikeHostingProvider('DataCamp Limited'), true);
  assert.equal(looksLikeHostingProvider('NextDNS, Inc.'), false);
});
