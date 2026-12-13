import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPresence,
  buildIdentify,
  buildVoiceState,
  GATEWAY_INTENTS,
  PRESENCE_ACTIVITY,
  PRESENCE_STATE
} from '../lib/presence.js';

test('el estado del bot es online con la actividad y el texto pedidos', () => {
  const presence = buildPresence();

  assert.equal(presence.status, 'online');
  assert.equal(presence.activities[0].type, 0);
  assert.equal(presence.activities[0].name, PRESENCE_ACTIVITY);
  assert.equal(presence.activities[0].state, PRESENCE_STATE);
  assert.equal(presence.activities[0].assets, undefined);
  assert.doesNotMatch(JSON.stringify(presence), /vscode/i);

  const custom = presence.activities.find((activity) => activity.type === 4);
  assert.equal(custom.state, PRESENCE_STATE);
});

test('identify incluye el token, los intents de guilds y mensajes y el estado inicial', () => {
  const identify = buildIdentify('token-de-prueba');

  assert.equal(identify.op, 2);
  assert.equal(identify.d.token, 'token-de-prueba');
  assert.equal(identify.d.intents, 513);
  assert.equal(identify.d.intents, GATEWAY_INTENTS);
  assert.equal(identify.d.presence.status, 'online');
  assert.equal(identify.d.presence.activities[0].name, 'Codnig');
});

test('el voice state apunta al canal de voz configurado', () => {
  const voice = buildVoiceState('guild1', 'voice1');

  assert.equal(voice.op, 4);
  assert.equal(voice.d.guild_id, 'guild1');
  assert.equal(voice.d.channel_id, 'voice1');
  assert.equal(voice.d.self_mute, true);
  assert.equal(voice.d.self_deaf, true);
});
