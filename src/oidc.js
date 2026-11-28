import crypto from 'node:crypto';
import { config } from './config.js';
import { getDb, getSettingsMap, safeJsonParse, logAudit } from './db.js';
import { createSession, hashPassword } from './auth.js';

const pendingStates = new Map();
const discoveryCache = new Map();
const STATE_TTL_MS = 10 * 60 * 1000;
const DISCOVERY_TTL_MS = 5 * 60 * 1000;

function splitList(raw) {
  return String(raw || '')
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function base64UrlSha256(str) {
  return crypto.createHash('sha256').update(str).digest('base64url');
}

function decodeJwtPayload(jwt) {
  if (!jwt || typeof jwt !== 'string') return {};
  const parts = jwt.split('.');
  if (parts.length < 2) return {};
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return {};
  }
}

export function getRedirectUri(req) {
  if (req) {
    const proto =
      (config.trustProxy && req.headers['x-forwarded-proto']?.split(',')[0]?.trim()) ||
      (req.socket?.encrypted ? 'https' : 'http');
    const host =
      (config.trustProxy && req.headers['x-forwarded-host']?.split(',')[0]?.trim()) ||
      req.headers.host;
    if (host) {
      return `${proto}://${host}${config.basePath}/auth/oidc/callback`;
    }
  }
  return `${config.publicUrl}/auth/oidc/callback`;
}

export function getEffectiveOidcConfig(db = getDb()) {
  const s = getSettingsMap(db);
  const envConfigured = Boolean(config.oidcIssuer && config.oidcClientId);
  const issuer = (s.oidc_issuer || config.oidcIssuer || '').trim();
  const clientId = (s.oidc_client_id || config.oidcClientId || '').trim();
  const clientSecret = (s.oidc_client_secret || config.oidcClientSecret || '').trim();
  const enabled = (s.oidc_enabled === 'true' || (envConfigured && s.oidc_enabled !== 'false')) && Boolean(issuer && clientId);

  return {
    enabled,
    source: s.oidc_issuer ? 'settings' : envConfigured ? 'env' : 'unconfigured',
    providerName: (s.oidc_provider_name || config.oidcProviderName || 'Authentik (Google)').trim(),
    issuer,
    clientId,
    clientSecret,
    hasClientSecret: Boolean(clientSecret),
    scopes: (s.oidc_scopes || config.oidcScopes || 'openid profile email groups').trim(),
    adminGroups: splitList(s.oidc_admin_groups || config.oidcAdminGroups || 'authentik Admins,admin,superadmin'),
    moderatorGroups: splitList(s.oidc_moderator_groups || config.oidcModeratorGroups || 'moderator,editor'),
    allowedEmails: splitList(s.oidc_allowed_emails || config.oidcAllowedEmails || ''),
    autoSyncUserGroups: s.oidc_auto_sync_user_groups !== 'false'
  };
}

export async function discoverOidc(issuer) {
  const cleanIssuer = String(issuer || '').trim().replace(/\/+$/, '');
  if (!cleanIssuer) throw new Error('OIDC issuer URL is required');
  const cached = discoveryCache.get(cleanIssuer);
  if (cached && cached.expiresAt > Date.now()) return cached.data;

  const wellKnownUrl = `${cleanIssuer}/.well-known/openid-configuration`;
  const res = await fetch(wellKnownUrl, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) {
    throw new Error(`OIDC discovery failed (HTTP ${res.status}) at ${wellKnownUrl}`);
  }
  const data = await res.json();
  if (!data.authorization_endpoint || !data.token_endpoint) {
    throw new Error('OIDC discovery response is missing authorization_endpoint or token_endpoint');
  }
  discoveryCache.set(cleanIssuer, { data, expiresAt: Date.now() + DISCOVERY_TTL_MS });
  return data;
}

export async function buildOidcAuthUrl(req, db = getDb()) {
  const oidc = getEffectiveOidcConfig(db);
  if (!oidc.enabled) {
    throw new Error('Authentik / OIDC sign-in is not enabled');
  }
  const meta = await discoverOidc(oidc.issuer);
  const state = crypto.randomBytes(24).toString('base64url');
  const nonce = crypto.randomBytes(16).toString('base64url');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const redirectUri = getRedirectUri(req);

  // Prune stale states
  const now = Date.now();
  for (const [k, v] of pendingStates.entries()) {
    if (v.expiresAt < now) pendingStates.delete(k);
  }
  pendingStates.set(state, {
    nonce,
    codeVerifier,
    redirectUri,
    expiresAt: now + STATE_TTL_MS
  });

  const authUrl = new URL(meta.authorization_endpoint);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', oidc.clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', oidc.scopes);
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('nonce', nonce);
  authUrl.searchParams.set('code_challenge', base64UrlSha256(codeVerifier));
  authUrl.searchParams.set('code_challenge_method', 'S256');

  return authUrl.toString();
}

export async function handleOidcCallback(req, query, ip, db = getDb()) {
  const errParam = query.get('error');
  if (errParam) {
    const desc = query.get('error_description') || errParam;
    throw new Error(`SSO error: ${desc}`);
  }
  const code = query.get('code') || '';
  const state = query.get('state') || '';
  if (!code || !state) {
    throw new Error('Missing authorization code or state');
  }

  const saved = pendingStates.get(state);
  pendingStates.delete(state);
  if (!saved || saved.expiresAt < Date.now()) {
    throw new Error('Sign-in session expired. Please try again.');
  }

  const oidc = getEffectiveOidcConfig(db);
  if (!oidc.enabled) {
    throw new Error('OIDC is not enabled');
  }
  const meta = await discoverOidc(oidc.issuer);

  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: saved.redirectUri,
    client_id: oidc.clientId,
    code_verifier: saved.codeVerifier
  });
  if (oidc.clientSecret) {
    form.set('client_secret', oidc.clientSecret);
  }

  const tokenRes = await fetch(meta.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: form.toString(),
    signal: AbortSignal.timeout(10000)
  });
  const tokenData = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(tokenData.error_description || tokenData.error || `Token exchange failed (HTTP ${tokenRes.status})`);
  }

  let claims = decodeJwtPayload(tokenData.id_token);
  if (meta.userinfo_endpoint) {
    const uiRes = await fetch(meta.userinfo_endpoint, {
      headers: { Authorization: `Bearer ${tokenData.access_token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000)
    });
    if (uiRes.ok) {
      const uiData = await uiRes.json().catch(() => ({}));
      claims = { ...claims, ...uiData };
    }
  }

  const email = String(claims.email || '').trim().toLowerCase();
  const displayName = String(claims.name || claims.preferred_username || (email ? email.split('@')[0] : '')).trim();
  const username = String(claims.preferred_username || email || displayName || claims.sub || '').trim();
  const avatarUrl = String(claims.picture || '').trim();
  const rawGroups = Array.isArray(claims.groups)
    ? claims.groups.map((g) => String(g).trim()).filter(Boolean)
    : typeof claims.groups === 'string'
      ? splitList(claims.groups)
      : [];

  if (!username) {
    throw new Error('OIDC provider did not return a username or email');
  }

  // Authorize admin portal role
  const lowerGroups = rawGroups.map((g) => g.toLowerCase());
  const adminGroupsLower = oidc.adminGroups.map((g) => g.toLowerCase());
  const modGroupsLower = oidc.moderatorGroups.map((g) => g.toLowerCase());
  const allowedEmailsLower = oidc.allowedEmails.map((e) => e.toLowerCase());

  let role = null;
  if (allowedEmailsLower.length > 0 && email && allowedEmailsLower.includes(email)) {
    role = 'superadmin';
  } else if (lowerGroups.some((g) => adminGroupsLower.includes(g))) {
    role = 'superadmin';
  } else if (lowerGroups.some((g) => modGroupsLower.includes(g))) {
    role = 'moderator';
  } else if (allowedEmailsLower.length === 0 && adminGroupsLower.length === 0 && modGroupsLower.length === 0) {
    role = 'superadmin';
  }

  if (!role) {
    logAudit(email || username, 'auth.oidc_denied', '', `groups=${rawGroups.join(',')}`, ip);
    throw new Error(
      `Account "${email || username}" is not in an allowed Authentik admin group (${oidc.adminGroups.join(', ') || 'none'}) or email allowlist.`
    );
  }

  // Upsert admin account
  let account = email
    ? db.prepare('SELECT * FROM admin_accounts WHERE LOWER(email) = LOWER(?) OR username = ?').get(email, username)
    : db.prepare('SELECT * FROM admin_accounts WHERE username = ?').get(username);

  if (!account) {
    const randomPass = hashPassword(crypto.randomBytes(32).toString('hex'));
    const info = db
      .prepare(
        'INSERT INTO admin_accounts (username, password_hash, role, must_change_password, email, avatar_url, auth_provider) VALUES (?, ?, ?, 0, ?, ?, ?)'
      )
      .run(displayName || username, randomPass, role, email, avatarUrl, 'oidc');
    account = db.prepare('SELECT * FROM admin_accounts WHERE id = ?').get(Number(info.lastInsertRowid));
  } else {
    db.prepare(
      'UPDATE admin_accounts SET role = ?, email = COALESCE(NULLIF(?, \'\'), email), avatar_url = COALESCE(NULLIF(?, \'\'), avatar_url), auth_provider = ? WHERE id = ?'
    ).run(role, email, avatarUrl, account.auth_provider === 'local' ? 'local+oidc' : 'oidc', account.id);
    account = db.prepare('SELECT * FROM admin_accounts WHERE id = ?').get(account.id);
  }

  // Optionally sync Authentik groups & avatar into WorkAdventure users directory
  if (oidc.autoSyncUserGroups && email) {
    const groupRows = db.prepare('SELECT slug, authentik_group, can_edit_default FROM groups').all();
    const mappedTags = new Set(['member']);
    let canEdit = role === 'superadmin' ? 1 : 0;

    for (const g of groupRows) {
      const ak = (g.authentik_group || '').trim().toLowerCase();
      if ((ak && lowerGroups.includes(ak)) || lowerGroups.includes(g.slug.toLowerCase())) {
        mappedTags.add(g.slug);
        if (g.can_edit_default) canEdit = 1;
      }
    }
    if (role === 'superadmin') mappedTags.add('admin');

    const existingUser = db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)').get(email);
    if (existingUser) {
      const mergedTags = Array.from(new Set([...safeJsonParse(existingUser.tags_json, []), ...mappedTags]));
      db.prepare(
        "UPDATE users SET tags_json = ?, avatar_url = COALESCE(NULLIF(?, ''), avatar_url), can_edit = MAX(can_edit, ?), updated_at = datetime('now') WHERE id = ?"
      ).run(JSON.stringify(mergedTags), avatarUrl, canEdit, existingUser.id);
    } else {
      db.prepare(
        "INSERT OR IGNORE INTO users (uuid, email, username, tags_json, can_edit, avatar_url) VALUES (?, ?, ?, ?, ?, ?)"
      ).run(crypto.randomUUID(), email, displayName || username, JSON.stringify(Array.from(mappedTags)), canEdit, avatarUrl);
    }
  }

  const session = createSession(account.id, ip, req.headers['user-agent']);
  logAudit(account.username, 'auth.oidc_login', email || username, `role=${role} groups=${rawGroups.join(',')}`, ip);
  return { account, session };
}
