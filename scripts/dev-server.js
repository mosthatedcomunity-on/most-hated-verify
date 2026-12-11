import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import verifyHandler from '../api/verify.js';
import callbackHandler from '../api/callback.js';
import healthHandler from '../api/health.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

function loadEnvFile(file) {
  const fullPath = path.join(root, file);
  if (!fs.existsSync(fullPath)) return;

  const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    const key = match[1];
    if (process.env[key] !== undefined) continue;

    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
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
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2'
};

function sendFile(res, filePath) {
  const extension = path.extname(filePath).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME[extension] || 'application/octet-stream');
  res.setHeader('Cache-Control', extension === '.html' ? 'no-store' : 'public, max-age=3600');
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  req.query = Object.fromEntries(url.searchParams.entries());

  try {
    if (url.pathname === '/api/verify') {
      await verifyHandler(req, res);
      console.log(`${req.method} ${url.pathname} -> ${res.statusCode}`);
      return;
    }

    if (url.pathname === '/api/callback') {
      await callbackHandler(req, res);
      console.log(`${req.method} ${url.pathname} -> ${res.statusCode} (${res.getHeader('Location') || ''})`);
      return;
    }

    if (url.pathname === '/api/health') {
      await healthHandler(req, res);
      console.log(`${req.method} ${url.pathname} -> ${res.statusCode}`);
      return;
    }

    if (url.pathname === '/favicon.ico') {
      res.statusCode = 204;
      res.end();
      return;
    }

    let pathname = url.pathname;
    if (pathname === '/') pathname = '/index.html';
    if (pathname === '/callback') pathname = '/callback.html';

    const relative = decodeURIComponent(pathname).replace(/^\/+/, '');
    const filePath = path.resolve(root, relative);

    if (!filePath.startsWith(root + path.sep) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('404 — No encontrado');
      return;
    }

    sendFile(res, filePath);
  } catch (error) {
    console.error('[dev]', error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ ok: false, error: 'server', message: error.message }));
    } else {
      res.end();
    }
  }
});

const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '127.0.0.1';

server.listen(port, host, () => {
  console.log('──────────────────────────────────────────────');
  console.log(`  Most Hated Verify  ->  http://${host}:${port}`);
  console.log(`  TEST_MODE=${process.env.TEST_MODE || '0'}  TEST_VPN=${process.env.TEST_VPN || '0'}`);
  console.log(`  Redirect URI: ${process.env.OAUTH_REDIRECT_URI || `http://${host}:${port}/api/callback`}`);
  console.log('──────────────────────────────────────────────');
});
