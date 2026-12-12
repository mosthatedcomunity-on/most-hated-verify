import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFinalPayload, buildIpPayload } from '../lib/discord.js';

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

test('un bloqueo VPN en la IPv6 muestra la IP adicional', () => {
  const payload = buildIpPayload(
    {
      ...cleanResult,
      vpn: true,
      verdict: 'vpn',
      extraIp: '2601:58a:8505:7ad0:691b:b2d5:a8de:93b0',
      status: 'vpn'
    },
    { id: 'user1', username: 'gabo_pvs' }
  );

  const field = payload.embeds[0].fields.find((item) => item.name === 'IP adicional (IPv6)');
  assert.equal(field.value, '||2601:58a:8505:7ad0:691b:b2d5:a8de:93b0||');
  assert.equal(payload.embeds[0].title, 'VPN detectada');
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

test('el log final muestra la IPv6 solo cuando fue la causa del bloqueo', () => {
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
  const field = payload.embeds[0].fields.find((item) => item.name === 'IP adicional (IPv6)');
  assert.match(field.value, /^\|\|2601:/);
});
