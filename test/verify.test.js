import test from 'node:test';
import assert from 'node:assert/strict';
import { SESSION_COOKIE, startVerification } from '../lib/flow.js';
import { verifySession } from '../lib/session.js';

const SECRET = 'test-verify-secret';

function request(headers = {}, url = '/api/verify') {
  return {
    method: 'POST',
    url,
    headers: {
      host: 'localhost:3000',
      'x-forwarded-for': '2601:58a:8505:7ad0:691b:b2d5:a8de:93b0',
      ...headers
    },
    socket: { remoteAddress: '2601:58a:8505:7ad0:691b:b2d5:a8de:93b0' }
  };
}

function sessionFromCookie(cookie) {
  const raw = cookie.split(';')[0].slice(`${SESSION_COOKIE}=`.length);
  return verifySession(decodeURIComponent(raw), SECRET);
}

test.beforeEach(() => {
  process.env.TEST_MODE = '1';
  process.env.TEST_VPN = '0';
  process.env.TEST_IP = '';
  process.env.PUBLIC_BASE_URL = 'http://localhost:3000';
  process.env.SESSION_SECRET = SECRET;
});

test('usa la IPv4 publica que aporta el navegador aunque el servidor vea IPv6', async () => {
  const result = await startVerification(request({ 'x-client-ipv4': '1.2.3.4' }));
  const session = sessionFromCookie(result.cookie);

  assert.equal(result.body.ip, '1.2.3.4');
  assert.equal(session.ip, '1.2.3.4');
  assert.equal(session.serverIp, '2601:58a:8505:7ad0:691b:b2d5:a8de:93b0');
});

test('usa la IPv4 de la query si el proxy elimina el encabezado', async () => {
  const result = await startVerification(request({}, '/api/verify?ipv4=5.6.7.8'));
  assert.equal(result.body.ip, '5.6.7.8');
});

test('ignora una IPv4 privada enviada por el cliente', async () => {
  const result = await startVerification(request({ 'x-client-ipv4': '192.168.1.50' }));
  const session = sessionFromCookie(result.cookie);

  assert.equal(result.body.ip, '2601:58a:8505:7ad0:691b:b2d5:a8de:93b0');
  assert.equal(session.ip, session.serverIp);
});

test('TEST_IP tiene prioridad sobre la IPv4 del navegador', async () => {
  process.env.TEST_IP = '9.9.9.9';
  const result = await startVerification(request({ 'x-client-ipv4': '1.2.3.4' }));
  const session = sessionFromCookie(result.cookie);

  assert.equal(result.body.ip, '9.9.9.9');
  assert.equal(session.ip, '9.9.9.9');
});
