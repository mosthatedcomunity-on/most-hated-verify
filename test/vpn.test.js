import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeIp,
  isPrivateIp,
  classifyIplogs,
  classifyProxycheck,
  classifyIpApi
} from '../lib/vpn.js';

test('normaliza IPv4 mapeada en IPv6', () => {
  assert.equal(normalizeIp('::ffff:1.2.3.4'), '1.2.3.4');
  assert.equal(normalizeIp('[2001:db8::1]:443'), '2001:db8::1');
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

test('clasifica ip-api', () => {
  const result = classifyIpApi({
    status: 'success',
    proxy: true,
    countryCode: 'DE',
    isp: 'Hosting GmbH'
  });
  assert.equal(result.vpn, true);
  assert.equal(result.country, 'DE');
});
