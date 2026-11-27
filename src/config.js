import crypto from 'node:crypto';
import path from 'node:path';

function cleanBasePath(raw) {
  if (!raw || raw === '/') return '';
  let p = raw.trim();
  if (!p.startsWith('/')) p = '/' + p;
  if (p.endsWith('/')) p = p.slice(0, -1);
  return p;
}

export const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  basePath: cleanBasePath(process.env.BASE_PATH || '/admin'),
  dataDir: path.resolve(process.env.DATA_DIR || './data'),
  workadventureDomain: (process.env.WORKADVENTURE_DOMAIN || 'workadventure.h112.dpdns.org').replace(/^https?:\/\//, '').replace(/\/+$/, ''),
  defaultStartRoom: process.env.DEFAULT_START_ROOM || '/_/global/workadventure.github.io/map-starter-kit/office.tmj',
  adminApiToken: process.env.ADMIN_API_TOKEN || '',
  sessionSecret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  webhookSecret: process.env.WEBHOOK_SECRET || '',
  initialAdminUser: process.env.ADMIN_INITIAL_USER || 'admin',
  initialAdminPassword: process.env.ADMIN_INITIAL_PASSWORD || 'ChangeMeNow#2026!',
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS || 24),
  trustProxy: (process.env.TRUST_PROXY || 'true').toLowerCase() !== 'false',
  rateLimitMaxAttempts: Number(process.env.RATE_LIMIT_MAX_ATTEMPTS || 10),
  rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000)
};
