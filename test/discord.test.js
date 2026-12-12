import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIpPayload } from '../lib/discord.js';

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
