import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TICKET_CLOSE_ID,
  TICKET_OPEN_PREFIX,
  TICKET_OPTIONS,
  TICKET_PANEL_TITLE,
  buildAiMessages,
  buildCategoryPermissionOverwrites,
  buildLocalAnswer,
  buildPanelComponents,
  buildPanelEmbed,
  buildTicketChannelName,
  buildTicketPermissionOverwrites,
  createTicketService,
  extractAiText,
  parseAiFallbacks,
  resolveAssetBaseUrl,
  slugifyUsername
} from '../lib/tickets.js';

test('el panel MH TICKETS conserva las imagenes y el estilo del panel original', () => {
  const embed = buildPanelEmbed({ baseUrl: 'https://example.com/' });

  assert.equal(embed.title, TICKET_PANEL_TITLE);
  assert.equal(embed.color, 0xff0000);
  assert.equal(embed.author.name, 'ticket MH');
  assert.equal(embed.footer.text, 'Powered by MH');
  assert.equal(embed.image.url, 'https://example.com/assets/ticket/banner.jpg');
  assert.equal(embed.thumbnail.url, 'https://example.com/assets/ticket/thumb.png');
  assert.equal(embed.author.icon_url, embed.image.url);
  assert.ok(embed.description.startsWith('🎫 𝐒𝐢𝐬𝐭𝐞𝐦𝐚 𝐝𝐞 𝐓𝐢𝐜𝐤𝐞𝐭𝐬 | MH ▸ Most Hatd\n'));
  assert.match(embed.description, /𝐑𝐞𝐜𝐮𝐞𝐫𝐝𝐚/);
  assert.ok(embed.description.endsWith('𝐥𝐨 𝐚𝐧𝐭𝐞𝐬 𝐩𝐨𝐬𝐢𝐛𝐥𝐞'));
  assert.ok(!embed.description.includes('Elige una opción'));
});

test('el panel ofrece Reclamacion, Compra, Partner y Soporte en botones', () => {
  const [row] = buildPanelComponents();

  assert.equal(row.type, 1);
  assert.equal(row.components.length, 4);
  assert.deepEqual(
    row.components.map((button) => button.label),
    ['Reclamación', 'Compra', 'Partner', 'Soporte']
  );
  assert.deepEqual(
    row.components.map((button) => button.custom_id),
    TICKET_OPTIONS.map((option) => `${TICKET_OPEN_PREFIX}${option.value}`)
  );
  assert.ok(row.components.every((button) => button.type === 2));
});

test('los permisos del ticket son privados y permiten al creador, staff, Tickets perms y Bypass', () => {
  const overwrites = buildTicketPermissionOverwrites({
    guildId: 'guild',
    userId: 'user',
    ticketsRoleId: 'tickets',
    staffRoleId: 'staff',
    bypassRoleId: 'bypass',
    botId: 'bot'
  });

  const everyone = overwrites.find((item) => item.id === 'guild');
  assert.ok(everyone.deny);
  assert.equal(BigInt(everyone.deny) & (1n << 10n), 1n << 10n);

  const creator = overwrites.find((item) => item.id === 'user');
  assert.equal(creator.type, 1);
  assert.equal(BigInt(creator.allow) & (1n << 11n), 1n << 11n);

  assert.deepEqual(
    overwrites.filter((item) => item.type === 0).map((item) => item.id).sort(),
    ['bypass', 'guild', 'staff', 'tickets']
  );
  assert.ok(overwrites.some((item) => item.id === 'bot' && item.type === 1));
});

test('las categorias de tickets ocultan todo al resto del servidor', () => {
  const overwrites = buildCategoryPermissionOverwrites({
    guildId: 'guild',
    ticketsRoleId: 'tickets',
    staffRoleId: 'staff',
    bypassRoleId: 'bypass',
    botId: 'bot'
  });

  assert.equal(overwrites[0].id, 'guild');
  assert.equal(BigInt(overwrites[0].deny) & (1n << 10n), 1n << 10n);
  assert.deepEqual(
    overwrites.filter((item) => item.type === 0).map((item) => item.id).sort(),
    ['bypass', 'guild', 'staff', 'tickets']
  );
});

test('genera nombres de ticket limpios y sin colisiones', () => {
  const option = TICKET_OPTIONS[0];
  assert.equal(slugifyUsername('Gabo Pvs'), 'gabo-pvs');
  assert.equal(slugifyUsername('ÁÉÍ ÓÚ'), 'aei-ou');

  const first = buildTicketChannelName(option, 'Gabo Pvs', new Set());
  assert.equal(first, 'reclamacion-gabo-pvs');
  assert.equal(
    buildTicketChannelName(option, 'Gabo Pvs', new Set([first])),
    'reclamacion-gabo-pvs-2'
  );
});

test('el fallback de imagenes nunca usa localhost', () => {
  assert.equal(resolveAssetBaseUrl('http://localhost:3000'), 'https://most-hated-verify.fadehost.app');
  assert.equal(resolveAssetBaseUrl('https://example.com/'), 'https://example.com');
});

test('la IA recibe el historial del ticket y extrae la respuesta', () => {
  const messages = buildAiMessages({
    ticketOption: TICKET_OPTIONS[3],
    guildName: 'MH Test',
    history: [
      { author: { id: 'user1', username: 'gabo' }, content: 'No puedo entrar' },
      { author: { id: 'bot1', username: 'MH', bot: true }, content: '¿Qué error ves?' }
    ]
  });

  assert.equal(messages[0].role, 'system');
  assert.match(messages[0].content, /MH Test/);
  assert.match(messages[0].content, /Soporte/);
  assert.equal(messages[1].role, 'user');
  assert.match(messages[1].content, /gabo/);
  assert.equal(messages[2].role, 'assistant');

  assert.equal(extractAiText({ choices: [{ message: { content: 'Hola' } }] }), 'Hola');
  assert.equal(extractAiText('Texto plano'), 'Texto plano');
  assert.equal(extractAiText({}), '');
});

test('la respuesta local cubre garantia, pagos y partner', () => {
  const warranty = buildLocalAnswer({
    ticketOption: { label: 'Compra', value: 'compra' },
    history: [{ author: { id: 'user1' }, content: '¿El producto incluye garantía?' }]
  });
  assert.match(warranty, /garantía/i);
  assert.match(warranty, /staff/i);

  const partner = buildLocalAnswer({
    ticketOption: { label: 'Partner', value: 'partner' },
    history: [{ author: { id: 'user1' }, content: 'Quiero ser partner de MH' }]
  });
  assert.match(partner, /colaboración/i);
});

test('el boton de cerrar tiene un id estable', () => {
  assert.equal(TICKET_CLOSE_ID, 'mh:ticket:close');
});

function createFakeDiscord(options = {}) {
  const calls = [];
  const failures = [];
  const responses = [];
  const edits = [];
  const timers = [];
  const roles = [
    { id: 'g1', name: '@everyone', permissions: '0' },
    { id: 'staff', name: 'Staff', permissions: '0' }
  ];
  const channels = [
    { id: 'panel', guild_id: 'g1', type: 0, name: 'tickets', parent_id: null, rate_limit_per_user: 1 },
    { id: 'general', guild_id: 'g1', type: 0, name: 'general', parent_id: null, rate_limit_per_user: 1 }
  ];
  const legacyPanels = [{
    id: 'legacy1',
    author: { id: 'ticketking', bot: true },
    embeds: [{ author: { name: 'ticket MH' }, description: 'panel antiguo' }]
  }];
  const deletedMessages = new Set();
  const state = { history: [] };
  let nextId = 1;

  const request = async (config, path, options = {}) => {
    const method = options.method || 'GET';
    calls.push({ method, path, body: options.body });

    if (method === 'GET' && path === '/guilds/g1') {
      return { id: 'g1', name: 'MH Test', owner_id: 'owner' };
    }
    if (method === 'GET' && path === '/guilds/g1/roles') return roles;
    if (method === 'POST' && path === '/guilds/g1/roles') {
      const role = { id: `role${nextId++}`, ...options.body };
      roles.push(role);
      return role;
    }
    if (method === 'GET' && path === '/guilds/g1/channels') return channels;
    if (method === 'POST' && path === '/guilds/g1/channels') {
      const channel = { id: `chan${nextId++}`, guild_id: 'g1', ...options.body };
      channels.push(channel);
      return channel;
    }

    let match = path.match(/^\/channels\/([^/]+)$/);
    if (match) {
      const channel = channels.find((item) => item.id === match[1]);
      if (method === 'GET') return channel;
      if (method === 'PATCH') {
        Object.assign(channel, options.body);
        return channel;
      }
      if (method === 'DELETE') {
        const index = channels.findIndex((item) => item.id === match[1]);
        if (index >= 0) channels.splice(index, 1);
        return null;
      }
    }

    if (method === 'GET' && path === '/channels/panel/messages/pins') {
      return { items: [] };
    }
    if (method === 'GET' && path === '/channels/panel/messages?limit=50') {
      return legacyPanels.filter((message) => !deletedMessages.has(message.id));
    }
    if (method === 'POST' && path === '/channels/panel/messages') {
      return { id: 'panel1' };
    }
    if (method === 'PUT' && path === '/channels/panel/pins/panel1') return {};

    match = path.match(/^\/channels\/[^/]+\/messages\/([^/]+)$/);
    if (method === 'DELETE' && match) {
      deletedMessages.add(match[1]);
      return null;
    }

    match = path.match(/^\/channels\/([^/]+)\/messages(?:\?.*)?$/);
    if (match) {
      if (method === 'POST') return { id: `msg${nextId++}`, ...options.body };
      if (method === 'GET') return state.history;
    }

    match = path.match(/^\/guilds\/g1\/members\/([^/]+)$/);
    if (method === 'GET' && match) return { user: { id: match[1] }, roles: [] };

    match = path.match(/^\/guilds\/g1\/members\/([^/]+)\/roles\/([^/]+)$/);
    if (match) return null;

    throw new Error(`Peticion inesperada: ${method} ${path}`);
  };

  const service = createTicketService({
    config: {
      apiBase: 'http://test',
      botToken: 'token',
      clientId: 'bot',
      guildId: 'g1',
      staffRoleId: 'staff'
    },
    guildId: 'g1',
    botId: 'bot',
    ticketChannelId: 'panel',
    aiModel: options.aiModel,
    aiApiUrl: options.aiApiUrl,
    aiFallbacks: options.aiFallbacks,
    request,
    createResponse: async (config, interaction, payload) => {
      responses.push(payload);
    },
    editResponse: async (config, interaction, payload) => {
      edits.push(payload);
    },
    setTimeoutFn: (callback) => {
      timers.push(callback);
      return timers.length;
    },
    clearTimeoutFn: () => {},
    fetch: options.fetch || (async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ choices: [{ message: { content: 'Revisa el canal de soporte.' } }] })
    })),
    logger: {
      log: () => {},
      warn: () => {},
      error: (...args) => failures.push(args)
    },
    autoPanel: false,
    baseUrl: 'https://example.com'
  });

  return { calls, failures, responses, edits, timers, roles, channels, state, service };
}

async function openTestTicket(fake, value = 'soporte') {
  const interaction = {
    id: 'interaction1',
    token: 'token1',
    type: 3,
    guild_id: 'g1',
    channel_id: 'panel',
    user: { id: 'user1', username: 'Gabo Pvs' },
    member: { user: { id: 'user1', username: 'Gabo Pvs' }, roles: [] },
    data: { custom_id: `${TICKET_OPEN_PREFIX}${value}` }
  };

  const handled = await fake.service.handleInteraction(interaction);
  assert.equal(handled, true);

  const created = fake.calls.find((call) => (
    call.method === 'POST'
    && call.path === '/guilds/g1/channels'
    && Number(call.body?.type) === 0
  ));
  assert.ok(created);
  return created.body;
}

test('el servicio publica MH TICKETS, lo fija y retira el panel antiguo', async () => {
  const fake = createFakeDiscord();
  await fake.service.start({ botId: 'bot' });

  const messageId = await fake.service.postPanel();
  assert.equal(messageId, 'panel1');

  const post = fake.calls.find((call) => call.method === 'POST' && call.path === '/channels/panel/messages');
  assert.ok(post);
  assert.equal(post.body.embeds[0].title, TICKET_PANEL_TITLE);
  assert.equal(post.body.components[0].components.length, 4);
  assert.match(post.body.embeds[0].image.url, /^https:\/\/example\.com\/assets\/ticket\//);

  assert.ok(fake.calls.some((call) => call.method === 'PUT' && call.path === '/channels/panel/pins/panel1'));
  assert.ok(fake.calls.some((call) => call.method === 'DELETE' && call.path === '/channels/panel/messages/legacy1'));
  assert.equal(fake.failures.length, 0);
});

test('abre un ticket privado en su categoria, menciona a Tickets perms y evita duplicados', async () => {
  const fake = createFakeDiscord();
  await fake.service.start({ botId: 'bot' });

  const ticket = await openTestTicket(fake, 'soporte');
  const categoryId = fake.service.state.categoryIds.get('soporte');
  const ticketsRoleId = fake.service.state.ticketsRoleId;
  const bypassRoleId = fake.service.state.bypassRoleId;

  assert.equal(ticket.name, 'soporte-gabo-pvs');
  assert.equal(ticket.parent_id, categoryId);
  assert.equal(ticket.rate_limit_per_user, 1);

  const overwrites = new Map(ticket.permission_overwrites.map((item) => [item.id, item]));
  assert.ok(overwrites.has('user1'));
  assert.ok(overwrites.has(ticketsRoleId));
  assert.ok(overwrites.has('staff'));
  assert.ok(overwrites.has(bypassRoleId));
  assert.ok(overwrites.has('bot'));

  const channelId = fake.service.state.ticketChannelIds.values().next().value;
  const initial = fake.calls.find((call) => (
    call.method === 'POST' && call.path === `/channels/${channelId}/messages`
  ));
  assert.ok(initial);
  assert.match(initial.body.content, new RegExp(`<@&${ticketsRoleId}>`));
  assert.deepEqual(initial.body.allowed_mentions.roles, [ticketsRoleId]);
  assert.match(fake.edits.at(-1).content, /Ticket creado/);

  await fake.service.handleInteraction({
    id: 'interaction2',
    token: 'token2',
    type: 3,
    guild_id: 'g1',
    channel_id: 'panel',
    user: { id: 'user1', username: 'Gabo Pvs' },
    member: { user: { id: 'user1' }, roles: [] },
    data: { custom_id: `${TICKET_OPEN_PREFIX}reclamacion` }
  });

  assert.match(fake.edits.at(-1).content, /Ya tienes un ticket abierto/);
  assert.equal(
    fake.calls.filter((call) => (
      call.method === 'POST'
      && call.path === '/guilds/g1/channels'
      && Number(call.body?.type) === 0
    )).length,
    1
  );
});

test('la IA programa una respuesta para usuarios y no para el staff', async () => {
  const fake = createFakeDiscord();
  await fake.service.start({ botId: 'bot' });
  await openTestTicket(fake);

  const ticketId = fake.service.state.ticketChannelIds.values().next().value;

  await fake.service.handleMessageCreate({
    id: 'message1',
    guild_id: 'g1',
    channel_id: ticketId,
    author: { id: 'user1', username: 'Gabo' },
    content: 'No puedo entrar al servidor'
  });
  assert.equal(fake.timers.length, 1);

  await fake.service.handleMessageCreate({
    id: 'message2',
    guild_id: 'g1',
    channel_id: ticketId,
    author: { id: 'staff1', username: 'Staff' },
    member: { user: { id: 'staff1' }, roles: ['staff'] },
    content: 'Te ayudo yo'
  });
  assert.equal(fake.timers.length, 1);
});

test('la IA responde al creador del ticket aunque tenga rol de staff', async () => {
  const fake = createFakeDiscord();
  await fake.service.start({ botId: 'bot' });
  await openTestTicket(fake);

  const ticketId = fake.service.state.ticketChannelIds.values().next().value;
  fake.timers.length = 0;
  fake.calls.length = 0;
  fake.state.history = [{
    id: 'history1',
    guild_id: 'g1',
    channel_id: ticketId,
    author: { id: 'user1', username: 'Gabo' },
    member: { user: { id: 'user1' }, roles: ['staff'] },
    content: 'No puedo entrar al servidor'
  }];

  await fake.service.handleMessageCreate({
    id: 'message1',
    guild_id: 'g1',
    channel_id: ticketId,
    author: { id: 'user1', username: 'Gabo' },
    member: { user: { id: 'user1' }, roles: ['staff'] },
    content: 'No puedo entrar al servidor'
  });

  assert.equal(fake.timers.length, 1);

  fake.calls.length = 0;
  await fake.timers.shift()();

  const ai = fake.calls.find((call) => (
    call.method === 'POST'
    && call.path === `/channels/${ticketId}/messages`
    && String(call.body?.content || '').startsWith('🤖')
  ));
  assert.ok(ai, 'la IA debe responder al creador del ticket');
});

test('la IA reintenta con openai si el modelo configurado no existe', async () => {
  const models = [];
  const fake = createFakeDiscord({
    aiModel: 'openai-fast',
    fetch: async (_url, init) => {
      const body = JSON.parse(init.body);
      models.push(body.model);
      if (body.model !== 'openai') {
        return {
          ok: false,
          status: 400,
          text: async () => JSON.stringify({
            error: { message: 'Invalid model or alias: "openai/gpt-6-luna:classic"' }
          })
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          choices: [{ message: { content: 'Respuesta de respaldo.' } }]
        })
      };
    }
  });
  await fake.service.start({ botId: 'bot' });
  await openTestTicket(fake);

  const ticketId = fake.service.state.ticketChannelIds.values().next().value;
  fake.timers.length = 0;
  fake.calls.length = 0;
  fake.state.history = [{
    id: 'history1',
    guild_id: 'g1',
    channel_id: ticketId,
    author: { id: 'user1', username: 'Gabo' },
    content: 'Necesito ayuda'
  }];

  await fake.service.handleMessageCreate({
    id: 'message1',
    guild_id: 'g1',
    channel_id: ticketId,
    author: { id: 'user1', username: 'Gabo' },
    content: 'Necesito ayuda'
  });
  await fake.timers.shift()();

  assert.deepEqual(models, ['openai-fast', 'openai']);
  const ai = fake.calls.find((call) => (
    call.method === 'POST'
    && call.path === `/channels/${ticketId}/messages`
    && String(call.body?.content || '').startsWith('🤖')
  ));
  assert.ok(ai, 'la IA debe responder tras corregir el modelo');
  assert.match(ai.body.content, /Respuesta de respaldo/);
});

test('parsea los proveedores de respaldo de la IA', () => {
  assert.deepEqual(
    parseAiFallbacks('https://a.test/v1|modelo-a, https://b.test/v1'),
    [
      { url: 'https://a.test/v1', model: 'modelo-a' },
      { url: 'https://b.test/v1', model: 'openai' }
    ]
  );
  assert.deepEqual(parseAiFallbacks(''), []);
  assert.deepEqual(parseAiFallbacks('ftp://no-valido'), []);
});

test('la IA usa un proveedor de respaldo si el principal falla', async () => {
  const urls = [];
  const fake = createFakeDiscord({
    aiApiUrl: 'https://primary.test/v1/chat/completions',
    aiModel: 'auto',
    aiFallbacks: [
      { url: 'https://backup.test/v1/chat/completions', model: 'backup' }
    ],
    fetch: async (url) => {
      urls.push(url);
      if (url === 'https://primary.test/v1/chat/completions') {
        return { ok: false, status: 403, text: async () => 'Forbidden' };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          choices: [{ message: { content: 'Respuesta del respaldo.' } }]
        })
      };
    }
  });
  await fake.service.start({ botId: 'bot' });
  await openTestTicket(fake);

  const ticketId = fake.service.state.ticketChannelIds.values().next().value;
  fake.timers.length = 0;
  fake.calls.length = 0;
  fake.state.history = [{
    id: 'history1',
    guild_id: 'g1',
    channel_id: ticketId,
    author: { id: 'user1', username: 'Gabo' },
    content: 'Necesito ayuda'
  }];

  await fake.service.handleMessageCreate({
    id: 'message1',
    guild_id: 'g1',
    channel_id: ticketId,
    author: { id: 'user1', username: 'Gabo' },
    content: 'Necesito ayuda'
  });
  await fake.timers.shift()();

  assert.deepEqual(urls, [
    'https://primary.test/v1/chat/completions',
    'https://backup.test/v1/chat/completions'
  ]);
  const ai = fake.calls.find((call) => (
    call.method === 'POST'
    && call.path === `/channels/${ticketId}/messages`
    && String(call.body?.content || '').startsWith('🤖')
  ));
  assert.ok(ai, 'la IA debe responder usando el respaldo');
  assert.match(ai.body.content, /Respuesta del respaldo/);
});

test('la IA publica una guia local si el proveedor no responde', async () => {
  const fake = createFakeDiscord({
    fetch: async () => ({
      ok: false,
      status: 503,
      text: async () => 'Service unavailable'
    })
  });
  await fake.service.start({ botId: 'bot' });
  await openTestTicket(fake);

  const ticketId = fake.service.state.ticketChannelIds.values().next().value;
  fake.timers.length = 0;
  fake.calls.length = 0;
  fake.state.history = [{
    id: 'history1',
    guild_id: 'g1',
    channel_id: ticketId,
    author: { id: 'user1', username: 'Gabo' },
    content: 'No puedo entrar al servidor'
  }];

  await fake.service.handleMessageCreate({
    id: 'message1',
    guild_id: 'g1',
    channel_id: ticketId,
    author: { id: 'user1', username: 'Gabo' },
    content: 'No puedo entrar al servidor'
  });
  await fake.timers.shift()();

  const ai = fake.calls.find((call) => (
    call.method === 'POST'
    && call.path === `/channels/${ticketId}/messages`
    && String(call.body?.content || '').startsWith('🤖')
  ));
  assert.ok(ai, 'la IA debe publicar una guia local');
  assert.match(ai.body.content, /staff|usuario/i);
});

test('la IA usa el historial del ticket y publica la respuesta', async () => {
  const fake = createFakeDiscord();
  await fake.service.start({ botId: 'bot' });
  await openTestTicket(fake);

  const ticketId = fake.service.state.ticketChannelIds.values().next().value;
  fake.timers.length = 0;
  fake.calls.length = 0;
  fake.state.history = [{
    id: 'history1',
    guild_id: 'g1',
    channel_id: ticketId,
    author: { id: 'user1', username: 'Gabo' },
    content: 'No puedo entrar al servidor'
  }];

  await fake.service.handleMessageCreate({
    id: 'message1',
    guild_id: 'g1',
    channel_id: ticketId,
    author: { id: 'user1', username: 'Gabo' },
    content: 'No puedo entrar al servidor'
  });

  assert.equal(fake.timers.length, 1);

  fake.calls.length = 0;
  await fake.timers.shift()();

  const historyCall = fake.calls.find((call) => (
    call.method === 'GET' && call.path === `/channels/${ticketId}/messages?limit=20`
  ));
  assert.ok(historyCall);

  const ai = fake.calls.find((call) => (
    call.method === 'POST'
    && call.path === `/channels/${ticketId}/messages`
    && String(call.body?.content || '').startsWith('🤖')
  ));
  assert.ok(ai, 'la IA debe publicar una respuesta');
  assert.match(ai.body.content, /Revisa el canal de soporte/);
});

test('cerrar el ticket elimina el canal solo para el creador o el staff', async () => {
  const fake = createFakeDiscord();
  await fake.service.start({ botId: 'bot' });
  await openTestTicket(fake);

  const ticketId = fake.service.state.ticketChannelIds.values().next().value;

  await fake.service.handleInteraction({
    id: 'interaction3',
    token: 'token3',
    type: 3,
    guild_id: 'g1',
    channel_id: ticketId,
    user: { id: 'user1', username: 'Gabo' },
    member: { user: { id: 'user1' }, roles: [] },
    data: { custom_id: TICKET_CLOSE_ID }
  });

  assert.ok(fake.calls.some((call) => (
    call.method === 'DELETE' && call.path === `/channels/${ticketId}`
  )));
  assert.equal(fake.service.state.ticketChannelIds.has(ticketId), false);
});

test('el comando bypass asigna y retira el rol Bypass', async () => {
  const fake = createFakeDiscord();
  await fake.service.start({ botId: 'bot' });

  const bypassRoleId = fake.service.state.bypassRoleId;
  const interaction = (accion) => ({
    id: 'interaction4',
    token: 'token4',
    type: 2,
    guild_id: 'g1',
    channel_id: 'general',
    member: { user: { id: 'staff1' }, roles: ['staff'] },
    data: {
      name: 'bypass',
      options: [
        { name: 'usuario', type: 6, value: 'user2' },
        { name: 'accion', type: 3, value: accion }
      ]
    }
  });

  assert.equal(await fake.service.handleInteraction(interaction('dar')), true);
  assert.ok(fake.calls.some((call) => (
    call.method === 'PUT' && call.path === `/guilds/g1/members/user2/roles/${bypassRoleId}`
  )));

  assert.equal(await fake.service.handleInteraction(interaction('quitar')), true);
  assert.ok(fake.calls.some((call) => (
    call.method === 'DELETE' && call.path === `/guilds/g1/members/user2/roles/${bypassRoleId}`
  )));
});
