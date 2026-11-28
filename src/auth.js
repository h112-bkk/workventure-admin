import crypto from 'node:crypto';
import { config } from './config.js';
import { getDb, logAudit } from './db.js';

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };
const KEY_LEN = 64;
const loginAttempts = new Map();

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, KEY_LEN, SCRYPT_PARAMS).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, hexKey] = parts;
  const derived = crypto.scryptSync(String(password), salt, KEY_LEN, SCRYPT_PARAMS);
  const expected = Buffer.from(hexKey, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function constantTimeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function ensureInitialAdmin() {
  const db = getDb();
  const count = db.prepare('SELECT COUNT(*) AS cnt FROM admin_accounts').get().cnt;
  if (count === 0) {
    const hash = hashPassword(config.initialAdminPassword);
    const mustChange = config.initialAdminPassword === 'ChangeMeNow#2026!' ? 1 : 0;
    db.prepare(
      'INSERT INTO admin_accounts (username, password_hash, role, must_change_password, auth_provider) VALUES (?, ?, ?, ?, ?)'
    ).run(config.initialAdminUser, hash, 'superadmin', mustChange, 'local');
    logAudit('system', 'admin.seed', config.initialAdminUser, 'Initial superadmin account created');
  }
}

export function checkRateLimit(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    return { allowed: true, remaining: config.rateLimitMaxAttempts };
  }
  if (entry.count >= config.rateLimitMaxAttempts) {
    const retryAfterSec = Math.ceil((entry.resetAt - now) / 1000);
    return { allowed: false, retryAfterSec };
  }
  return { allowed: true, remaining: config.rateLimitMaxAttempts - entry.count };
}

export function recordFailedLogin(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + config.rateLimitWindowMs });
  } else {
    entry.count += 1;
  }
}

export function clearLoginAttempts(ip) {
  loginAttempts.delete(ip);
}

function signSessionId(sessionId) {
  const mac = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(sessionId)
    .digest('base64url');
  return `${sessionId}.${mac}`;
}

function verifySignedSessionId(cookieValue) {
  if (!cookieValue || typeof cookieValue !== 'string') return null;
  const idx = cookieValue.lastIndexOf('.');
  if (idx <= 0) return null;
  const sessionId = cookieValue.slice(0, idx);
  const sig = cookieValue.slice(idx + 1);
  const expected = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(sessionId)
    .digest('base64url');
  if (!constantTimeEqual(sig, expected)) return null;
  return sessionId;
}

export function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) cookies[k] = decodeURIComponent(v);
  }
  return cookies;
}

export function createSession(adminId, ipAddress, userAgent) {
  const db = getDb();
  const id = crypto.randomBytes(32).toString('base64url');
  const csrfToken = crypto.randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + config.sessionTtlHours * 3600 * 1000).toISOString();
  db.prepare(
    'INSERT INTO sessions (id, admin_id, csrf_token, ip_address, user_agent, expires_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, adminId, csrfToken, ipAddress || '', String(userAgent || '').slice(0, 250), expiresAt);
  db.prepare("UPDATE admin_accounts SET last_login_at = datetime('now') WHERE id = ?").run(adminId);
  return { cookieValue: signSessionId(id), csrfToken, expiresAt };
}

export function getSessionFromRequest(req) {
  const cookies = parseCookies(req);
  const sessionId = verifySignedSessionId(cookies.wa_admin_session);
  if (!sessionId) return null;
  const db = getDb();
  const row = db.prepare(`
    SELECT s.id, s.admin_id, s.csrf_token, s.expires_at,
           a.username, a.role, a.must_change_password, a.email, a.avatar_url, a.auth_provider
    FROM sessions s
    JOIN admin_accounts a ON a.id = s.admin_id
    WHERE s.id = ?
  `).get(sessionId);
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    return null;
  }
  return row;
}

export function destroySession(sessionId) {
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
}

export function buildSessionCookie(req, value, maxAgeSec) {
  const isHttps =
    (config.trustProxy && req.headers['x-forwarded-proto'] === 'https') ||
    Boolean(req.socket?.encrypted);
  const parts = [
    `wa_admin_session=${encodeURIComponent(value)}`,
    'HttpOnly',
    'SameSite=Lax',
    `Path=${config.basePath || '/'}`,
    `Max-Age=${maxAgeSec}`
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

export function getClientIp(req) {
  if (config.trustProxy) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      return xff.split(',')[0].trim();
    }
    const realIp = req.headers['x-real-ip'];
    if (typeof realIp === 'string' && realIp.trim()) {
      return realIp.trim();
    }
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function verifyWorkAdventureToken(req) {
  if (!config.adminApiToken) return true;
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
  const queryToken = req.headers['x-admin-api-token'] || '';
  return (
    constantTimeEqual(bearer, config.adminApiToken) ||
    constantTimeEqual(queryToken, config.adminApiToken)
  );
}
