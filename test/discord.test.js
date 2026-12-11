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
  verdict: 'clean'
};

test('el log de IP usa un embed neutro y morado', () => {
  const payload = buildIpPayload(cleanResult);

  assert.equal(payload.content, undefined);
  assert.equal(payload.embeds.length, 1);
  assert.equal(payload.embeds[0].title, 'Nueva IP registrada');
  assert.equal(payload.embeds[0].color, 0x9b4dff);
  assert.doesNotMatch(JSON.stringify(payload), /blacklist/i);
});

test('el log de una VPN se marca en rojo', () => {
  const payload = buildIpPayload({ ...cleanResult, vpn: true, verdict: 'vpn' });

  assert.equal(payload.embeds[0].title, 'VPN detectada');
  assert.equal(payload.embeds[0].color, 0xff1a3c);
});
