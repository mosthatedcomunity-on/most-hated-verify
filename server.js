import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import verifyHandler from './api/verify.js';
import callbackHandler from './api/callback.js';
import healthHandler from './api/health.js';
import { startPresence, stopPresence } from './lib/presence.js';
import { registerCommands } from './lib/commands.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const assetsDir = path.join(root, 'assets');

function loadEnvFile(file) {
  const fullPath = path.join(root, file);
  if (!fs.existsSync(fullPath)) return;

  for (const line of fs.readFileSync(fullPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match || process.env[match[1]] !== undefined) continue;

    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[match[1]] = value;
  }
}

loadEnvFile('.env.local');
loadEnvFile('.env');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

const PAGES = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/callback', 'callback.html'],
  ['/callback.html', 'callback.html']
]);

function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
}

function sendFile(res, filePath, cacheControl) {
  const extension = path.extname(filePath).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME[extension] || 'application/octet-stream');
  res.setHeader('Cache-Control', cacheControl);
  fs.createReadStream(filePath).pipe(res);
}

function sendNotFound(res) {
  res.statusCode = 404;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end('404 - No encontrado');
}

const server = http.createServer(async (req, res) => {
  securityHeaders(res);

  let url;
  try {
    url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  } catch {
    sendNotFound(res);
    return;
  }

  req.query = Object.fromEntries(url.searchParams.entries());

  try {
    if (url.pathname === '/api/verify') {
      await verifyHandler(req, res);
      return;
    }

    if (url.pathname === '/api/callback') {
      await callbackHandler(req, res);
      return;
    }

    if (url.pathname === '/api/health') {
      await healthHandler(req, res);
      return;
    }

    if (url.pathname === '/favicon.ico') {
      res.statusCode = 204;
      res.end();
      return;
    }

    const page = PAGES.get(url.pathname);
    if (page) {
      sendFile(res, path.join(root, page), 'no-store');
      return;
    }

    if (url.pathname.startsWith('/assets/')) {
      const relative = decodeURIComponent(url.pathname.slice('/assets/'.length));
      const filePath = path.resolve(assetsDir, relative);

      if (!filePath.startsWith(assetsDir + path.sep) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        sendNotFound(res);
        return;
      }

      const extension = path.extname(filePath).toLowerCase();
      sendFile(res, filePath, extension === '.js' ? 'no-cache' : 'public, max-age=3600');
      return;
    }

    sendNotFound(res);
  } catch (error) {
    console.error('[server]', error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({
        ok: false,
        error: 'server',
        message: 'Error interno. Inténtalo de nuevo en unos segundos.'
      }));
    } else {
      res.end();
    }
  }
});

const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '0.0.0.0';

server.listen(port, host, () => {
  const base = process.env.PUBLIC_BASE_URL || `http://${host}:${port}`;
  console.log('----------------------------------------------');
  console.log(`  Most Hated Verify  ->  ${base}`);
  console.log(`  Escuchando en ${host}:${port}`);
  console.log(`  Redirect URI: ${process.env.OAUTH_REDIRECT_URI || `${base}/api/callback`}`);
  console.log('----------------------------------------------');

  startPresence({
    botToken: process.env.DISCORD_BOT_TOKEN || '',
    guildId: process.env.DISCORD_GUILD_ID || '',
    voiceChannelId: process.env.DISCORD_VOICE_CHANNEL_ID || ''
  });

  if (process.env.DISCORD_COMMANDS !== '0' && process.env.DISCORD_BOT_TOKEN) {
    registerCommands().catch((error) => {
      console.error('[commands] no se pudieron registrar los comandos:', error.message);
    });
  }
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    stopPresence();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
