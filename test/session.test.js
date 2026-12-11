import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { signSession, verifySession } from '../lib/session.js';

test('firma y verifica una sesión', () => {
  const token = signSession({ ip: '1.2.3.4', nonce: 'abc' }, 'secreto', 900);
  const payload = verifySession(token, 'secreto');
  assert.equal(payload.ip, '1.2.3.4');
  assert.equal(payload.nonce, 'abc');
});

test('rechaza una firma con otro secreto', () => {
  const token = signSession({ ip: '1.2.3.4' }, 'secreto', 900);
  assert.equal(verifySession(token, 'otro'), null);
});

test('rechaza datos manipulados', () => {
  const token = signSession({ ip: '1.2.3.4' }, 'secreto', 900);
  const [data, signature] = token.split('.');
  const changed = `${data.slice(0, -1)}${data.endsWith('A') ? 'B' : 'A'}.${signature}`;
  assert.equal(verifySession(changed, 'secreto'), null);
});

test('rechaza una sesión caducada', () => {
  const data = Buffer.from(JSON.stringify({
    v: 1,
    iat: 1,
    exp: 2,
    ip: '1.2.3.4'
  })).toString('base64url');
  const signature = crypto.createHmac('sha256', 'secreto').update(data).digest('base64url');
  assert.equal(verifySession(`${data}.${signature}`, 'secreto'), null);
});
