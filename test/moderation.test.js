import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_INVITE_TIMEOUT_MS,
  buildChannelCreatePayload,
  createModerationService,
  createSpamTracker,
  findChannelDeleteEntries,
  findDiscordInvite,
  isTrustedForSpam,
  memberPermissions
} from '../lib/moderation.js';

const logger = {
  log() {},
  warn() {},
  error() {}
};

test('avisa al superar 10 mensajes y castiga si sigue enviando', () => {
  const tracker = createSpamTracker();
  let result = null;

  for (let index = 0; index < 10; index += 1) {
    result = tracker.record({
      guildId: 'g1',
      userId: 'u1',
      messageId: `m${index}`,
      channelId: 'c1',
      at: index * 500
    });
    assert.equal(result.action, null);
  }

  result = tracker.record({
    guildId: 'g1',
    userId: 'u1',
    messageId: 'm10',
    channelId: 'c1',
    at: 5000
  });
  assert.equal(result.action, 'warn');

  result = tracker.record({
    guildId: 'g1',
    userId: 'u1',
    messageId: 'm11',
    channelId: 'c1',
    at: 5500
  });
  assert.equal(result.action, null);

  result = tracker.record({
    guildId: 'g1',
    userId: 'u1',
    messageId: 'm12',
    channelId: 'c1',
    at: 6000
  });
  assert.equal(result.action, null);

  result = tracker.record({
    guildId: 'g1',
    userId: 'u1',
    messageId: 'm13',
    channelId: 'c1',
    at: 6500
  });
  assert.equal(result.action, 'punish');
  assert.equal(result.messages.length, 14);
  assert.equal(result.messages[0].id, 'm0');
  assert.equal(result.messages[13].id, 'm13');
});

test('no mezcla usuarios y deja de contar fuera de la ventana', () => {
  const tracker = createSpamTracker({ windowMs: 1000, warnLimit: 2, punishExtra: 1 });

  tracker.record({ guildId: 'g1', userId: 'u1', messageId: 'a1', channelId: 'c1', at: 0 });
  tracker.record({ guildId: 'g1', userId: 'u1', messageId: 'a2', channelId: 'c2', at: 200 });
  tracker.record({ guildId: 'g1', userId: 'u2', messageId: 'b1', channelId: 'c1', at: 300 });

  const warning = tracker.record({
    guildId: 'g1',
    userId: 'u1',
    messageId: 'a3',
    channelId: 'c3',
    at: 400
  });
  assert.equal(warning.action, 'warn');

  const outside = tracker.record({
    guildId: 'g1',
    userId: 'u2',
    messageId: 'b2',
    channelId: 'c1',
    at: 3000
  });
  assert.equal(outside.action, null);
});

test('el creador del canal restaurado conserva tipo, padre y ajustes', () => {
  const payload = buildChannelCreatePayload({
    id: 'old',
    guild_id: 'g1',
    name: 'general',
    type: 0,
    topic: 'hola',
    nsfw: false,
    position: 4,
    parent_id: 'cat',
    rate_limit_per_user: 1,
    permission_overwrites: [{ id: 'role', type: 0, allow: '0', deny: '0' }],
    extra: 'no debe viajar'
  });

  assert.equal(payload.id, undefined);
  assert.equal(payload.guild_id, undefined);
  assert.equal(payload.extra, undefined);
  assert.equal(payload.type, 0);
  assert.equal(payload.parent_id, 'cat');
  assert.equal(payload.rate_limit_per_user, 1);
  assert.equal(payload.position, 4);

  const category = buildChannelCreatePayload({ id: 'cat', name: 'Categoria', type: 4, parent_id: 'x' });
  assert.equal(category.parent_id, undefined);

  const thread = buildChannelCreatePayload({ id: 'thread', name: 'Hilo', type: 11 });
  assert.equal(thread, null);
});

test('detecta al staff y a los administradores para no sancionarlos por spam', () => {
  const roles = new Map([
    ['g1', { id: 'g1', permissions: '0' }],
    ['staff', { id: 'staff', permissions: '8' }]
  ]);

  assert.equal(memberPermissions({ roles: ['staff'] }, roles, 'g1', 'owner', 'u1'), 8n);
  assert.equal(isTrustedForSpam({
    member: { roles: ['staff'] },
    roles,
    guildId: 'g1',
    ownerId: 'owner',
    userId: 'u1',
    staffRoleId: 'staff'
  }), true);

  assert.equal(isTrustedForSpam({
    member: { roles: [] },
    roles,
    guildId: 'g1',
    ownerId: 'owner',
    userId: 'u2',
    staffRoleId: 'staff'
  }), false);

  assert.equal(isTrustedForSpam({
    member: { roles: [] },
    roles,
    guildId: 'g1',
    ownerId: 'owner',
    userId: 'owner',
    staffRoleId: 'staff'
  }), true);
});

test('filtra las entradas de auditoria del borrado de canales', () => {
  const entries = [
    { id: '3', action_type: 12, target_id: 'c2', timestamp: '2026-12-13T10:00:03.000Z' },
    { id: '2', action_type: 12, target_id: 'c2', timestamp: '2026-12-13T10:00:02.000Z' },
    { id: '1', action_type: 12, target_id: 'c1', timestamp: '2026-12-13T10:00:01.000Z' }
  ];

  const found = findChannelDeleteEntries(entries, ['c2'], {
    seen: new Set(['3']),
    floor: Date.parse('2026-12-13T10:00:00.000Z')
  });

  assert.equal(found.length, 1);
  assert.equal(found[0].id, '2');

  const snowflake = (milliseconds) => (
    (BigInt(milliseconds) - 1420070400000n) << 22n
  ).toString();
  const earlier = snowflake(Date.parse('2026-12-13T10:00:01.000Z'));
  const later = snowflake(Date.parse('2026-12-13T10:00:02.000Z'));

  const withoutTimestamps = findChannelDeleteEntries([
    { id: later, action_type: 12, target_id: 'c3' },
    { id: earlier, action_type: 12, target_id: 'c3' }
  ], ['c3'], { floor: Date.parse('2026-12-13T10:00:00.000Z') });

  assert.deepEqual(withoutTimestamps.map((entry) => entry.id), [earlier, later]);
});

function createFakeService({ channels = [], ...overrides } = {}) {
  const calls = [];
  const dms = [];
  const auditEntries = [];
  const removedChannels = new Set();
  let currentNow = 100000;

  const request = async (config, path, options = {}) => {
    calls.push({ path, method: options.method || 'GET', body: options.body });
    const method = options.method || 'GET';

    if (path.includes('/audit-logs')) return { audit_log_entries: [...auditEntries] };
    if (method === 'GET' && path === '/guilds/guild1') {
      return { id: 'guild1', name: 'Most Hated Test', owner_id: 'owner1' };
    }
    if (method === 'GET' && path === '/guilds/guild1/channels') {
      return channels.filter((channel) => !removedChannels.has(channel.id));
    }
    if (method === 'GET' && path === '/guilds/guild1/roles') {
      return [
        { id: 'guild1', permissions: '0' },
        { id: 'staff', permissions: '8' },
        { id: 'bypass', name: 'Bypass', permissions: '0' }
      ];
    }
    if (method === 'GET' && path.startsWith('/guilds/guild1/members/')) {
      return { roles: [] };
    }
    if (method === 'POST' && path === '/guilds/guild1/channels') {
      return { id: `new-${options.body.name}`, ...options.body };
    }
    if (method === 'PATCH' && path.startsWith('/guilds/guild1/members/')) return {};
    if (method === 'PATCH' && path.startsWith('/channels/')) return {};
    if (method === 'DELETE' && path.startsWith('/channels/') && path.includes('/messages/')) return null;
    if (method === 'POST' && path.startsWith('/channels/') && path.endsWith('/messages')) return { id: 'warning' };
    if (method === 'POST' && path.endsWith('/messages/bulk-delete')) return null;
    throw new Error(`Peticion inesperada: ${method} ${path}`);
  };

  const service = createModerationService({
    config: { apiBase: 'http://test', botToken: 'token', guildId: 'guild1', staffRoleId: 'staff' },
    guildId: 'guild1',
    request,
    dm: async (userId, content) => {
      dms.push({ userId, content });
    },
    logger,
    enabled: true,
    deleteDebounceMs: 0,
    setTimeoutFn: (callback) => {
      callback();
      return 1;
    },
    now: () => currentNow,
    ...overrides
  });

  return {
    service,
    calls,
    dms,
    auditEntries,
    advance: (milliseconds) => {
      currentNow += milliseconds;
    },
    removeChannel: (channelId) => {
      removedChannels.add(channelId);
    },
    at: () => currentNow
  };
}

test('avisa al primer canal borrado y restaura ambos tras el segundo', async () => {
  const fake = createFakeService();
  await fake.service.start({ botId: 'bot1' });

  fake.auditEntries.push({
    id: 'audit1',
    action_type: 12,
    target_id: 'c1',
    user_id: 'user1',
    timestamp: new Date(fake.at()).toISOString()
  });

  await fake.service.handleChannelDelete({ id: 'c1', guild_id: 'guild1', name: 'alpha', type: 0 });
  await fake.service.flush();

  assert.equal(fake.dms.length, 1);
  assert.match(fake.dms[0].content, /Aviso por borrar canales/);
  assert.equal(fake.calls.filter((call) => call.method === 'POST' && call.path === '/guilds/guild1/channels').length, 0);

  fake.advance(5000);
  fake.auditEntries.push({
    id: 'audit2',
    action_type: 12,
    target_id: 'c2',
    user_id: 'user1',
    timestamp: new Date(fake.at()).toISOString()
  });

  await fake.service.handleChannelDelete({ id: 'c2', guild_id: 'guild1', name: 'beta', type: 0 });
  await fake.service.flush();

  const created = fake.calls.filter((call) => call.method === 'POST' && call.path === '/guilds/guild1/channels');
  assert.equal(created.length, 2);
  assert.deepEqual(created.map((call) => call.body.name).sort(), ['alpha', 'beta']);

  const timeout = fake.calls.find((call) => call.method === 'PATCH' && call.path === '/guilds/guild1/members/user1');
  assert.ok(timeout);
  assert.ok(timeout.body.communication_disabled_until);

  assert.equal(fake.dms.length, 2);
  assert.match(fake.dms[1].content, /Se restauraron 2 canales/);
});

test('dos canales borrados a la vez generan una sola restauracion y un solo timeout', async () => {
  const timers = [];
  const fake = createFakeService({
    setTimeoutFn: (callback) => {
      timers.push(callback);
      return timers.length;
    }
  });
  await fake.service.start({ botId: 'bot1' });

  fake.auditEntries.push(
    {
      id: 'audit10',
      action_type: 12,
      target_id: 'ca',
      user_id: 'user1',
      timestamp: new Date(fake.at()).toISOString()
    },
    {
      id: 'audit11',
      action_type: 12,
      target_id: 'cb',
      user_id: 'user1',
      timestamp: new Date(fake.at()).toISOString()
    }
  );

  await fake.service.handleChannelDelete({ id: 'ca', guild_id: 'guild1', name: 'ca', type: 0 });
  await fake.service.handleChannelDelete({ id: 'cb', guild_id: 'guild1', name: 'cb', type: 0 });

  assert.equal(timers.length, 1);
  timers[0]();
  await fake.service.flush();

  assert.equal(fake.dms.length, 1);
  assert.match(fake.dms[0].content, /Timeout por borrar canales/);
  assert.equal(fake.calls.filter((call) => call.method === 'POST' && call.path === '/guilds/guild1/channels').length, 2);
  assert.equal(fake.calls.filter((call) => call.method === 'PATCH' && call.path === '/guilds/guild1/members/user1').length, 1);
});

test('borrar una categoria cuenta como un solo aviso y conserva sus hijos', async () => {
  const fake = createFakeService({
    channels: [
      { id: 'cat1', guild_id: 'guild1', name: 'Categoria', type: 4, position: 1 },
      { id: 'child1', guild_id: 'guild1', name: 'child-one', type: 0, parent_id: 'cat1', position: 1 }
    ]
  });
  await fake.service.start({ botId: 'bot1' });

  fake.auditEntries.push(
    {
      id: (1572000000000000000n).toString(),
      action_type: 12,
      target_id: 'cat1',
      user_id: 'user1'
    },
    {
      id: (1572000000500000000n).toString(),
      action_type: 12,
      target_id: 'child1',
      user_id: 'user1'
    }
  );
  fake.removeChannel('cat1');
  fake.removeChannel('child1');

  await fake.service.handleChannelDelete({
    id: 'cat1',
    guild_id: 'guild1',
    name: 'Categoria',
    type: 4
  });
  await fake.service.flush();

  assert.equal(fake.dms.length, 1);
  assert.equal(
    fake.calls.filter((call) => (
      call.method === 'PATCH' && call.path.startsWith('/guilds/guild1/members/')
    )).length,
    0
  );

  fake.advance(1000);
  fake.auditEntries.push({
    id: (1572000001000000000n).toString(),
    action_type: 12,
    target_id: 'other',
    user_id: 'user1'
  });

  await fake.service.handleChannelDelete({
    id: 'other',
    guild_id: 'guild1',
    name: 'otro',
    type: 0
  });
  await fake.service.flush();

  const created = fake.calls.filter((call) => call.method === 'POST' && call.path === '/guilds/guild1/channels');
  assert.deepEqual(created.map((call) => call.body.name).sort(), ['Categoria', 'child-one', 'otro']);
  assert.equal(fake.dms.length, 2);
  assert.match(fake.dms[1].content, /Se restauraron 3 canales/);
});

test('aplica slowmode de 1 segundo a los canales de texto nuevos o modificados', async () => {
  const fake = createFakeService();
  await fake.service.start({ botId: 'bot1' });

  await fake.service.handleChannelCreate({
    id: 'text1',
    guild_id: 'guild1',
    type: 0,
    rate_limit_per_user: 0
  });

  const patch = fake.calls.find((call) => call.method === 'PATCH' && call.path === '/channels/text1');
  assert.ok(patch);
  assert.equal(patch.body.rate_limit_per_user, 1);

  await fake.service.handleChannelUpdate({
    id: 'text2',
    guild_id: 'guild1',
    type: 5,
    rate_limit_per_user: 1
  });

  assert.equal(
    fake.calls.filter((call) => call.method === 'PATCH' && call.path === '/channels/text2').length,
    0
  );

  await fake.service.handleChannelCreate({
    id: 'voice1',
    guild_id: 'guild1',
    type: 2,
    bitrate: 64000
  });

  assert.equal(
    fake.calls.filter((call) => call.method === 'PATCH' && call.path === '/channels/voice1').length,
    0
  );
});

test('aplica slowmode a los canales existentes al arrancar', async () => {
  const fake = createFakeService({
    channels: [
      { id: 'old1', guild_id: 'guild1', type: 0, rate_limit_per_user: 0 },
      { id: 'old2', guild_id: 'guild1', type: 0, rate_limit_per_user: 1 },
      { id: 'oldcat', guild_id: 'guild1', type: 4, rate_limit_per_user: 0 }
    ]
  });
  await fake.service.start({ botId: 'bot1' });

  const patches = fake.calls.filter((call) => (
    call.method === 'PATCH' && call.path.startsWith('/channels/')
  ));

  assert.deepEqual(patches.map((call) => call.path), ['/channels/old1']);
  assert.equal(patches[0].body.rate_limit_per_user, 1);
});

test('detecta enlaces de invitacion de Discord y no confunde otros enlaces', () => {
  assert.equal(findDiscordInvite('mira https://discord.gg/abc123'), 'https://discord.gg/abc123');
  assert.equal(findDiscordInvite('discord.com/invite/xyz'), 'discord.com/invite/xyz');
  assert.equal(findDiscordInvite('https://discordapp.com/invite/abc'), 'https://discordapp.com/invite/abc');
  assert.equal(findDiscordInvite('https://discord.com/developers/applications'), '');
  assert.equal(findDiscordInvite('hola mundo'), '');
});

test('borra el enlace de invitacion, avisa y escala a 20 y 30 minutos', async () => {
  const fake = createFakeService();
  await fake.service.start({ botId: 'bot1' });

  const author = { id: 'inviter', username: 'inviter' };
  const message = (id) => ({
    id,
    guild_id: 'guild1',
    channel_id: 'chan1',
    author,
    member: { roles: [] },
    content: 'unete https://discord.gg/abc123'
  });

  await fake.service.handleMessageCreate(message('m1'));
  await fake.service.flush();

  assert.ok(fake.calls.some((call) => (
    call.method === 'DELETE' && call.path === '/channels/chan1/messages/m1'
  )));
  assert.equal(fake.dms.length, 1);
  assert.match(fake.dms[0].content, /Enlace de Discord eliminado/);
  assert.match(fake.dms[0].content, /20 minutos/);
  assert.equal(fake.calls.filter((call) => call.method === 'PATCH').length, 0);

  fake.advance(1000);
  await fake.service.handleMessageCreate(message('m2'));
  await fake.service.flush();

  const firstTimeout = fake.calls.find((call) => call.method === 'PATCH' && call.path === '/guilds/guild1/members/inviter');
  assert.ok(firstTimeout);
  const firstMinutes = Math.round(
    (Date.parse(firstTimeout.body.communication_disabled_until) - fake.at()) / 60000
  );
  assert.equal(firstMinutes, DEFAULT_INVITE_TIMEOUT_MS / 60000);

  fake.advance(1000);
  await fake.service.handleMessageCreate(message('m3'));
  await fake.service.flush();

  const timeouts = fake.calls.filter((call) => call.method === 'PATCH' && call.path === '/guilds/guild1/members/inviter');
  assert.equal(timeouts.length, 2);
  const repeatMinutes = Math.round(
    (Date.parse(timeouts[1].body.communication_disabled_until) - fake.at()) / 60000
  );
  assert.equal(repeatMinutes, 30);
  assert.equal(fake.dms.length, 3);
  assert.match(fake.dms[2].content, /30 minutos/);
});

test('los administradores y el rol Bypass no son sancionados por enlaces', async () => {
  const fake = createFakeService();
  await fake.service.start({ botId: 'bot1' });

  await fake.service.handleMessageCreate({
    id: 'admin1',
    guild_id: 'guild1',
    channel_id: 'chan1',
    author: { id: 'admin', username: 'admin' },
    member: { permissions: '8', roles: [] },
    content: 'https://discord.gg/abc123'
  });

  await fake.service.handleMessageCreate({
    id: 'bypass1',
    guild_id: 'guild1',
    channel_id: 'chan1',
    author: { id: 'bypasser', username: 'bypasser' },
    member: { roles: ['bypass'] },
    content: 'https://discord.gg/abc123'
  });

  await fake.service.flush();

  assert.equal(fake.calls.filter((call) => call.method === 'DELETE').length, 0);
  assert.equal(fake.dms.length, 0);
});

test('el spam avisa, borra los mensajes y aplica timeout al continuar', async () => {
  const fake = createFakeService();
  await fake.service.start({ botId: 'bot1' });

  const author = { id: 'spammer', username: 'spammer' };
  let sent = 0;

  for (let index = 0; index < 14; index += 1) {
    fake.advance(100);
    sent += 1;
    await fake.service.handleMessageCreate({
      id: `m${index}`,
      guild_id: 'guild1',
      channel_id: 'chan1',
      author,
      member: { roles: [] }
    });
  }

  assert.equal(sent, 14);
  assert.equal(fake.dms.length, 2);

  const warning = fake.calls.find((call) => call.method === 'POST' && call.path === '/channels/chan1/messages');
  assert.ok(warning);
  assert.match(warning.body.content, /Aviso de spam/);

  const bulk = fake.calls.find((call) => call.method === 'POST' && call.path === '/channels/chan1/messages/bulk-delete');
  assert.ok(bulk);
  assert.equal(bulk.body.messages.length, 14);

  const timeout = fake.calls.find((call) => call.method === 'PATCH' && call.path === '/guilds/guild1/members/spammer');
  assert.ok(timeout);
  assert.ok(timeout.body.communication_disabled_until);
});
