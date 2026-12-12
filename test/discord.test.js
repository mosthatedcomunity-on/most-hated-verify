import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFinalPayload, buildIpPayload, buildMapUrl } from '../lib/discord.js';

const cleanResult = {
  ip: '8.8.8.8',
  vpn: false,
  country: 'ES',
  isp: 'Test ISP',
  score: 0,
  source: 'test',
  unknown: false,
  hosting: false,
  verdict: 'clean',
  status: 'started'
};

test('el log de IP usa un embed neutro y morado', () => {
  const payload = buildIpPayload(cleanResult);

  assert.equal(payload.content, 'IP (IPv4): ||8.8.8.8|| · Verificación iniciada');
  assert.equal(payload.embeds.length, 1);
  assert.equal(payload.embeds[0].title, 'Nueva IP registrada');
  assert.equal(payload.embeds[0].color, 0x9b4dff);
  assert.equal(payload.embeds[0].fields.find((field) => field.name.startsWith('IP')).value, '||8.8.8.8||');
  assert.doesNotMatch(JSON.stringify(payload), /blacklist/i);
});

test('el log de una VPN se marca en rojo', () => {
  const payload = buildIpPayload({ ...cleanResult, vpn: true, verdict: 'vpn', status: 'vpn' });

  assert.equal(payload.embeds[0].title, 'VPN detectada');
  assert.equal(payload.embeds[0].color, 0xff1a3c);
  assert.match(payload.content, /Bloqueado por VPN/);
});

test('menciona al usuario y muestra su @username cuando ya se conoce su identidad', () => {
  const payload = buildIpPayload(
    { ...cleanResult, status: 'success' },
    { id: 'user1', username: 'gabo_pvs' }
  );

  assert.match(payload.content, /^<@user1> \(@gabo_pvs\) · IP \(IPv4\): \|\|8\.8\.8\.8\|\| · Verificado$/);
  assert.deepEqual(payload.allowed_mentions, { parse: [], users: ['user1'] });
  assert.equal(payload.embeds[0].fields[0].name, 'Usuario');
  assert.equal(payload.embeds[0].fields[0].value, '<@user1> (@gabo_pvs)');
});

test('un log limpio no muestra la IPv6 que ve el servidor', () => {
  const payload = buildIpPayload(
    {
      ...cleanResult,
      serverIp: '2601:58a:8505:7ad0:691b:b2d5:a8de:93b0',
      status: 'success'
    },
    { id: 'user1', username: 'gabo_pvs' }
  );

  assert.equal(payload.embeds[0].fields[1].name, 'IP (IPv4)');
  assert.equal(payload.embeds[0].fields[1].value, '||8.8.8.8||');
  assert.doesNotMatch(JSON.stringify(payload), /2601:/);
});

test('nunca muestra la IPv6 en el log, ni siquiera en un bloqueo VPN', () => {
  const payload = buildIpPayload(
    {
      ...cleanResult,
      vpn: true,
      verdict: 'vpn',
      serverIp: '2601:58a:8505:7ad0:691b:b2d5:a8de:93b0',
      extraIp: '2601:58a:8505:7ad0:691b:b2d5:a8de:93b0',
      status: 'vpn'
    },
    { id: 'user1', username: 'gabo_pvs' }
  );

  assert.equal(payload.embeds[0].fields[1].name, 'IP (IPv4)');
  assert.equal(payload.embeds[0].fields[1].value, '||8.8.8.8||');
  assert.doesNotMatch(JSON.stringify(payload), /2601:/);
  assert.equal(payload.embeds[0].title, 'VPN detectada');
});

test('si no hay IPv4, el log no expone la IPv6', () => {
  const payload = buildIpPayload({
    ...cleanResult,
    ip: '2601:58a:8505:7ad0:691b:b2d5:a8de:93b0',
    status: 'success'
  });

  assert.equal(payload.content, 'IP (IPv4): No disponible · Verificado');
  assert.equal(
    payload.embeds[0].fields.find((field) => field.name === 'IP (IPv4)').value,
    'No disponible'
  );
  assert.doesNotMatch(JSON.stringify(payload), /2601:/);
});

test('el log incluye un mapa aproximado cuando hay coordenadas', () => {
  const payload = buildIpPayload({
    ...cleanResult,
    city: 'Madrid',
    region: 'Madrid',
    country: 'ES',
    lat: 40.4168,
    lon: -3.7038,
    status: 'success'
  });

  const location = payload.embeds[0].fields.find((item) => item.name === 'Ubicación aproximada');
  assert.equal(location.value, 'Madrid, ES');
  assert.match(payload.embeds[0].image.url, /^https:\/\/static-maps\.yandex\.ru\/1\.x\/\?/);
  assert.match(payload.embeds[0].image.url, /ll=-3\.70380%2C40\.41680/);
  assert.match(payload.embeds[0].image.url, /pt=-3\.70380%2C40\.41680%2Cpm2rdm/);
});

test('sin coordenadas no se inventa un mapa', () => {
  const payload = buildIpPayload({ ...cleanResult, status: 'success' });
  assert.equal(payload.embeds[0].image, undefined);
  assert.equal(buildMapUrl({}), null);
  assert.equal(buildMapUrl({ lat: null, lon: null }), null);
  assert.equal(buildMapUrl({ lat: 999, lon: 0 }), null);
});

test('el log final usa la IPv4 y oculta la IPv6 del servidor si es limpio', () => {
  const payload = buildFinalPayload({
    user: { id: 'user1', username: 'gabo_pvs', global_name: 'gabo' },
    ip: '1.2.3.4',
    serverIp: '2601:58a:8505:7ad0:691b:b2d5:a8de:93b0',
    callbackIp: '2601:58a:8505:7ad0:691b:b2d5:a8de:93b0',
    vpn: false,
    roleGiven: true,
    dmSent: true
  });

  assert.equal(payload.embeds[0].fields[1].name, 'IP de inicio (IPv4)');
  assert.equal(payload.embeds[0].fields[1].value, '||1.2.3.4||');
  assert.doesNotMatch(JSON.stringify(payload), /2601:/);
});

test('el log final nunca muestra la IPv6 aunque haya bloqueo', () => {
  const payload = buildFinalPayload({
    user: { id: 'user1', username: 'gabo_pvs', global_name: 'gabo' },
    ip: '1.2.3.4',
    serverIp: '2601:58a:8505:7ad0:691b:b2d5:a8de:93b0',
    extraIp: '2601:58a:8505:7ad0:691b:b2d5:a8de:93b0',
    vpn: true,
    roleGiven: false,
    dmSent: true
  });

  assert.equal(payload.embeds[0].title, 'Verificación bloqueada');
  assert.equal(payload.embeds[0].fields[1].value, '||1.2.3.4||');
  assert.doesNotMatch(JSON.stringify(payload), /2601:/);
});

test('el log final incluye la ubicación y el mapa aproximado', () => {
  const payload = buildFinalPayload({
    user: { id: 'user1', username: 'gabo_pvs', global_name: 'gabo' },
    ip: '1.2.3.4',
    vpn: false,
    city: 'Bogotá',
    region: 'Bogotá D.C.',
    country: 'CO',
    lat: 4.711,
    lon: -74.0721,
    roleGiven: true,
    dmSent: true
  });

  const location = payload.embeds[0].fields.find((item) => item.name === 'Ubicación aproximada');
  assert.equal(location.value, 'Bogotá, Bogotá D.C., CO');
  assert.match(payload.embeds[0].image.url, /ll=-74\.07210%2C4\.71100/);
});
