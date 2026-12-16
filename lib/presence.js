import { handleInteraction } from './commands.js';
import { getConfig } from './config.js';
import { createModerationService } from './moderation.js';
import { createTicketService } from './tickets.js';
import { createVoiceClient } from './voice.js';

const GATEWAY_URL = 'wss://gateway.discord.gg/?v=10&encoding=json';
const GUILDS_INTENT = 1;
const GUILD_MESSAGES_INTENT = 1 << 9;
export const MESSAGE_CONTENT_INTENT = 1 << 15;
export const GATEWAY_INTENTS = GUILDS_INTENT | GUILD_MESSAGES_INTENT | MESSAGE_CONTENT_INTENT;

export const PRESENCE_ACTIVITY = 'Codnig';
export const PRESENCE_STATE = 'BOT:ONLINE';
export const DEFAULT_GUILD_ID = '1496871517471113227';
export const DEFAULT_VOICE_CHANNEL_ID = '1505464163252572342';

const RECONNECT_BASE_MS = 2000;
const RECONNECT_MAX_MS = 60000;

let socket = null;
let heartbeatTimer = null;
let reconnectTimer = null;
let sequence = null;
let awaitingHeartbeatAck = false;
let reconnectAttempts = 0;
let stopped = true;
let currentToken = '';
let currentGuildId = '';
let currentVoiceChannelId = '';
let currentSessionId = '';
let selfId = '';
let voice = null;
let voiceJoinTimer = null;
let moderation = null;
let tickets = null;

export function buildPresence() {
  return {
    since: null,
    status: 'online',
    afk: false,
    activities: [
      {
        name: PRESENCE_ACTIVITY,
        type: 0,
        state: PRESENCE_STATE
      },
      {
        name: 'Custom Status',
        type: 4,
        state: PRESENCE_STATE
      }
    ]
  };
}

export function buildIdentify(token) {
  return {
    op: 2,
    d: {
      token,
      intents: GATEWAY_INTENTS,
      properties: {
        os: 'linux',
        browser: 'MostHatedVerify',
        device: 'MostHatedVerify'
      },
      presence: buildPresence()
    }
  };
}

function send(payload) {
  if (!socket || socket.readyState !== 1) return false;
  socket.send(JSON.stringify(payload));
  return true;
}

export function buildVoiceState(guildId, channelId) {
  return {
    op: 4,
    d: {
      guild_id: guildId,
      channel_id: channelId,
      self_mute: true,
      self_deaf: true
    }
  };
}

function joinVoice() {
  if (!currentGuildId || !currentVoiceChannelId) return;
  if (voice) {
    voice.join({
      guildId: currentGuildId,
      channelId: currentVoiceChannelId,
      userId: selfId,
      sessionId: currentSessionId,
      sendGateway: send,
      rejoin: () => joinVoice()
    });
  } else {
    send(buildVoiceState(currentGuildId, currentVoiceChannelId));
  }
  console.log(`[presence] uniéndose al canal de voz ${currentVoiceChannelId}`);
}

function scheduleJoinVoice(delayMs = 3000) {
  if (stopped) return;
  if (voiceJoinTimer) clearTimeout(voiceJoinTimer);
  voiceJoinTimer = setTimeout(() => {
    voiceJoinTimer = null;
    if (!stopped) joinVoice();
  }, delayMs);
}

function clearHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  awaitingHeartbeatAck = false;
}

function scheduleReconnect() {
  if (stopped || reconnectTimer) return;

  const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * (2 ** reconnectAttempts));
  reconnectAttempts += 1;

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, delay);

  console.log(`[presence] reconectando en ${Math.round(delay / 1000)}s`);
}

function startHeartbeat(intervalMs) {
  clearHeartbeat();

  heartbeatTimer = setInterval(() => {
    if (awaitingHeartbeatAck) {
      console.error('[presence] heartbeat sin respuesta, reconectando');
      socket?.close(4000, 'heartbeat timeout');
      return;
    }

    awaitingHeartbeatAck = true;
    send({ op: 1, d: sequence });
  }, intervalMs);
}

function handleMessage(raw) {
  let packet;
  try {
    packet = JSON.parse(String(raw));
  } catch {
    return;
  }

  if (packet.s === null || packet.s === undefined) {
    // keep the last sequence
  } else {
    sequence = packet.s;
  }

  switch (packet.op) {
    case 10: {
      const interval = Number(packet.d?.heartbeat_interval) || 41250;
      startHeartbeat(interval);
      send(buildIdentify(currentToken));
      break;
    }
    case 11:
      awaitingHeartbeatAck = false;
      break;
    case 7:
      console.log('[presence] Discord pide reconexion');
      socket?.close(4000, 'reconnect requested');
      break;
    case 9:
      console.log('[presence] sesion invalida, reconectando');
      socket?.close(4000, 'invalid session');
      break;
    case 0:
      if (packet.t === 'READY') {
        reconnectAttempts = 0;
        const user = packet.d?.user;
        selfId = String(user?.id || '');
        currentSessionId = String(packet.d?.session_id || '');
        console.log(`[presence] conectado como ${user?.username || 'bot'} (${user?.id || 'sin id'})`);
        console.log(`[presence] estado: ${PRESENCE_STATE} | actividad: Jugando a ${PRESENCE_ACTIVITY}`);
        scheduleJoinVoice(3000);
        const moderationReady = moderation?.start({ botId: user?.id }).catch((error) => {
          console.error('[presence] no se pudo activar la moderacion:', error.message);
        });
        const ticketsReady = tickets?.start({ botId: user?.id }).catch((error) => {
          console.error('[presence] no se pudo activar el sistema de tickets:', error.message);
        });
        Promise.allSettled([moderationReady, ticketsReady]).then(() => {
          moderation?.refresh().catch((error) => {
            console.error('[presence] no se pudo refrescar la moderacion:', error.message);
          });
        });
      }
      if (packet.t === 'RESUMED') {
        console.log('[presence] sesion reanudada');
        scheduleJoinVoice(1500);
      }
      if (packet.t === 'VOICE_STATE_UPDATE') {
        if (
          String(packet.d?.guild_id || '') === String(currentGuildId)
          && String(packet.d?.user_id || '') === selfId
        ) {
          currentSessionId = String(packet.d?.session_id || currentSessionId);
          voice?.handleVoiceStateUpdate(packet.d);
        }
      }
      if (packet.t === 'VOICE_SERVER_UPDATE') {
        if (String(packet.d?.guild_id || '') === String(currentGuildId)) {
          voice?.handleVoiceServerUpdate(packet.d);
        }
      }
      if (packet.t === 'INTERACTION_CREATE') {
        handleInteraction(packet.d, { tickets }).catch((error) => {
          console.error('[presence] error al procesar la interaccion:', error.message);
        });
      }
      if (packet.t === 'MESSAGE_CREATE') {
        moderation?.handleMessageCreate(packet.d).catch((error) => {
          console.error('[presence] error en la moderacion de mensajes:', error.message);
        });
        tickets?.handleMessageCreate(packet.d).catch((error) => {
          console.error('[presence] error en el asistente de tickets:', error.message);
        });
      }
      if (packet.t === 'CHANNEL_CREATE') {
        moderation?.handleChannelCreate(packet.d);
        tickets?.handleChannelCreate(packet.d);
      }
      if (packet.t === 'CHANNEL_UPDATE') {
        moderation?.handleChannelUpdate(packet.d);
        tickets?.handleChannelUpdate(packet.d);
      }
      if (packet.t === 'CHANNEL_DELETE') {
        moderation?.handleChannelDelete(packet.d).catch((error) => {
          console.error('[presence] error en la proteccion de canales:', error.message);
        });
        tickets?.handleChannelDelete(packet.d);
      }
      break;
    case 1:
      send({ op: 1, d: sequence });
      break;
    default:
      break;
  }
}

function connect() {
  if (stopped) return;
  if (typeof WebSocket === 'undefined') {
    console.error('[presence] este runtime de Node no tiene WebSocket; el bot no aparecera online');
    return;
  }

  clearHeartbeat();

  let ws;
  try {
    ws = new WebSocket(GATEWAY_URL);
  } catch (error) {
    console.error('[presence] no se pudo abrir el gateway:', error.message);
    scheduleReconnect();
    return;
  }

  socket = ws;

  ws.addEventListener('open', () => {
    reconnectAttempts = 0;
  });

  ws.addEventListener('message', (event) => {
    handleMessage(event.data);
  });

  ws.addEventListener('error', () => {
    console.error('[presence] error de conexion con el gateway');
  });

  ws.addEventListener('close', (event) => {
    if (socket === ws) socket = null;
    clearHeartbeat();
    voice?.reset();
    if (!stopped) {
      console.log(`[presence] gateway cerrado (${event.code || 'sin codigo'})`);
      scheduleReconnect();
    }
  });
}

export function startPresence({ botToken, guildId, voiceChannelId } = {}) {
  if (process.env.DISCORD_PRESENCE === '0') {
    console.log('[presence] desactivado por DISCORD_PRESENCE=0');
    return;
  }
  if (!botToken) {
    console.log('[presence] sin token; no se conecta al gateway');
    return;
  }
  if (!stopped) return;

  stopped = false;
  currentToken = botToken;
  currentGuildId = guildId || process.env.DISCORD_GUILD_ID || DEFAULT_GUILD_ID;
  currentVoiceChannelId = voiceChannelId || process.env.DISCORD_VOICE_CHANNEL_ID || DEFAULT_VOICE_CHANNEL_ID;
  sequence = null;
  reconnectAttempts = 0;
  selfId = '';
  currentSessionId = '';
  if (voiceJoinTimer) {
    clearTimeout(voiceJoinTimer);
    voiceJoinTimer = null;
  }
  voice?.stop();
  voice = createVoiceClient();
  const config = getConfig();
  moderation = createModerationService({
    config,
    guildId: currentGuildId
  });
  tickets = createTicketService({
    config,
    guildId: currentGuildId
  });
  connect();
}

export function stopPresence() {
  stopped = true;
  currentToken = '';
  currentGuildId = '';
  currentVoiceChannelId = '';
  currentSessionId = '';
  selfId = '';
  voice?.stop();
  voice = null;
  moderation?.stop();
  moderation = null;
  tickets?.stop();
  tickets = null;
  clearHeartbeat();

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  if (voiceJoinTimer) {
    clearTimeout(voiceJoinTimer);
    voiceJoinTimer = null;
  }

  if (socket) {
    const ws = socket;
    socket = null;
    try {
      ws.close(1000, 'shutdown');
    } catch {
      // ignore
    }
  }
}
