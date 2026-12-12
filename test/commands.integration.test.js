import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { handleInteraction, STAFF_ROLE_ID } from '../lib/commands.js';

const calls = {
  responses: [],
  uploads: [],
  edits: []
};

function resetCalls() {
  calls.responses = [];
  calls.uploads = [];
  calls.edits = [];
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const body = await readBody(req);

  const json = (status, data) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(data));
  };

  if (req.method === 'POST' && url.pathname.startsWith('/interactions/')) {
    calls.responses.push(JSON.parse(body.toString('utf8')));
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method === 'PATCH' && url.pathname.startsWith('/webhooks/')) {
    calls.edits.push(JSON.parse(body.toString('utf8')));
    return json(200, { id: 'original' });
  }

  if (req.method === 'POST' && url.pathname === '/channels/chan1/messages') {
    calls.uploads.push({ headers: req.headers, body: body.toString('utf8') });
    return json(200, { id: 'message1' });
  }

  if (req.method === 'GET' && url.pathname === '/file/clip.mp4') {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'video/mp4');
    res.end('video-bytes');
    return;
  }

  return json(404, { message: `mock no implementado: ${req.method} ${url.pathname}` });
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();

process.env.DISCORD_API_BASE = `http://127.0.0.1:${port}`;
process.env.DISCORD_BOT_TOKEN = 'bot-token';
process.env.DISCORD_CLIENT_ID = 'app1';
process.env.DISCORD_GUILD_ID = 'guild1';
process.env.DISCORD_STAFF_ROLE_ID = STAFF_ROLE_ID;

after(() => new Promise((resolve) => server.close(resolve)));

function interaction(name, options, roles = [STAFF_ROLE_ID]) {
  return {
    id: 'int1',
    token: 'token1',
    application_id: 'app1',
    type: 2,
    guild_id: 'guild1',
    channel_id: 'chan1',
    member: { roles },
    data: { name, options }
  };
}

test('rechaza el comando si el usuario no tiene el rol de staff', async () => {
  resetCalls();
  const handled = await handleInteraction(interaction('sendembed', [
    { name: 'canal', value: 'chan1' },
    { name: 'titulo', value: 'Hola' },
    { name: 'descripcion', value: 'Mundo' }
  ], []));

  assert.equal(handled, true);
  assert.equal(calls.uploads.length, 0);
  assert.equal(calls.responses[0].type, 4);
  assert.match(calls.responses[0].data.content, /No tienes permiso/);
});

test('sendembed difiere la respuesta, envía el embed y confirma', async () => {
  resetCalls();
  const handled = await handleInteraction(interaction('sendembed', [
    { name: 'canal', value: 'chan1' },
    { name: 'titulo', value: 'Anuncio importante' },
    { name: 'descripcion', value: 'Contenido del anuncio' },
    { name: 'color', value: '#9B4DFF' },
    { name: 'footer', value: 'Powered by Crhonus' }
  ]));

  assert.equal(handled, true);
  assert.equal(calls.responses[0].type, 5);
  assert.equal(calls.uploads.length, 1);
  assert.match(calls.uploads[0].body, /Anuncio importante/);
  assert.match(calls.uploads[0].body, /Contenido del anuncio/);
  assert.match(calls.uploads[0].body, /Powered by Crhonus/);
  assert.match(calls.edits[0].content, /Embed enviado a <#chan1>/);
});

test('sendvideo descarga el adjunto y lo vuelve a subir al canal', async () => {
  resetCalls();
  const handled = await handleInteraction(interaction('sendvideo', [
    {
      name: 'video',
      value: {
        id: 'att1',
        filename: 'clip.mp4',
        size: 11,
        content_type: 'video/mp4',
        url: `http://127.0.0.1:${port}/file/clip.mp4`
      }
    },
    { name: 'mensaje', value: 'Mi clip' }
  ]));

  assert.equal(handled, true);
  assert.equal(calls.responses[0].type, 5);
  assert.equal(calls.uploads.length, 1);
  assert.match(calls.uploads[0].body, /Mi clip/);
  assert.match(calls.uploads[0].body, /filename="clip.mp4"/);
  assert.match(calls.uploads[0].body, /video-bytes/);
  assert.match(calls.edits[0].content, /Vídeo enviado a <#chan1>/);
});
