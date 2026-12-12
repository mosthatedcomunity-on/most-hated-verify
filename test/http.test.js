import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getClientIp,
  getClientIpCandidates,
  getHeader,
  parseCookies,
  makeCookie,
  getQuery
} from '../lib/http.js';

test('usa la primera IP de x-forwarded-for', () => {
  assert.equal(getClientIp({ headers: { 'x-forwarded-for': '1.2.3.4, 5.6.7.8' } }), '1.2.3.4');
});

test('prioriza cf-connecting-ip', () => {
  assert.equal(getClientIp({ headers: { 'cf-connecting-ip': '9.9.9.9', 'x-forwarded-for': '1.2.3.4' } }), '9.9.9.9');
});

test('quita el puerto de IPv4 y los corchetes de IPv6', () => {
  assert.equal(getClientIp({ headers: { 'x-real-ip': '1.2.3.4:5555' } }), '1.2.3.4');
  assert.equal(getClientIp({ headers: { 'x-real-ip': '[2001:db8::1]:443' } }), '2001:db8::1');
});

test('convierte IPv4 mapeada, 6to4 y NAT64 a IPv4', () => {
  assert.equal(getClientIp({ headers: { 'cf-connecting-ip': '::ffff:1.2.3.4' } }), '1.2.3.4');
  assert.equal(getClientIp({ headers: { 'cf-connecting-ip': '2002:c000:0204::1' } }), '192.0.2.4');
  assert.equal(getClientIp({ headers: { 'cf-connecting-ip': '64:ff9b::5.6.7.8' } }), '5.6.7.8');
});

test('lee el encabezado Forwarded', () => {
  assert.equal(getClientIp({ headers: { forwarded: 'for="[2001:db8::1]:443";proto=https' } }), '2001:db8::1');
});

test('devuelve todos los candidatos sin duplicados', () => {
  const candidates = getClientIpCandidates({
    headers: {
      'cf-connecting-ip': '1.2.3.4',
      'x-forwarded-for': '1.2.3.4, 5.6.7.8',
      'x-real-ip': '9.9.9.9'
    },
    socket: { remoteAddress: '10.0.0.5' }
  });

  assert.deepEqual(candidates, ['1.2.3.4', '9.9.9.9', '5.6.7.8', '10.0.0.5']);
});

test('lee encabezados personalizados y arrays', () => {
  assert.equal(getHeader({ headers: { 'x-client-ipv4': '1.2.3.4' } }, 'X-Client-IPv4'), '1.2.3.4');
  assert.equal(getHeader({ headers: { 'x-client-ipv4': ['1.2.3.4', '5.6.7.8'] } }, 'x-client-ipv4'), '1.2.3.4');
  assert.equal(getHeader({ headers: {} }, 'x-client-ipv4'), null);
});

test('parsea cookies', () => {
  const cookies = parseCookies({ headers: { cookie: 'a=1; mh_session=abc.def; vacia=' } });
  assert.equal(cookies.a, '1');
  assert.equal(cookies.mh_session, 'abc.def');
  assert.equal(cookies.vacia, '');
});

test('crea cookie segura', () => {
  const cookie = makeCookie('mh_session', 'abc.def', { maxAge: 900, secure: true });
  assert.match(cookie, /^mh_session=abc\.def/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /Max-Age=900/);
});

test('lee query string', () => {
  const query = getQuery({ url: '/api/callback?code=abc&state=xyz' });
  assert.equal(query.code, 'abc');
  assert.equal(query.state, 'xyz');
});
