import { getConfig } from './config.js';
import { truncate } from './http.js';
import {
  createInteractionResponse,
  editInteractionResponse,
  uploadChannelMessage,
  resolveGuildId,
  discordRequest,
  DiscordApiError
} from './discord.js';

export const STAFF_ROLE_ID = '1504944526010089626';
export const DEFAULT_EMBED_COLOR = 0x9b4dff;
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const VIDEO_EXTENSIONS = ['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v'];
export const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];

const USER_AGENT = 'MostHatedVerify/1.0 (+https://github.com)';

export const COMMANDS = [
  {
    name: 'sendembed',
    description: 'Crea y envía un embed personalizado a un canal',
    dm_permission: false,
    options: [
      { type: 7, name: 'canal', description: 'Canal donde se enviará el embed', required: true, channel_types: [0, 5, 10, 11, 12] },
      { type: 3, name: 'titulo', description: 'Título del embed', required: true, max_length: 256 },
      { type: 3, name: 'descripcion', description: 'Descripción del embed', required: true, max_length: 4000 },
      { type: 3, name: 'color', description: 'Color hexadecimal, por ejemplo #9B4DFF', required: false },
      { type: 11, name: 'imagen', description: 'Imagen opcional para el embed', required: false },
      { type: 3, name: 'footer', description: 'Texto del footer', required: false, max_length: 2048 },
      { type: 3, name: 'mensaje', description: 'Texto que acompaña al embed', required: false, max_length: 2000 }
    ]
  },
  {
    name: 'sendvideo',
    description: 'Publica un vídeo en el canal que elijas',
    dm_permission: false,
    options: [
      { type: 11, name: 'video', description: 'Archivo de vídeo', required: true },
      { type: 7, name: 'canal', description: 'Canal destino (por defecto, el canal actual)', required: false, channel_types: [0, 5, 10, 11, 12] },
      { type: 3, name: 'mensaje', description: 'Texto que acompaña al vídeo', required: false, max_length: 2000 }
    ]
  },
  {
    name: 'ticketpanel',
    description: 'Publica o actualiza el panel de tickets MH TICKETS',
    dm_permission: false,
    options: []
  },
  {
    name: 'bypass',
    description: 'Asigna o retira el rol Bypass',
    dm_permission: false,
    options: [
      { type: 6, name: 'usuario', description: 'Usuario al que dar o quitar Bypass', required: true },
      {
        type: 3,
        name: 'accion',
        description: 'Dar o quitar el rol Bypass',
        required: false,
        choices: [
          { name: 'Dar', value: 'dar' },
          { name: 'Quitar', value: 'quitar' }
        ]
      }
    ]
  }
];

export function buildCommands() {
  return COMMANDS.map((command) => JSON.parse(JSON.stringify(command)));
}

export function parseColor(value) {
  if (!value) return DEFAULT_EMBED_COLOR;
  const match = String(value).trim().match(/^(?:#|0x)?([0-9a-f]{6})$/i);
  return match ? Number.parseInt(match[1], 16) : DEFAULT_EMBED_COLOR;
}

export function optionMap(options = []) {
  const map = {};
  for (const option of options) {
    if (option?.name) map[option.name] = option.value;
  }
  return map;
}

export function isStaffMember(member, roleId = STAFF_ROLE_ID) {
  return Array.isArray(member?.roles) && member.roles.includes(roleId);
}

export function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export function sanitizeFilename(name = 'archivo') {
  const cleaned = String(name).replace(/[^\w.\-]+/g, '_').replace(/^[._]+|[._]+$/g, '');
  return (cleaned || 'archivo').slice(0, 100);
}

export function validateVideoAttachment(attachment) {
  if (!attachment) return 'Adjunta un vídeo.';
  const type = String(attachment.content_type || '').toLowerCase();
  const name = String(attachment.filename || '').toLowerCase();
  const valid = type.startsWith('video/') || VIDEO_EXTENSIONS.some((extension) => name.endsWith(extension));
  if (!valid) return 'El archivo adjunto no es un vídeo válido. Usa MP4, MOV, WEBM, MKV, AVI o M4V.';
  if (Number(attachment.size) > MAX_VIDEO_BYTES) {
    return `El vídeo supera el límite de ${formatBytes(MAX_VIDEO_BYTES)}.`;
  }
  return null;
}

export function validateImageAttachment(attachment) {
  if (!attachment) return null;
  const type = String(attachment.content_type || '').toLowerCase();
  const name = String(attachment.filename || '').toLowerCase();
  const valid = type.startsWith('image/') || IMAGE_EXTENSIONS.some((extension) => name.endsWith(extension));
  if (!valid) return 'El archivo adjunto no es una imagen válida.';
  if (Number(attachment.size) > MAX_IMAGE_BYTES) {
    return `La imagen supera el límite de ${formatBytes(MAX_IMAGE_BYTES)}.`;
  }
  return null;
}

export function buildEmbed(values, file = null) {
  const embed = {
    title: truncate(values.titulo || 'Anuncio', 256),
    description: truncate(values.descripcion || '', 4096),
    color: parseColor(values.color),
    footer: { text: truncate(values.footer || 'Most Hated • Crhonus', 2048) },
    timestamp: new Date().toISOString()
  };

  if (file) embed.image = { url: `attachment://${file.filename}` };
  return embed;
}

class UserError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UserError';
  }
}

function isConfiguredGuild(config, interaction) {
  if (!interaction.guild_id) return false;
  return !config.guildId || interaction.guild_id === config.guildId;
}

async function respond(config, interaction, data) {
  return createInteractionResponse(config, interaction, {
    type: 4,
    data: { ...data, flags: 64 }
  });
}

async function defer(config, interaction) {
  return createInteractionResponse(config, interaction, {
    type: 5,
    data: { flags: 64 }
  });
}

async function fail(config, interaction, error) {
  let message = error instanceof UserError
    ? error.message
    : 'No se pudo completar el comando. Inténtalo de nuevo.';

  if (error instanceof DiscordApiError) {
    if (error.status === 413 || error.code === 40005) {
      message = 'El archivo supera el límite de subida del servidor.';
    } else if (error.code === 50035) {
      message = 'Los datos del embed no son válidos. Revisa el título, la descripción y el color.';
    } else if (error.status === 403 || error.code === 50013) {
      message = 'El bot no tiene permisos para enviar mensajes en ese canal.';
    }
  }

  if (!(error instanceof UserError)) {
    console.error('[commands] error:', error.message);
  }

  try {
    await editInteractionResponse(config, interaction, { content: message });
    return;
  } catch {
    // La interaccion puede no haber sido diferida.
  }

  try {
    await respond(config, interaction, { content: message });
  } catch (responseError) {
    console.error('[commands] no se pudo responder a la interacción:', responseError.message);
  }
}

async function downloadAttachment(attachment, maxBytes, label) {
  if (!attachment?.url) throw new UserError(`No se pudo leer el ${label}.`);

  const size = Number(attachment.size) || 0;
  if (size > maxBytes) throw new UserError(`El ${label} supera el límite de ${formatBytes(maxBytes)}.`);

  let response;
  try {
    response = await fetch(attachment.url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(90000)
    });
  } catch {
    throw new UserError(`No se pudo descargar el ${label}.`);
  }

  if (!response.ok) throw new UserError(`No se pudo descargar el ${label} (HTTP ${response.status}).`);

  const length = Number(response.headers.get('content-length')) || 0;
  if (length > maxBytes) throw new UserError(`El ${label} supera el límite de ${formatBytes(maxBytes)}.`);

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > maxBytes) throw new UserError(`El ${label} supera el límite de ${formatBytes(maxBytes)}.`);

  return {
    buffer,
    filename: sanitizeFilename(attachment.filename),
    contentType: attachment.content_type || undefined
  };
}

async function handleSendEmbed(config, interaction) {
  const values = optionMap(interaction.data?.options);
  const channelId = values.canal;

  if (!channelId) throw new UserError('Selecciona un canal de destino.');
  if (!values.titulo || !values.descripcion) throw new UserError('El título y la descripción son obligatorios.');

  const imageProblem = validateImageAttachment(values.imagen);
  if (imageProblem) throw new UserError(imageProblem);

  await defer(config, interaction);

  const file = values.imagen ? await downloadAttachment(values.imagen, MAX_IMAGE_BYTES, 'imagen') : null;
  const embed = buildEmbed(values, file);

  await uploadChannelMessage(config, channelId, {
    content: values.mensaje ? truncate(values.mensaje, 2000) : '',
    embeds: [embed],
    file
  });

  await editInteractionResponse(config, interaction, {
    content: `Embed enviado a <#${channelId}>.`
  });
}

async function handleSendVideo(config, interaction) {
  const values = optionMap(interaction.data?.options);
  const attachment = values.video;
  const problem = validateVideoAttachment(attachment);
  if (problem) throw new UserError(problem);

  const channelId = values.canal || interaction.channel_id;
  if (!channelId) throw new UserError('No se pudo determinar el canal de destino.');

  await defer(config, interaction);

  const file = await downloadAttachment(attachment, MAX_VIDEO_BYTES, 'vídeo');
  await uploadChannelMessage(config, channelId, {
    content: values.mensaje ? truncate(values.mensaje, 2000) : '',
    file
  });

  await editInteractionResponse(config, interaction, {
    content: `Vídeo enviado a <#${channelId}>.`
  });
}

export async function handleInteraction(interaction, { tickets } = {}) {
  if (!interaction) return false;

  if (tickets && (interaction.type === 3 || interaction.type === 2)) {
    const ticketCommand = String(interaction.data?.name || '');
    if (
      interaction.type === 3
      || ticketCommand === 'ticketpanel'
      || ticketCommand === 'bypass'
    ) {
      const handled = await tickets.handleInteraction(interaction);
      if (handled) return true;
      if (interaction.type === 3) return false;
    }
  }

  if (interaction.type !== 2) return false;

  const name = interaction.data?.name;
  if (name !== 'sendembed' && name !== 'sendvideo') return false;

  const config = getConfig();

  if (!isConfiguredGuild(config, interaction)) {
    await respond(config, interaction, { content: 'Este comando solo funciona en el servidor configurado.' }).catch(() => {});
    return true;
  }

  if (!isStaffMember(interaction.member, config.staffRoleId || STAFF_ROLE_ID)) {
    await respond(config, interaction, { content: 'No tienes permiso para usar este comando.' }).catch(() => {});
    return true;
  }

  try {
    if (name === 'sendembed') await handleSendEmbed(config, interaction);
    else await handleSendVideo(config, interaction);
  } catch (error) {
    await fail(config, interaction, error);
  }

  return true;
}

export async function registerCommands(config = getConfig()) {
  if (!config.botToken) throw new Error('Falta DISCORD_BOT_TOKEN');
  const guildId = config.guildId || await resolveGuildId(config);
  const commands = buildCommands();

  await discordRequest(config, `/applications/${config.clientId}/guilds/${guildId}/commands`, {
    method: 'PUT',
    body: commands
  });

  console.log(`[commands] ${commands.length} comandos registrados en ${guildId}`);
  return commands;
}
