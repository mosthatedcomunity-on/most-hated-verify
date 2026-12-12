import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { signSession } from '../lib/session.js';
import { finishVerification } from '../lib/flow.js';

const calls = {
  add: 0,
  role: 0,
  reactions: 0,
  dms: [],
  logs: [],
  edits: []
};

function resetCalls() {
  calls.add = 0;
  calls.role = 0;
  calls.reactions = 0;
  calls.dms = [];
  calls.logs = [];
  calls.edits = [];
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

function parseJson(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const method = req.method || 'GET';
  const bodyText = await readBody(req);
  const body = parseJson(bodyText);

  const json = (status, data) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.end(data === undefined ? '' : JSON.stringify(data));
  };
  const empty = (status = 204) => {
    res.statusCode = status;
    res.end();
  };

  if (method === 'POST' && url.pathname === '/oauth2/token') {
    return json(200, { access_token: 'user-access-token', token_type: 'Bearer', expires_in: 604800 });
  }

  if (method === 'GET' && url.pathname === '/users/@me') {
    return json(200, { id: 'user1', username: 'TestUser', global_name: 'Test User' });
  }

  if (method === 'GET' && url.pathname === '/channels/log1') {
    return json(200, { id: 'log1', name: 'logs', guild_id: 'guild1' });
  }

  if (method === 'PUT' && url.pathname === '/guilds/guild1/members/user1') {
    calls.add += 1;
    return empty();
  }

  if (method === 'PUT' && url.pathname === '/guilds/guild1/members/user1/roles/role1') {
    calls.role += 1;
    return empty();
  }

  if (method === 'POST' && url.pathname === '/users/@me/channels') {
    return json(200, { id: 'dm1' });
  }

  if (method === 'POST' && url.pathname === '/channels/dm1/messages') {
    calls.dms.push(body);
    return json(200, { id: 'dm-message' });
  }

  if (method === 'POST' && url.pathname === '/channels/log1/messages') {
    calls.logs.push(body);
    return json(200, { id: `log-message-${calls.logs.length}` });
  }

  if (method === 'PATCH' && url.pathname.startsWith('/channels/log1/messages/')) {
    calls.edits.push({ path: url.pathname, body });
    return json(200, { id: url.pathname.split('/').pop() });
  }

  if (method === 'PUT' && url.pathname.startsWith('/channels/log1/messages/') && url.pathname.includes('/reactions/')) {
    calls.reactions += 1;
    return empty();
  }

  return json(404, { message: `mock no implementado: ${method} ${url.pathname}` });
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();

process.env.DISCORD_API_BASE = `http://127.0.0.1:${port}`;
process.env.DISCORD_BOT_TOKEN = 'bot-token';
process.env.DISCORD_CLIENT_SECRET = 'client-secret';
process.env.DISCORD_CLIENT_ID = 'client-id';
process.env.DISCORD_ROLE_ID = 'role1';
process.env.DISCORD_LOG_CHANNEL_ID = 'log1';
process.env.DISCORD_GUILD_ID = 'guild1';
process.env.OAUTH_REDIRECT_URI = 'http://localhost/api/callback';
process.env.PUBLIC_BASE_URL = 'http://localhost';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.TEST_MODE = '0';
process.env.TEST_IP = '';

after(() => new Promise((resolve) => server.close(resolve)));

function requestWithSession({
  vpn,
  nonce,
  ip = '8.8.8.8',
  messageId = 'ip-log-1',
  city = 'Madrid',
  region = 'Madrid',
  country = 'ES',
  lat = 40.4168,
  lon = -3.7038
}) {
  const session = signSession({ ip, vpn, nonce, messageId, city, region, country, lat, lon }, 'test-session-secret');
  return {
    method: 'GET',
    url: `/api/callback?code=code1&state=${nonce}`,
    headers: {
      host: 'localhost',
      cookie: `mh_session=${session}`,
      'x-forwarded-for': ip
    }
  };
}

test('callback limpio: registra la IP con mención, añade al servidor, da el rol y manda el DM', async () => {
  resetCalls();
  const result = await finishVerification(requestWithSession({
    vpn: false,
    nonce: 'state-clean',
    messageId: null
  }));

  assert.equal(result.status, 302);
  assert.equal(result.location, '/callback.html?status=success');
  assert.match(result.cookie, /Max-Age=0/);
  assert.equal(calls.add, 1);
  assert.equal(calls.role, 1);
  assert.equal(calls.dms.length, 1);
  assert.equal(calls.dms[0].content, 'Te has verificado correctamente. Ya tienes acceso al servidor.');
  assert.equal(calls.logs.length, 2);
  assert.match(calls.logs[0].content, /^<@user1> \(@TestUser\) · IP \(IPv4\): \|\|8\.8\.8\.8\|\| · Verificado$/);
  assert.equal(calls.logs[0].embeds[0].title, 'Nueva IP registrada');
  assert.equal(calls.logs[0].embeds[0].fields[0].value, '<@user1> (@TestUser)');
  assert.equal(
    calls.logs[0].embeds[0].fields.find((field) => field.name === 'Ubicación aproximada').value,
    'Madrid, ES'
  );
  assert.match(calls.logs[0].embeds[0].image.url, /^https:\/\/static-maps\.yandex\.ru\//);
  assert.match(calls.logs[1].content, /Rol asignado/);
  assert.equal(calls.logs[1].embeds[0].title, 'Verificación completada');
  assert.equal(calls.edits.length, 0);
});

test('callback limpio con un log previo: actualiza el mensaje existente con la mención', async () => {
  resetCalls();
  const result = await finishVerification(requestWithSession({ vpn: false, nonce: 'state-edit' }));

  assert.equal(result.location, '/callback.html?status=success');
  assert.equal(calls.logs.length, 1);
  assert.match(calls.logs[0].content, /Rol asignado/);
  assert.equal(calls.edits.length, 1);
  assert.match(calls.edits[0].body.content, /^<@user1> \(@TestUser\) · IP \(IPv4\): \|\|8\.8\.8\.8\|\| · Verificado$/);
  assert.equal(calls.edits[0].body.embeds[0].fields[0].value, '<@user1> (@TestUser)');
});

test('callback con VPN: añade y manda DM, pero NO da el rol', async () => {
  resetCalls();
  const result = await finishVerification(requestWithSession({ vpn: true, nonce: 'state-vpn' }));

  assert.equal(result.location, '/callback.html?status=vpn');
  assert.equal(calls.add, 1);
  assert.equal(calls.role, 0);
  assert.equal(calls.dms.length, 1);
  assert.equal(calls.dms[0].content, 'No se pudo completar la verificación porque se detectó una VPN o proxy. Desactívalo y vuelve a intentarlo.');
  assert.match(calls.logs[0].content, /VPN detectada/);
  assert.equal(calls.logs[0].embeds[0].title, 'Verificación bloqueada');
  assert.equal(calls.edits.length, 1);
  assert.match(calls.edits[0].body.content, /^<@user1> \(@TestUser\) · IP \(IPv4\): \|\|8\.8\.8\.8\|\| · Bloqueado por VPN$/);
  assert.equal(calls.edits[0].body.embeds[0].title, 'VPN detectada');
});

test('state inválido: no llama a Discord y devuelve error', async () => {
  resetCalls();
  const session = signSession({ ip: '8.8.8.8', vpn: false, nonce: 'good' }, 'test-session-secret');
  const result = await finishVerification({
    method: 'GET',
    url: '/api/callback?code=code1&state=bad',
    headers: {
      host: 'localhost',
      cookie: `mh_session=${session}`,
      'x-forwarded-for': '8.8.8.8'
    }
  });

  assert.equal(result.location, '/callback.html?status=error');
  assert.equal(calls.add, 0);
  assert.equal(calls.role, 0);
  assert.equal(calls.edits.length, 0);
});
