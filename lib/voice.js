import dgram from 'node:dgram';

let defaultDavey = null;
try {
  const mod = await import('@snazzah/davey');
  defaultDavey = { ...mod, ...(mod.default || {}) };
} catch (error) {
  console.warn('[voice] @snazzah/davey no esta disponible; DAVE quedara deshabilitado:', error?.message || error);
}

const VOICE_GATEWAY_VERSION = 8;
const DEFAULT_RECONNECT_BASE_MS = 2000;
const DEFAULT_RECONNECT_MAX_MS = 60000;
const DEFAULT_DISCOVERY_TIMEOUT_MS = 8000;

const DAVE_OP = {
  EXTERNAL_SENDER: 25,
  KEY_PACKAGE: 26,
  PROPOSALS: 27,
  COMMIT_WELCOME: 28,
  ANNOUNCE_COMMIT_TRANSITION: 29,
  WELCOME: 30
};

const NO_RECONNECT_CODES = new Set([4004, 4011, 4014, 4017, 4021, 4022]);

const PREFERRED_MODES = [
  'aead_xchacha20_poly1305_rtpsize',
  'aead_aes256_gcm_rtpsize',
  'xsalsa20_poly1305',
  'xsalsa20_poly1305_suffix',
  'xsalsa20_poly1305_lite'
];

export function buildVoiceIdentify({
  guildId,
  userId,
  sessionId,
  token,
  maxDaveProtocolVersion = 0
} = {}) {
  return {
    op: 0,
    d: {
      server_id: String(guildId || ''),
      user_id: String(userId || ''),
      session_id: String(sessionId || ''),
      token: String(token || ''),
      max_dave_protocol_version: Number(maxDaveProtocolVersion) || 0
    }
  };
}

export function buildVoiceHeartbeat(sequence = 0, timestamp = Date.now()) {
  return {
    op: 3,
    d: {
      t: timestamp,
      seq_ack: Number(sequence) || 0
    }
  };
}

export function chooseVoiceMode(modes = []) {
  const available = Array.isArray(modes) ? modes.map(String) : [];
  return PREFERRED_MODES.find((mode) => available.includes(mode)) || available[0] || '';
}

export function buildSelectProtocol({ address, port, mode } = {}) {
  return {
    op: 1,
    d: {
      protocol: 'udp',
      data: {
        address: String(address || ''),
        port: Number(port) || 0,
        mode: String(mode || '')
      }
    }
  };
}

export function buildIpDiscoveryPacket(ssrc) {
  const packet = Buffer.alloc(74);
  packet.writeUInt16BE(1, 0);
  packet.writeUInt16BE(70, 2);
  packet.writeUInt32BE(Number(ssrc) >>> 0, 4);
  return packet;
}

export function parseIpDiscoveryResponse(packet) {
  if (!Buffer.isBuffer(packet) || packet.length < 74) return null;
  if (packet.readUInt16BE(0) !== 2) return null;

  const addressEnd = packet.indexOf(0, 8);
  const end = addressEnd === -1 ? 72 : addressEnd;
  const address = packet.subarray(8, end).toString('ascii').trim();
  if (!address) return null;

  return {
    address,
    port: packet.readUInt16BE(72)
  };
}

function voiceUrl(endpoint) {
  const clean = String(endpoint || '').replace(/^wss?:\/\//i, '').replace(/\/+$/, '');
  return `wss://${clean}/?v=${VOICE_GATEWAY_VERSION}`;
}

function toBuffer(data) {
  if (!data) return null;
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  return null;
}

export function createVoiceClient({
  WebSocketImpl = globalThis.WebSocket,
  dgramImpl = dgram,
  daveyImpl = defaultDavey,
  logger = console,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
  reconnectBaseMs = DEFAULT_RECONNECT_BASE_MS,
  reconnectMaxMs = DEFAULT_RECONNECT_MAX_MS,
  discoveryTimeoutMs = DEFAULT_DISCOVERY_TIMEOUT_MS
} = {}) {
  let socket = null;
  let udp = null;
  let heartbeatTimer = null;
  let reconnectTimer = null;
  let discoveryTimer = null;
  let reconnectAttempts = 0;
  let stopped = false;
  let lastSequence = 0;
  let identity = {};
  let server = null;

  const DAVESession = daveyImpl?.DAVESession;
  const maxDaveProtocolVersion = DAVESession
    ? (Number(daveyImpl.DAVE_PROTOCOL_VERSION) || 1)
    : 0;

  let daveSession = null;
  let daveProtocolVersion = 0;
  let daveDowngraded = false;
  let daveExternalSender = null;
  const davePendingTransitions = new Map();

  function clearHeartbeat() {
    if (heartbeatTimer) {
      clearIntervalFn(heartbeatTimer);
      heartbeatTimer = null;
    }
  }

  function clearDiscovery() {
    if (discoveryTimer) {
      clearTimeoutFn(discoveryTimer);
      discoveryTimer = null;
    }
  }

  function closeUdp() {
    clearDiscovery();
    if (!udp) return;
    const current = udp;
    udp = null;
    try {
      current.close();
    } catch {
      // ignore
    }
  }

  function closeSocket() {
    clearHeartbeat();
    if (!socket) return;
    const current = socket;
    socket = null;
    try {
      current.close();
    } catch {
      // ignore
    }
  }

  function resetDave() {
    daveSession = null;
    daveProtocolVersion = 0;
    daveDowngraded = false;
    daveExternalSender = null;
    davePendingTransitions.clear();
  }

  function scheduleReconnect() {
    if (stopped || reconnectTimer) return;
    const delay = Math.min(reconnectMaxMs, reconnectBaseMs * (2 ** reconnectAttempts));
    reconnectAttempts += 1;
    reconnectTimer = setTimeoutFn(() => {
      reconnectTimer = null;
      if (stopped) return;
      const currentIdentity = identity;
      logger.warn?.('[voice] reconectando al canal de voz');
      identity = {};
      server = null;
      resetDave();
      onRejoin?.(currentIdentity);
    }, delay);
  }

  let onRejoin = null;

  function send(payload) {
    if (!socket || socket.readyState !== 1) return false;
    try {
      socket.send(JSON.stringify(payload));
      return true;
    } catch (error) {
      logger.warn?.('[voice] no se pudo enviar al gateway de voz:', error?.message || error);
      return false;
    }
  }

  function sendBinary(op, payload) {
    if (!socket || socket.readyState !== 1) return false;
    try {
      const header = Buffer.from([Number(op) & 0xff]);
      const body = Buffer.from(payload || []);
      socket.send(Buffer.concat([header, body]));
      return true;
    } catch (error) {
      logger.warn?.('[voice] no se pudo enviar el paquete DAVE:', error?.message || error);
      return false;
    }
  }

  function startHeartbeat(intervalMs) {
    clearHeartbeat();
    const interval = Number(intervalMs) || 41250;
    heartbeatTimer = setIntervalFn(() => {
      send(buildVoiceHeartbeat(lastSequence));
    }, interval);
    heartbeatTimer?.unref?.();
  }

  function selectProtocol(ready) {
    if (!ready?.ip || !ready?.port) {
      logger.warn?.('[voice] el servidor de voz no entrego IP/puerto UDP');
      scheduleReconnect();
      return;
    }

    closeUdp();
    const mode = chooseVoiceMode(ready.modes);
    if (!mode) {
      logger.warn?.('[voice] el servidor de voz no ofrecio un modo de cifrado compatible');
      scheduleReconnect();
      return;
    }

    const current = dgramImpl.createSocket('udp4');
    udp = current;

    const fail = (message) => {
      if (udp !== current) return;
      logger.warn?.('[voice]', message);
      closeUdp();
      scheduleReconnect();
    };

    current.on('error', (error) => fail(error?.message || error));
    current.on('message', (packet) => {
      if (udp !== current) return;
      const discovered = parseIpDiscoveryResponse(packet);
      if (!discovered) return;
      clearDiscovery();
      send(buildSelectProtocol({ ...discovered, mode }));
      logger.log(`[voice] protocolo UDP seleccionado (${discovered.address}:${discovered.port}, ${mode})`);
    });

    const packet = buildIpDiscoveryPacket(ready.ssrc);
    current.send(packet, Number(ready.port), String(ready.ip), (error) => {
      if (error) fail(error.message);
    });

    discoveryTimer = setTimeoutFn(() => {
      fail('tiempo de espera agotado en el descubrimiento UDP');
    }, discoveryTimeoutMs);
    discoveryTimer?.unref?.();
  }

  function initDaveSession(version) {
    if (!DAVESession) {
      if (Number(version) > 0) {
        logger.warn?.('[voice] el canal exige DAVE y @snazzah/davey no esta disponible');
      }
      return;
    }

    daveProtocolVersion = Number(version) || 0;

    if (daveProtocolVersion > 0) {
      try {
        if (daveSession) {
          daveSession.reinit(daveProtocolVersion, identity.userId, identity.channelId);
        } else {
          daveSession = new DAVESession(daveProtocolVersion, identity.userId, identity.channelId);
        }

        if (daveDowngraded) daveSession.setPassthroughMode(true);
        if (daveExternalSender) daveSession.setExternalSender(daveExternalSender);

        sendBinary(DAVE_OP.KEY_PACKAGE, Buffer.from(daveSession.getSerializedKeyPackage()));
        logger.log(`[voice] DAVE inicializado (v${daveProtocolVersion}); key package enviado`);
      } catch (error) {
        logger.warn?.('[voice] no se pudo inicializar DAVE:', error?.message || error);
      }
      return;
    }

    try {
      daveSession?.reset();
      daveSession?.setPassthroughMode(true);
    } catch {
      // ignore
    }
    logger.log('[voice] DAVE desactivado (modo transporte)');
  }

  function executeDaveTransition(transitionId) {
    const id = Number(transitionId) || 0;
    const pending = davePendingTransitions.get(id);
    if (pending === undefined) {
      logger.warn?.(`[voice] transicion DAVE ${id} sin preparacion pendiente`);
      return;
    }

    if (id !== 0) {
      try {
        daveSession?.executeTransition(id);
      } catch (error) {
        logger.warn?.('[voice] no se pudo ejecutar la transicion DAVE:', error?.message || error);
      }
    }

    const previous = daveProtocolVersion;
    daveProtocolVersion = pending;
    if (previous !== daveProtocolVersion && daveProtocolVersion === 0) {
      daveDowngraded = true;
      logger.log('[voice] DAVE degradado a modo transporte');
    } else if (id > 0 && daveDowngraded && daveProtocolVersion > 0) {
      daveDowngraded = false;
      try {
        daveSession?.setPassthroughMode(false, 10);
      } catch {
        // ignore
      }
      logger.log('[voice] DAVE reactivado');
    }

    davePendingTransitions.delete(id);
  }

  function handleDaveBinary(op, payload) {
    if (!daveSession) return;

    switch (op) {
      case DAVE_OP.EXTERNAL_SENDER: {
        daveExternalSender = Buffer.from(payload);
        try {
          daveSession.setExternalSender(payload);
          logger.log('[voice] DAVE external sender recibido');
        } catch (error) {
          logger.warn?.('[voice] external sender DAVE invalido:', error?.message || error);
        }
        break;
      }
      case DAVE_OP.PROPOSALS: {
        if (payload.length < 1) return;
        const operation = payload.readUInt8(0);
        try {
          const result = daveSession.processProposals(operation, payload.subarray(1));
          if (result?.commit) {
            const commit = Buffer.from(result.commit);
            const welcome = result.welcome ? Buffer.from(result.welcome) : null;
            sendBinary(DAVE_OP.COMMIT_WELCOME, welcome ? Buffer.concat([commit, welcome]) : commit);
            logger.log('[voice] DAVE propuestas procesadas; commit enviado');
          }
        } catch (error) {
          logger.warn?.('[voice] no se pudieron procesar las propuestas DAVE:', error?.message || error);
        }
        break;
      }
      case DAVE_OP.ANNOUNCE_COMMIT_TRANSITION: {
        if (payload.length < 3) return;
        const transitionId = payload.readUInt16BE(0);
        try {
          if (daveSession.processCommit(payload.subarray(2)) === false) return;
          daveSession.prepareTransition(transitionId, daveSession.protocolVersion);
          if (transitionId !== 0) {
            davePendingTransitions.set(transitionId, daveProtocolVersion);
            send({ op: 23, d: { transition_id: transitionId } });
          }
          logger.log(`[voice] DAVE commit procesado (transicion ${transitionId})`);
        } catch (error) {
          logger.warn?.('[voice] commit DAVE invalido:', error?.message || error);
        }
        break;
      }
      case DAVE_OP.WELCOME: {
        if (payload.length < 3) return;
        const transitionId = payload.readUInt16BE(0);
        try {
          daveSession.processWelcome(payload.subarray(2));
          daveSession.prepareTransition(transitionId, daveSession.protocolVersion);
          if (transitionId !== 0) {
            davePendingTransitions.set(transitionId, daveProtocolVersion);
            send({ op: 23, d: { transition_id: transitionId } });
          }
          logger.log(`[voice] DAVE welcome procesado (transicion ${transitionId})`);
        } catch (error) {
          logger.warn?.('[voice] welcome DAVE invalido:', error?.message || error);
        }
        break;
      }
      default:
        break;
    }
  }

  function handleVoiceBinary(raw) {
    const buffer = toBuffer(raw);
    if (!buffer || buffer.length < 3) return;

    const sequenceNumber = buffer.readUInt16BE(0);
    const op = buffer.readUInt8(2);
    if (Number.isFinite(sequenceNumber)) lastSequence = sequenceNumber;

    handleDaveBinary(op, buffer.subarray(3));
  }

  function handleVoiceJson(packet) {
    if (Number.isFinite(packet.seq)) lastSequence = packet.seq;

    switch (Number(packet.op)) {
      case 8: {
        const interval = Number(packet.d?.heartbeat_interval) || 41250;
        startHeartbeat(interval);
        send(buildVoiceIdentify({
          guildId: identity.guildId,
          userId: identity.userId,
          sessionId: identity.sessionId,
          token: server?.token,
          maxDaveProtocolVersion
        }));
        break;
      }
      case 2:
        selectProtocol(packet.d);
        break;
      case 4:
        logger.log('[voice] conexion de voz establecida');
        initDaveSession(packet.d?.dave_protocol_version);
        break;
      case 21: {
        const transitionId = Number(packet.d?.transition_id) || 0;
        const version = Number(packet.d?.protocol_version) || 0;
        davePendingTransitions.set(transitionId, version);
        try {
          daveSession?.prepareTransition(transitionId, version);
        } catch (error) {
          logger.warn?.('[voice] no se pudo preparar la transicion DAVE:', error?.message || error);
        }

        if (transitionId === 0) {
          executeDaveTransition(0);
        } else {
          if (version === 0) {
            try {
              daveSession?.setPassthroughMode(true);
            } catch {
              // ignore
            }
          }
          send({ op: 23, d: { transition_id: transitionId } });
        }
        break;
      }
      case 22:
        executeDaveTransition(packet.d?.transition_id);
        break;
      case 24: {
        const epoch = Number(packet.d?.epoch) || 0;
        if (epoch === 1) {
          const version = Number(packet.d?.protocol_version) || maxDaveProtocolVersion;
          logger.log(`[voice] DAVE prepare epoch 1 (v${version})`);
          initDaveSession(version);
        }
        break;
      }
      case 6:
        break;
      default:
        break;
    }
  }

  function handleVoiceMessage(raw) {
    if (typeof raw === 'string') {
      try {
        handleVoiceJson(JSON.parse(raw));
      } catch {
        // ignore malformed payloads
      }
      return;
    }

    if (typeof Blob !== 'undefined' && raw instanceof Blob) {
      raw.arrayBuffer()
        .then((buffer) => handleVoiceBinary(buffer))
        .catch(() => {});
      return;
    }

    handleVoiceBinary(raw);
  }

  function connect() {
    if (stopped) return;
    if (!server?.token || !server?.endpoint) return;
    if (!identity.guildId || !identity.userId || !identity.sessionId) {
      logger.warn?.('[voice] faltan datos de sesion para conectar al servidor de voz');
      return;
    }
    if (typeof WebSocketImpl !== 'function') {
      logger.warn?.('[voice] este runtime no tiene WebSocket; no se puede conectar la voz');
      return;
    }

    closeSocket();
    closeUdp();
    resetDave();

    let ws;
    try {
      ws = new WebSocketImpl(voiceUrl(server.endpoint));
    } catch (error) {
      logger.warn?.('[voice] no se pudo abrir el socket de voz:', error?.message || error);
      scheduleReconnect();
      return;
    }

    socket = ws;
    reconnectAttempts = 0;
    try {
      ws.binaryType = 'arraybuffer';
    } catch {
      // ignore
    }

    ws.addEventListener('message', (event) => handleVoiceMessage(event.data));
    ws.addEventListener('error', () => {
      logger.warn?.('[voice] error en el socket de voz');
    });
    ws.addEventListener('close', (event) => {
      if (socket !== ws) return;
      socket = null;
      clearHeartbeat();
      closeUdp();
      resetDave();
      if (stopped) return;

      const code = Number(event?.code) || 0;
      logger.warn?.(`[voice] socket de voz cerrado (${event?.code || 'sin codigo'})`);
      if (NO_RECONNECT_CODES.has(code)) {
        logger.warn?.('[voice] Discord rechazo la conexion de voz; no se reintenta automaticamente');
        return;
      }
      scheduleReconnect();
    });
  }

  function join({ guildId, channelId, userId, sessionId, sendGateway, rejoin } = {}) {
    stopped = false;
    identity = {
      guildId: String(guildId || ''),
      channelId: String(channelId || ''),
      userId: String(userId || ''),
      sessionId: String(sessionId || '')
    };
    onRejoin = typeof rejoin === 'function' ? rejoin : null;

    if (sendGateway) {
      sendGateway({
        op: 4,
        d: {
          guild_id: identity.guildId,
          channel_id: identity.channelId,
          self_mute: true,
          self_deaf: true
        }
      });
    }

    if (reconnectTimer) {
      clearTimeoutFn(reconnectTimer);
      reconnectTimer = null;
    }

    return identity;
  }

  function handleVoiceServerUpdate(payload) {
    if (!payload?.endpoint || !payload?.token) return;
    server = {
      endpoint: String(payload.endpoint),
      token: String(payload.token)
    };
    connect();
  }

  function handleVoiceStateUpdate(payload) {
    if (!payload) return;
    if (String(payload.user_id || '') !== identity.userId) return;
    if (payload.session_id) identity.sessionId = String(payload.session_id);
    if (!payload.channel_id) {
      scheduleReconnect();
    }
  }

  function reset() {
    if (reconnectTimer) {
      clearTimeoutFn(reconnectTimer);
      reconnectTimer = null;
    }
    server = null;
    closeSocket();
    closeUdp();
    resetDave();
  }

  function stop() {
    stopped = true;
    reset();
    onRejoin = null;
  }

  return {
    join,
    reset,
    stop,
    handleVoiceServerUpdate,
    handleVoiceStateUpdate
  };
}
