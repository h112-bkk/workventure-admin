import crypto from 'node:crypto';
import path from 'node:path';

function cleanBasePath(raw) {
  if (!raw || raw === '/') return '';
  let p = raw.trim();
  if (!p.startsWith('/')) p = '/' + p;
  if (p.endsWith('/')) p = p.slice(0, -1);
  return p;
}

const workadventureDomain = (process.env.WORKADVENTURE_DOMAIN || 'workadventure.h112.dpdns.org')
  .replace(/^https?:\/\//, '')
  .replace(/\/+$/, '');
const basePath = cleanBasePath(process.env.BASE_PATH || '/admin');

export const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  basePath,
  dataDir: path.resolve(process.env.DATA_DIR || './data'),
  workadventureDomain,
  publicUrl: (process.env.ADMIN_URL || `https://${workadventureDomain}${basePath}`).replace(/\/+$/, ''),
  defaultStartRoom: process.env.DEFAULT_START_ROOM || '/_/global/workadventure.github.io/map-starter-kit/office.tmj',
  adminApiToken: process.env.ADMIN_API_TOKEN || '',
  sessionSecret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  webhookSecret: process.env.WEBHOOK_SECRET || '',
  initialAdminUser: process.env.ADMIN_INITIAL_USER || 'admin',
  initialAdminPassword: process.env.ADMIN_INITIAL_PASSWORD || 'ChangeMeNow#2026!',
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS || 24),
  trustProxy: (process.env.TRUST_PROXY || 'true').toLowerCase() !== 'false',
  rateLimitMaxAttempts: Number(process.env.RATE_LIMIT_MAX_ATTEMPTS || 10),
  rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000),

  // Optional Authentik / OIDC environment overrides
  oidcIssuer: (process.env.ADMIN_OIDC_ISSUER || process.env.OIDC_ISSUER || '').trim(),
  oidcClientId: (process.env.ADMIN_OIDC_CLIENT_ID || process.env.OIDC_CLIENT_ID || '').trim(),
  oidcClientSecret: (process.env.ADMIN_OIDC_CLIENT_SECRET || process.env.OIDC_CLIENT_SECRET || '').trim(),
  oidcScopes: (process.env.ADMIN_OIDC_SCOPES || 'openid profile email groups').trim(),
  oidcAdminGroups: (process.env.ADMIN_OIDC_ADMIN_GROUPS || 'authentik Admins,admin,superadmin').trim(),
  oidcModeratorGroups: (process.env.ADMIN_OIDC_MODERATOR_GROUPS || 'moderator,editor').trim(),
  oidcAllowedEmails: (process.env.ADMIN_OIDC_ALLOWED_EMAILS || '').trim(),
  oidcProviderName: (process.env.ADMIN_OIDC_PROVIDER_NAME || 'Authentik (Google)').trim()
};
