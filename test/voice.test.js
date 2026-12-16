import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIpDiscoveryPacket,
  buildSelectProtocol,
  buildVoiceHeartbeat,
  buildVoiceIdentify,
  chooseVoiceMode,
  createVoiceClient,
  parseIpDiscoveryResponse
} from '../lib/voice.js';

class FakeWebSocket {
  static instances = [];

  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.sent = [];
    this.listeners = new Map();
    FakeWebSocket.instances.push(this);
  }

  addEventListener(type, listener) {
    const list = this.listeners.get(type) || [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  emit(type, event) {
    for (const listener of this.listeners.get(type) || []) listener(event);
  }

  open() {
    this.readyState = 1;
    this.emit('open', {});
  }

  message(payload) {
    this.emit('message', { data: JSON.stringify(payload) });
  }

  binary(payload) {
    this.emit('message', { data: Buffer.from(payload) });
  }

  send(raw) {
    if (typeof raw === 'string') {
      this.sent.push(JSON.parse(raw));
    } else {
      this.sent.push(Buffer.from(raw));
    }
  }

  close() {
    this.readyState = 3;
    this.emit('close', { code: 1000 });
  }
}

function createFakeUdp() {
  const socket = {
    closed: false,
    sent: null,
    listeners: new Map(),
    on(type, listener) {
      this.listeners.set(type, listener);
    },
    emit(type, ...args) {
      this.listeners.get(type)?.(...args);
    },
    send(packet, port, address, callback) {
      this.sent = { packet, port, address };
      const response = Buffer.alloc(74);
      response.writeUInt16BE(2, 0);
      response.writeUInt16BE(70, 2);
      response.writeUInt32BE(packet.readUInt32BE(4), 4);
      response.write('203.0.113.9', 8, 'ascii');
      response.writeUInt16BE(5555, 72);
      this.emit('message', response);
      callback?.(null);
    },
    close() {
      this.closed = true;
    }
  };
  return socket;
}

function createFakeDavey() {
  const calls = [];
  let session = null;

  class FakeDaveSession {
    constructor(version, userId, channelId) {
      this.protocolVersion = version;
      this.externalSender = null;
      session = this;
      calls.push(['constructor', version, userId, channelId]);
    }

    reinit(version, userId, channelId) {
      this.protocolVersion = version;
      calls.push(['reinit', version, userId, channelId]);
    }

    getSerializedKeyPackage() {
      calls.push(['keyPackage']);
      return Buffer.from([1, 2, 3]);
    }

    setExternalSender(sender) {
      this.externalSender = Buffer.from(sender);
      calls.push(['externalSender', Buffer.from(sender)]);
    }

    setPassthroughMode(...args) {
      calls.push(['passthrough', ...args]);
    }

    processProposals(operation, proposals) {
      calls.push(['proposals', operation, Buffer.from(proposals)]);
      return { commit: Buffer.from([9]), welcome: Buffer.from([8]) };
    }

    processCommit(commit) {
      calls.push(['commit', Buffer.from(commit)]);
      return true;
    }

    processWelcome(welcome) {
      calls.push(['welcome', Buffer.from(welcome)]);
    }

    prepareTransition(transitionId, version) {
      calls.push(['prepare', transitionId, version]);
    }

    executeTransition(transitionId) {
      calls.push(['execute', transitionId]);
    }

    reset() {
      calls.push(['reset']);
    }
  }

  return {
    davey: { DAVE_PROTOCOL_VERSION: 1, DAVESession: FakeDaveSession },
    calls,
    getSession: () => session
  };
}

test('construye y valida el handshake de voz', () => {
  const identify = buildVoiceIdentify({
    guildId: 'g1',
    userId: 'u1',
    sessionId: 's1',
    token: 'token'
  });
  assert.equal(identify.op, 0);
  assert.deepEqual(identify.d, {
    server_id: 'g1',
    user_id: 'u1',
    session_id: 's1',
    token: 'token',
    max_dave_protocol_version: 0
  });

  const identifyDave = buildVoiceIdentify({
    guildId: 'g1',
    userId: 'u1',
    sessionId: 's1',
    token: 'token',
    maxDaveProtocolVersion: 1
  });
  assert.equal(identifyDave.d.max_dave_protocol_version, 1);

  assert.deepEqual(buildVoiceHeartbeat(12, 5000), {
    op: 3,
    d: { t: 5000, seq_ack: 12 }
  });

  assert.equal(chooseVoiceMode(['aead_aes256_gcm_rtpsize']), 'aead_aes256_gcm_rtpsize');
  assert.equal(chooseVoiceMode(['modo-raro', 'aead_xchacha20_poly1305_rtpsize']), 'aead_xchacha20_poly1305_rtpsize');
  assert.equal(chooseVoiceMode([]), '');

  const packet = buildIpDiscoveryPacket(123);
  assert.equal(packet.length, 74);
  assert.equal(packet.readUInt16BE(0), 1);
  assert.equal(packet.readUInt16BE(2), 70);
  assert.equal(packet.readUInt32BE(4), 123);

  const response = Buffer.alloc(74);
  response.writeUInt16BE(2, 0);
  response.writeUInt16BE(70, 2);
  response.write('203.0.113.9', 8, 'ascii');
  response.writeUInt16BE(5555, 72);
  assert.deepEqual(parseIpDiscoveryResponse(response), { address: '203.0.113.9', port: 5555 });
  assert.equal(parseIpDiscoveryResponse(Buffer.alloc(10)), null);

  assert.deepEqual(buildSelectProtocol({ address: '203.0.113.9', port: 5555, mode: 'xsalsa20_poly1305' }), {
    op: 1,
    d: {
      protocol: 'udp',
      data: { address: '203.0.113.9', port: 5555, mode: 'xsalsa20_poly1305' }
    }
  });
});

test('el cliente de voz completa el handshake y mantiene el heartbeat', () => {
  FakeWebSocket.instances = [];
  const gateway = [];
  const udp = createFakeUdp();
  const intervals = [];

  const client = createVoiceClient({
    WebSocketImpl: FakeWebSocket,
    dgramImpl: {
      createSocket: () => udp
    },
    daveyImpl: null,
    logger: { log() {}, warn() {}, error() {} },
    setTimeoutFn: () => ({ unref() {} }),
    clearTimeoutFn: () => {},
    setIntervalFn: (callback, ms) => {
      intervals.push({ callback, ms });
      return { unref() {} };
    },
    clearIntervalFn: () => {}
  });

  client.join({
    guildId: 'g1',
    channelId: 'c1',
    userId: 'u1',
    sessionId: 's1',
    sendGateway: (payload) => gateway.push(payload)
  });

  assert.deepEqual(gateway[0], {
    op: 4,
    d: { guild_id: 'g1', channel_id: 'c1', self_mute: true, self_deaf: true }
  });

  client.handleVoiceServerUpdate({
    guild_id: 'g1',
    endpoint: 'voice.example:2048',
    token: 'voice-token'
  });

  const socket = FakeWebSocket.instances[0];
  assert.equal(socket.url, 'wss://voice.example:2048/?v=8');
  socket.open();
  socket.message({ op: 8, d: { heartbeat_interval: 40000 } });
  assert.deepEqual(socket.sent[0], {
    op: 0,
    d: {
      server_id: 'g1',
      user_id: 'u1',
      session_id: 's1',
      token: 'voice-token',
      max_dave_protocol_version: 0
    }
  });
  assert.equal(intervals.length, 1);
  assert.equal(intervals[0].ms, 40000);

  socket.message({
    op: 2,
    seq: 3,
    d: {
      ssrc: 123,
      ip: '127.0.0.1',
      port: 5000,
      modes: ['aead_xchacha20_poly1305_rtpsize']
    }
  });

  assert.equal(udp.sent.port, 5000);
  assert.equal(udp.sent.address, '127.0.0.1');
  assert.deepEqual(socket.sent.at(-1), {
    op: 1,
    d: {
      protocol: 'udp',
      data: {
        address: '203.0.113.9',
        port: 5555,
        mode: 'aead_xchacha20_poly1305_rtpsize'
      }
    }
  });

  intervals[0].callback();
  assert.deepEqual(socket.sent.at(-1), {
    op: 3,
    d: { t: socket.sent.at(-1).d.t, seq_ack: 3 }
  });

  client.stop();
  assert.equal(udp.closed, true);
});

test('el cliente de voz completa el handshake DAVE', () => {
  FakeWebSocket.instances = [];
  const udp = createFakeUdp();
  const { davey, calls, getSession } = createFakeDavey();

  const client = createVoiceClient({
    WebSocketImpl: FakeWebSocket,
    dgramImpl: {
      createSocket: () => udp
    },
    daveyImpl: davey,
    logger: { log() {}, warn() {}, error() {} },
    setTimeoutFn: () => ({ unref() {} }),
    clearTimeoutFn: () => {},
    setIntervalFn: () => ({ unref() {} }),
    clearIntervalFn: () => {}
  });

  client.join({
    guildId: 'g1',
    channelId: 'c1',
    userId: 'u1',
    sessionId: 's1',
    sendGateway: () => {}
  });
  client.handleVoiceServerUpdate({
    guild_id: 'g1',
    endpoint: 'voice.example:2048',
    token: 'voice-token'
  });

  const socket = FakeWebSocket.instances[0];
  socket.open();
  socket.message({ op: 8, d: { heartbeat_interval: 40000 } });
  assert.equal(socket.sent[0].d.max_dave_protocol_version, 1);

  socket.message({
    op: 4,
    d: {
      mode: 'aead_xchacha20_poly1305_rtpsize',
      secret_key: [],
      dave_protocol_version: 1
    }
  });

  assert.deepEqual(calls[0], ['constructor', 1, 'u1', 'c1']);
  const keyPackage = socket.sent.find((packet) => Buffer.isBuffer(packet) && packet[0] === 26);
  assert.ok(keyPackage, 'debe enviar el key package DAVE');
  assert.deepEqual([...keyPackage.subarray(1)], [1, 2, 3]);

  socket.binary(Buffer.concat([Buffer.from([0, 9, 25]), Buffer.from([7, 7])]));
  assert.deepEqual([...getSession().externalSender], [7, 7]);

  socket.binary(Buffer.from([0, 10, 27, 0, 4, 5]));
  const commit = socket.sent.find((packet) => Buffer.isBuffer(packet) && packet[0] === 28);
  assert.ok(commit, 'debe enviar el commit DAVE');
  assert.deepEqual([...commit.subarray(1)], [9, 8]);

  socket.binary(Buffer.from([0, 11, 29, 0, 5, 6]));
  const commitCall = calls.find((call) => call[0] === 'commit');
  assert.deepEqual(commitCall[1], Buffer.from([6]));
  assert.deepEqual(calls.find((call) => call[0] === 'prepare'), ['prepare', 5, 1]);
  assert.deepEqual(socket.sent.find((packet) => !Buffer.isBuffer(packet) && packet.op === 23), {
    op: 23,
    d: { transition_id: 5 }
  });

  socket.message({ op: 22, d: { transition_id: 5 } });
  assert.deepEqual(calls.find((call) => call[0] === 'execute'), ['execute', 5]);

  client.stop();
});
