import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { getDb } from './db.js';
import { ensureInitialAdmin, verifyWorkAdventureToken } from './auth.js';
import { handleWorkAdventureApi } from './wa-api.js';
import { handleAdminApi } from './admin-api.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const MAX_BODY_BYTES = 2 * 1024 * 1024;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

function applySecurityHeaders(res, isHtml = false) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isHtml) {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' https: http: data:; frame-src https://calendar.google.com https://cal.com https:; connect-src 'self';"
    );
  }
}

function sendJson(res, status, data) {
  applySecurityHeaders(res, false);
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return resolve({});
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(res, filePath) {
  const safePath = path.normalize(filePath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);
  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    return false;
  }
  const ext = path.extname(fullPath);
  const isHtml = ext === '.html';
  applySecurityHeaders(res, isHtml);
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': isHtml ? 'no-cache' : 'public, max-age=300'
  });
  fs.createReadStream(fullPath).pipe(res);
  return true;
}

getDb();
ensureInitialAdmin();

const server = http.createServer(async (req, res) => {
  try {
    const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;
    const query = parsedUrl.searchParams;

    // Healthcheck (both root and basePath)
    if (req.method === 'GET' && (pathname === '/health' || pathname === `${config.basePath}/health`)) {
      return sendJson(res, 200, { status: 'ok', service: 'workadventure-admin' });
    }

    let body = {};
    try {
      body = await readJsonBody(req);
    } catch (err) {
      if (err.message === 'PAYLOAD_TOO_LARGE') return sendJson(res, 413, { error: 'Payload too large' });
      return sendJson(res, 400, { error: 'Invalid JSON body' });
    }

    // Inbound n8n webhook at /api/webhooks/calendar
    if (pathname === '/api/webhooks/calendar' || pathname === `${config.basePath}/api/webhooks/calendar`) {
      return await handleAdminApi(req, res, '/api/webhooks/calendar', query, body, sendJson);
    }

    // WorkAdventure Admin API routes (/api/*)
    if (pathname.startsWith('/api/')) {
      const isPublicCapabilities = req.method === 'GET' && pathname === '/api/capabilities';
      if (!isPublicCapabilities && !verifyWorkAdventureToken(req)) {
        return sendJson(res, 401, { error: 'Invalid ADMIN_API_TOKEN' });
      }
      const handled = await handleWorkAdventureApi(req, res, pathname, query, body, sendJson);
      if (handled !== false) return;
      return sendJson(res, 404, { error: 'Unknown WorkAdventure Admin API endpoint' });
    }

    // Redirect root to BASE_PATH/
    if (config.basePath && pathname === '/') {
      res.writeHead(302, { Location: `${config.basePath}/` });
      res.end();
      return;
    }
    if (config.basePath && pathname === config.basePath) {
      res.writeHead(301, { Location: `${config.basePath}/` });
      res.end();
      return;
    }

    // Strip BASE_PATH for Admin Portal UI & API
    const subPath = config.basePath && pathname.startsWith(config.basePath)
      ? pathname.slice(config.basePath.length) || '/'
      : pathname;

    if (subPath.startsWith('/auth/') || subPath.startsWith('/admin-api/')) {
      return await handleAdminApi(req, res, subPath, query, body, sendJson);
    }

    // Static assets & SPA fallback
    if (subPath === '/' || subPath === '/index.html') {
      serveStatic(res, 'index.html');
      return;
    }
    const cleanAsset = subPath.replace(/^\/+/, '');
    if (/\.(css|js|svg|png|jpg|webp|ico|json)$/i.test(cleanAsset)) {
      if (serveStatic(res, cleanAsset)) return;
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }

    serveStatic(res, 'index.html');
  } catch (err) {
    console.error('[workadventure-admin] Unhandled error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: 'Internal server error' });
    }
  }
});

server.listen(config.port, config.host, () => {
  console.log(
    `[workadventure-admin] listening on http://${config.host}:${config.port}${config.basePath}/ (domain: ${config.workadventureDomain})`
  );
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
  });
}
