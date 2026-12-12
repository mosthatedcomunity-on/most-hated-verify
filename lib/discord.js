import { truncate } from './http.js';
import { isIpv4 } from './ip.js';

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

export async function discordRequest(config, path, options = {}) {
  return apiRequest(config, path, options);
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

export async function getGuildChannels(config, guildId) {
  return apiRequest(config, `/guilds/${guildId}/channels`);
}

export async function getGuildEmojis(config, guildId) {
  return apiRequest(config, `/guilds/${guildId}/emojis`);
}

export async function getGuildStickers(config, guildId) {
  return apiRequest(config, `/guilds/${guildId}/stickers`);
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

async function sendWebhook(url, payload) {
  if (!url) return null;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'MostHatedVerify/1.0 (+https://github.com)'
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });

    const text = await response.text();
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}${text ? `: ${text.slice(0, 200)}` : ''}`);
    }

    try {
      return text ? JSON.parse(text) : null;
    } catch {
      return null;
    }
  } catch (error) {
    console.error('[discord] no se pudo enviar al webhook:', error.message);
    return null;
  }
}

const STATUS_LABELS = {
  started: 'Verificación iniciada',
  success: 'Verificado',
  verified: 'Verificado',
  vpn: 'Bloqueado por VPN',
  role_error: 'Error al asignar el rol',
  error: 'Error'
};

function ipSpoiler(ip) {
  return `||${truncate(ip || 'desconocida', 100)}||`;
}

function statusLabel(status) {
  return STATUS_LABELS[String(status || '').toLowerCase()] || null;
}

function locationLabel({ city, region, country }) {
  const parts = [city, region, country]
    .filter(Boolean)
    .map((part) => truncate(part, 80));
  const unique = [...new Set(parts)];
  return unique.length ? unique.join(', ') : null;
}

export function buildMapUrl({ lat, lon, city }) {
  if (lat === null || lat === undefined || lon === null || lon === undefined) return null;

  const latitude = Number(lat);
  const longitude = Number(lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;

  const point = `${longitude.toFixed(5)},${latitude.toFixed(5)}`;
  const params = new URLSearchParams({
    lang: 'en_US',
    ll: point,
    z: city ? '10' : '6',
    size: '600,300',
    l: 'map',
    pt: `${point},pm2rdm`
  });
  return `https://static-maps.yandex.ru/1.x/?${params.toString()}`;
}

function buildIpEmbed({ ip, vpn, country, isp, score, source, unknown, hosting, verdict, reasons, providers, status, user, city, region, lat, lon }) {
  const fields = [];
  const ipv4 = isIpv4(ip) ? ip : null;
  const location = locationLabel({ city, region, country });

  if (user?.id) {
    fields.push({ name: 'Usuario', value: userReference(user), inline: false });
  }

  fields.push(
    { name: 'IP (IPv4)', value: ipv4 ? ipSpoiler(ipv4) : 'No disponible', inline: true },
    { name: 'VPN / Proxy', value: vpn ? 'Sí' : 'No', inline: true },
    { name: 'País', value: truncate(country || '—', 100), inline: true }
  );

  if (isp) fields.push({ name: 'ISP', value: truncate(isp, 1024), inline: false });
  if (location) fields.push({ name: 'Ubicación aproximada', value: truncate(location, 200), inline: false });
  if (score !== null && score !== undefined) fields.push({ name: 'Riesgo', value: `${score}/100`, inline: true });
  if (source) fields.push({ name: 'Fuente', value: truncate(source, 100), inline: true });
  if (Array.isArray(providers) && providers.length > 1) {
    fields.push({ name: 'Fuentes', value: truncate(providers.join(', '), 200), inline: false });
  }
  if (hosting) fields.push({ name: 'Hosting', value: 'Sí', inline: true });
  if (statusLabel(status)) fields.push({ name: 'Estado', value: statusLabel(status), inline: true });
  if (Array.isArray(reasons) && reasons.length) {
    fields.push({ name: 'Motivo', value: truncate(reasons.join(' '), 1024), inline: false });
  }
  if (unknown) fields.push({ name: 'Aviso', value: 'No se pudo consultar el proveedor anti-VPN', inline: false });
  if (verdict && verdict !== 'clean') fields.push({ name: 'Veredicto', value: truncate(verdict, 100), inline: true });

  const mapUrl = buildMapUrl({ lat, lon, city });

  return {
    title: vpn ? 'VPN detectada' : 'Nueva IP registrada',
    description: 'Registro de acceso y comprobación de seguridad.',
    color: vpn ? 0xff1a3c : 0x9b4dff,
    fields,
    image: mapUrl ? { url: mapUrl } : undefined,
    timestamp: new Date().toISOString(),
    footer: { text: 'Most Hated • Verification System' }
  };
}

function userReference(user) {
  if (!user?.id) return null;
  const username = user.username ? ` (@${truncate(user.username, 64)})` : '';
  return `<@${user.id}>${username}`;
}

export function buildIpPayload(result, user = null) {
  const parts = [];
  const reference = userReference(user);
  const ipv4 = isIpv4(result.ip) ? result.ip : null;
  if (reference) parts.push(reference);
  parts.push(`IP (IPv4): ${ipv4 ? ipSpoiler(ipv4) : 'No disponible'}`);

  const status = statusLabel(result.status);
  if (status) parts.push(status);

  return {
    content: parts.join(' · '),
    embeds: [buildIpEmbed({ ...result, user })],
    allowed_mentions: user?.id ? { parse: [], users: [user.id] } : { parse: [] }
  };
}

export async function sendIpLog(config, result, user = null) {
  const channelId = logTarget(config);
  const payload = buildIpPayload({ status: 'started', ...result }, user);
  let messageId = null;

  try {
    const message = await apiRequest(config, `/channels/${channelId}/messages`, {
      method: 'POST',
      body: payload
    });
    messageId = message?.id || null;

    if (messageId) {
      try {
        await apiRequest(config, `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent('✅')}/@me`, {
          method: 'PUT'
        });
      } catch (error) {
        console.error('[discord] no se pudo reaccionar al log:', error.message);
      }
    }
  } catch (error) {
    console.error('[discord] no se pudo registrar la IP en el canal:', error.message);
  }

  await sendWebhook(config.webhookVpn, payload);
  return messageId;
}

export async function editIpLog(config, messageId, result, user = null) {
  if (!messageId) return null;
  const channelId = logTarget(config);

  try {
    return await apiRequest(config, `/channels/${channelId}/messages/${messageId}`, {
      method: 'PATCH',
      body: buildIpPayload(result, user)
    });
  } catch (error) {
    console.error('[discord] no se pudo actualizar el log de IP:', error.message);
    return null;
  }
}

export function buildFinalPayload(data) {
  const {
    user,
    ip,
    vpn,
    city,
    region,
    country,
    lat,
    lon,
    roleGiven,
    dmSent,
    addError,
    roleError
  } = data;

  const statusText = vpn
    ? 'VPN detectada - rol NO asignado'
    : roleGiven
      ? 'Rol asignado'
      : 'Error al asignar el rol';

  const ipv4 = isIpv4(ip) ? ip : null;
  const location = locationLabel({ city, region, country });
  const fields = [
    { name: 'Usuario', value: `${user.global_name || user.username || 'usuario'} (\`${user.id}\`)`, inline: false },
    { name: 'IP de inicio (IPv4)', value: ipv4 ? ipSpoiler(ipv4) : 'No disponible', inline: true },
    { name: 'VPN', value: vpn ? 'Sí' : 'No', inline: true },
    { name: 'Estado', value: statusText, inline: false },
    { name: 'DM enviado', value: dmSent ? 'Sí' : 'No', inline: true }
  ];

  if (location) {
    fields.push({ name: 'Ubicación aproximada', value: truncate(location, 200), inline: false });
  }
  if (addError) {
    fields.push({ name: 'Aviso al unir', value: truncate(addError, 1024), inline: false });
  }
  if (roleError) {
    fields.push({ name: 'Error del rol', value: truncate(roleError, 1024), inline: false });
  }

  const mapUrl = buildMapUrl({ lat, lon, city });
  const embed = {
    title: roleGiven ? 'Verificación completada' : vpn ? 'Verificación bloqueada' : 'Verificación con error',
    color: roleGiven ? 0x7dffb3 : 0xff1a3c,
    fields,
    image: mapUrl ? { url: mapUrl } : undefined,
    timestamp: new Date().toISOString(),
    footer: { text: 'Most Hated • Verification System' }
  };

  return {
    content: `<@${user.id}> ${statusText}`,
    embeds: [embed],
    allowed_mentions: { parse: [], users: [user.id] }
  };
}

export async function sendFinalLog(config, data) {
  const channelId = logTarget(config);
  const payload = buildFinalPayload(data);

  try {
    await apiRequest(config, `/channels/${channelId}/messages`, {
      method: 'POST',
      body: payload
    });
  } catch (error) {
    console.error('[discord] no se pudo enviar el log final:', error.message);
  }

  const webhook = data.vpn ? config.webhookVpn : config.webhookVerified;
  await sendWebhook(webhook, payload);
}

export async function createInteractionResponse(config, interaction, payload) {
  if (!interaction?.id || !interaction?.token) throw new Error('Interacción inválida');
  return apiRequest(config, `/interactions/${interaction.id}/${interaction.token}/callback`, {
    method: 'POST',
    body: payload,
    retries: 0
  });
}

export async function editInteractionResponse(config, interaction, payload) {
  const applicationId = interaction?.application_id || config.clientId;
  if (!applicationId || !interaction?.token) throw new Error('Interacción inválida');
  return apiRequest(config, `/webhooks/${applicationId}/${interaction.token}/messages/@original`, {
    method: 'PATCH',
    body: payload,
    retries: 1
  });
}

export async function uploadChannelMessage(config, channelId, {
  content = '',
  embeds = [],
  file = null,
  allowedMentions = null
} = {}) {
  if (!config.botToken) throw new Error('Falta DISCORD_BOT_TOKEN');

  const form = new FormData();
  const payload = {
    content,
    allowed_mentions: allowedMentions || { parse: [] }
  };
  if (embeds.length) payload.embeds = embeds;

  form.append('payload_json', JSON.stringify(payload));
  if (file?.buffer) {
    const blob = new Blob([file.buffer], { type: file.contentType || 'application/octet-stream' });
    form.append('files[0]', blob, file.filename || 'archivo');
  }

  let lastError = null;

  for (let attempt = 0; attempt <= 2; attempt += 1) {
    let response;
    try {
      response = await fetch(`${config.apiBase || DEFAULT_API_BASE}/channels/${channelId}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bot ${config.botToken}`,
          Accept: 'application/json',
          'User-Agent': 'MostHatedVerify/1.0 (+https://github.com)'
        },
        body: form,
        signal: AbortSignal.timeout(120000)
      });
    } catch (error) {
      lastError = new Error(`Discord no responde: ${error.message}`);
      if (attempt < 2) {
        await sleep(500 * (attempt + 1));
        continue;
      }
      throw lastError;
    }

    if (response.status === 429 && attempt < 2) {
      let retryAfter = 1;
      try {
        const data = await response.json();
        retryAfter = Number(data.retry_after) || 1;
      } catch {
        // ignore
      }
      if (retryAfter > 10) throw new DiscordApiError('Rate limit de Discord demasiado largo', 429, null);
      await sleep(Math.max(500, retryAfter * 1000));
      continue;
    }

    if (response.status >= 500 && attempt < 2) {
      await sleep(500 * (attempt + 1));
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
      throw new DiscordApiError(data?.message || `Discord HTTP ${response.status}`, response.status, data);
    }

    return data;
  }

  throw lastError || new Error('Error desconocido de Discord');
}
