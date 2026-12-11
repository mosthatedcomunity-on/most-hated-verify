import { truncate } from './http.js';

const DEFAULT_API_BASE = 'https://discord.com/api/v10';
const REQUEST_TIMEOUT_MS = 9000;
const GUILD_CACHE = new Map();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class DiscordApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.name = 'DiscordApiError';
    this.status = status;
    this.body = body;
    this.code = body?.code;
  }
}

async function apiRequest(config, path, options = {}) {
  const {
    method = 'GET',
    body,
    accessToken,
    retries = 2,
    reason
  } = options;

  if (!config.botToken && !accessToken) throw new Error('Falta DISCORD_BOT_TOKEN');

  const headers = {
    Accept: 'application/json',
    'User-Agent': 'MostHatedVerify/1.0 (+https://github.com)'
  };

  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  } else {
    headers.Authorization = `Bot ${config.botToken}`;
  }

  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (reason) headers['X-Audit-Log-Reason'] = encodeURIComponent(String(reason).slice(0, 512));

  let lastError = null;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    let response;
    try {
      response = await fetch(`${config.apiBase || DEFAULT_API_BASE}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
    } catch (error) {
      lastError = new Error(`Discord no responde: ${error.message}`);
      if (attempt < retries) {
        await sleep(400 * (attempt + 1));
        continue;
      }
      throw lastError;
    }

    if (response.status === 429 && attempt < retries) {
      let retryAfter = 1;
      try {
        const data = await response.json();
        retryAfter = Number(data.retry_after) || 1;
      } catch {
        // ignore
      }
      if (retryAfter > 5) throw new DiscordApiError('Rate limit de Discord demasiado largo', 429, null);
      await sleep(Math.max(250, retryAfter * 1000));
      continue;
    }

    if (response.status >= 500 && attempt < retries) {
      await sleep(400 * (attempt + 1));
      continue;
    }

    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text.slice(0, 500) };
    }

    if (!response.ok) {
      const message = data?.message || `Discord HTTP ${response.status}`;
      throw new DiscordApiError(message, response.status, data);
    }

    return data;
  }

  throw lastError || new Error('Error desconocido de Discord');
}

function logTarget(config) {
  if (!config.logChannelId) throw new Error('Falta DISCORD_LOG_CHANNEL_ID');
  return config.logChannelId;
}

export async function getBotIdentity(config) {
  return apiRequest(config, '/users/@me');
}

export async function getChannel(config, channelId = logTarget(config)) {
  return apiRequest(config, `/channels/${channelId}`);
}

export async function getGuild(config, guildId) {
  return apiRequest(config, `/guilds/${guildId}`);
}

export async function getGuildRoles(config, guildId) {
  return apiRequest(config, `/guilds/${guildId}/roles`);
}

export async function getMember(config, guildId, userId) {
  return apiRequest(config, `/guilds/${guildId}/members/${userId}`);
}

export async function getBotMember(config, guildId) {
  const me = await getBotIdentity(config);
  return getMember(config, guildId, me.id);
}

export async function resolveGuildId(config) {
  if (config.guildId) return config.guildId;

  const cached = GUILD_CACHE.get(config.logChannelId);
  if (cached) return cached;

  const channel = await getChannel(config);
  if (!channel?.guild_id) {
    throw new Error('El canal de logs no pertenece a un servidor o el bot no puede verlo');
  }

  GUILD_CACHE.set(config.logChannelId, channel.guild_id);
  return channel.guild_id;
}

export async function exchangeCode(config, code) {
  if (!config.clientSecret) throw new Error('Falta DISCORD_CLIENT_SECRET');
  if (!config.redirectUri) throw new Error('Falta OAUTH_REDIRECT_URI');

  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: 'authorization_code',
    code,
    redirect_uri: config.redirectUri
  });

  const response = await fetch(`${config.apiBase || DEFAULT_API_BASE}/oauth2/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      'User-Agent': 'MostHatedVerify/1.0 (+https://github.com)'
    },
    body,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 500) };
  }

  if (!response.ok) {
    throw new DiscordApiError(data?.error_description || data?.error || 'No se pudo canjear el codigo OAuth', response.status, data);
  }

  if (!data?.access_token) throw new Error('Discord no devolvio access_token');
  return data;
}

export async function getUser(config, accessToken) {
  return apiRequest(config, '/users/@me', { accessToken });
}

export async function addMember(config, guildId, userId, accessToken) {
  return apiRequest(config, `/guilds/${guildId}/members/${userId}`, {
    method: 'PUT',
    body: { access_token: accessToken },
    reason: 'Verificacion Most Hated'
  });
}

export async function assignRole(config, guildId, userId) {
  if (!config.roleId) throw new Error('Falta DISCORD_ROLE_ID');
  return apiRequest(config, `/guilds/${guildId}/members/${userId}/roles/${config.roleId}`, {
    method: 'PUT',
    reason: 'Verificacion Most Hated'
  });
}

export async function sendDM(config, userId, content) {
  const channel = await apiRequest(config, '/users/@me/channels', {
    method: 'POST',
    body: { recipient_id: userId }
  });
  if (!channel?.id) throw new Error('Discord no creo el canal DM');

  return apiRequest(config, `/channels/${channel.id}/messages`, {
    method: 'POST',
    body: {
      content,
      allowed_mentions: { parse: [] }
    }
  });
}

function buildIpEmbed({ ip, vpn, country, isp, score, source, unknown, hosting, verdict }) {
  const fields = [
    { name: 'IP', value: `\`${truncate(ip || 'desconocida', 100)}\``, inline: true },
    { name: 'VPN / Proxy', value: vpn ? 'Sí' : 'No', inline: true },
    { name: 'País', value: truncate(country || '—', 100), inline: true }
  ];

  if (isp) fields.push({ name: 'ISP', value: truncate(isp, 1024), inline: false });
  if (score !== null && score !== undefined) fields.push({ name: 'Score', value: String(score), inline: true });
  if (source) fields.push({ name: 'Fuente', value: truncate(source, 100), inline: true });
  if (hosting) fields.push({ name: 'Hosting', value: 'Sí', inline: true });
  if (unknown) fields.push({ name: 'Aviso', value: 'No se pudo consultar el proveedor anti-VPN', inline: false });
  if (verdict) fields.push({ name: 'Veredicto', value: truncate(verdict, 100), inline: true });

  return {
    title: 'blacklisteado',
    description: 'Nueva IP registrada en la verificación.',
    color: vpn ? 0xff1a3c : 0x7dffb3,
    fields,
    timestamp: new Date().toISOString(),
    footer: { text: 'Most Hated • Verification System' }
  };
}

export async function sendIpLog(config, result) {
  const channelId = logTarget(config);
  const message = await apiRequest(config, `/channels/${channelId}/messages`, {
    method: 'POST',
    body: {
      content: 'blacklisteado',
      embeds: [buildIpEmbed(result)],
      allowed_mentions: { parse: [] }
    }
  });

  if (message?.id) {
    try {
      await apiRequest(config, `/channels/${channelId}/messages/${message.id}/reactions/${encodeURIComponent('✅')}/@me`, {
        method: 'PUT'
      });
    } catch (error) {
      console.error('[discord] no se pudo reaccionar al log:', error.message);
    }
  }

  return message?.id || null;
}

export async function sendFinalLog(config, data) {
  const channelId = logTarget(config);
  const {
    user,
    ip,
    callbackIp,
    vpn,
    roleGiven,
    dmSent,
    addError,
    roleError
  } = data;

  const statusText = vpn
    ? 'VPN detectada — rol NO asignado'
    : roleGiven
      ? 'Rol asignado'
      : 'Error al asignar el rol';

  const fields = [
    { name: 'Usuario', value: `${user.global_name || user.username || 'usuario'} (\`${user.id}\`)`, inline: false },
    { name: 'IP de inicio', value: `\`${truncate(ip || 'desconocida', 100)}\``, inline: true },
    { name: 'VPN', value: vpn ? 'Sí' : 'No', inline: true },
    { name: 'Estado', value: statusText, inline: false },
    { name: 'DM enviado', value: dmSent ? 'Sí' : 'No', inline: true }
  ];

  if (callbackIp && callbackIp !== ip) {
    fields.push({ name: 'IP del callback', value: `\`${truncate(callbackIp, 100)}\``, inline: true });
  }
  if (addError) {
    fields.push({ name: 'Aviso al unir', value: truncate(addError, 1024), inline: false });
  }
  if (roleError) {
    fields.push({ name: 'Error del rol', value: truncate(roleError, 1024), inline: false });
  }

  const embed = {
    title: roleGiven ? '✅ Verificación completada' : vpn ? '⛔ Verificación bloqueada' : '⚠️ Verificación con error',
    color: roleGiven ? 0x7dffb3 : 0xff1a3c,
    fields,
    timestamp: new Date().toISOString(),
    footer: { text: 'Most Hated • Verification System' }
  };

  try {
    await apiRequest(config, `/channels/${channelId}/messages`, {
      method: 'POST',
      body: {
        content: `${roleGiven ? '✅' : '⛔'} <@${user.id}> ${statusText}`,
        embeds: [embed],
        allowed_mentions: { parse: [], users: [user.id] }
      }
    });
  } catch (error) {
    console.error('[discord] no se pudo enviar el log final:', error.message);
  }
}
