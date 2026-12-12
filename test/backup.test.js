import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGuildBackup } from '../lib/backup.js';

test('el backup guarda la estructura del servidor sin mensajes', () => {
  const backup = buildGuildBackup({
    guild: { id: 'guild1', name: 'Most Hated', icon: 'icon1', features: ['COMMUNITY'] },
    roles: [{ id: 'role1', name: 'Member', permissions: '0', position: 1 }],
    channels: [{ id: 'channel1', name: 'general', type: 0, parent_id: null, permission_overwrites: [] }],
    emojis: [{ id: 'emoji1', name: 'fire', animated: false }],
    stickers: [{ id: 'sticker1', name: 'mh', format_type: 1 }],
    bot: { id: 'bot1', username: 'MH VERIFY' },
    createdAt: '2026-12-11T00:00:00.000Z'
  });

  assert.equal(backup.meta.guildId, 'guild1');
  assert.equal(backup.guild.name, 'Most Hated');
  assert.equal(backup.roles[0].name, 'Member');
  assert.equal(backup.channels[0].name, 'general');
  assert.equal(backup.emojis[0].name, 'fire');
  assert.equal(backup.stickers[0].name, 'mh');
  assert.doesNotMatch(JSON.stringify(backup), /messages/i);
});
