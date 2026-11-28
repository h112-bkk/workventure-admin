import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

let dbInstance = null;

export function getDb() {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(config.dataDir, { recursive: true });
  const dbPath = path.join(config.dataDir, 'admin.db');
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  initSchema(db);
  dbInstance = db;
  return db;
}

function addColumnIfMissing(db, table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS admin_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'superadmin',
      must_change_password INTEGER NOT NULL DEFAULT 0,
      email TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      auth_provider TEXT NOT NULL DEFAULT 'local',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      admin_id INTEGER NOT NULL,
      csrf_token TEXT NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      FOREIGN KEY (admin_id) REFERENCES admin_accounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uuid TEXT UNIQUE NOT NULL,
      email TEXT,
      username TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '["member"]',
      can_edit INTEGER NOT NULL DEFAULT 0,
      visit_card_url TEXT DEFAULT '',
      character_textures_json TEXT NOT NULL DEFAULT '[]',
      companion_texture_id TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      last_ip TEXT DEFAULT '',
      last_seen_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

    CREATE TABLE IF NOT EXISTS groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'role',
      color TEXT NOT NULL DEFAULT '#0e7c66',
      description TEXT DEFAULT '',
      authentik_group TEXT DEFAULT '',
      can_edit_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      world TEXT NOT NULL DEFAULT 'default',
      map_url TEXT NOT NULL,
      wam_url TEXT DEFAULT '',
      description TEXT DEFAULT '',
      preview_image TEXT DEFAULT '',
      is_start_room INTEGER NOT NULL DEFAULT 0,
      policy_type INTEGER NOT NULL DEFAULT 1,
      required_tags_json TEXT NOT NULL DEFAULT '[]',
      enable_chat INTEGER NOT NULL DEFAULT 1,
      enable_chat_upload INTEGER NOT NULL DEFAULT 0,
      enable_chat_online_list INTEGER NOT NULL DEFAULT 1,
      enable_chat_disconnected_list INTEGER NOT NULL DEFAULT 1,
      can_report INTEGER NOT NULL DEFAULT 1,
      editable INTEGER NOT NULL DEFAULT 1,
      primary_color TEXT DEFAULT '',
      background_color TEXT DEFAULT '',
      loading_logo TEXT DEFAULT '',
      login_scene_logo TEXT DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS textures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      texture_id TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'woka',
      layer TEXT NOT NULL DEFAULT 'body',
      url TEXT NOT NULL,
      preview_url TEXT DEFAULT '',
      required_tags_json TEXT NOT NULL DEFAULT '[]',
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      target_uuid TEXT DEFAULT '',
      target_email TEXT DEFAULT '',
      target_ip TEXT DEFAULT '',
      reason TEXT NOT NULL DEFAULT 'Violation of community guidelines',
      banned_by TEXT NOT NULL DEFAULT 'admin',
      expires_at TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_bans_active ON bans(active);

    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reported_user_uuid TEXT NOT NULL,
      reported_by_uuid TEXT NOT NULL,
      comment TEXT NOT NULL DEFAULT '',
      room_url TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      resolution_note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'ban_banner',
      target_world TEXT NOT NULL DEFAULT '*',
      active INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT,
      created_by TEXT NOT NULL DEFAULT 'admin',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS meetings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      room_slug TEXT DEFAULT '',
      starts_at TEXT NOT NULL,
      ends_at TEXT DEFAULT '',
      organizer TEXT DEFAULT '',
      description TEXT DEFAULT '',
      source TEXT NOT NULL DEFAULT 'manual',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT DEFAULT '',
      details TEXT DEFAULT '',
      ip_address TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
  `);

  // Safe migrations for existing databases
  addColumnIfMissing(db, 'admin_accounts', 'email', "TEXT DEFAULT ''");
  addColumnIfMissing(db, 'admin_accounts', 'avatar_url', "TEXT DEFAULT ''");
  addColumnIfMissing(db, 'admin_accounts', 'auth_provider', "TEXT NOT NULL DEFAULT 'local'");
  addColumnIfMissing(db, 'users', 'avatar_url', "TEXT DEFAULT ''");
  addColumnIfMissing(db, 'rooms', 'description', "TEXT DEFAULT ''");
  addColumnIfMissing(db, 'rooms', 'preview_image', "TEXT DEFAULT ''");
  addColumnIfMissing(db, 'textures', 'preview_url', "TEXT DEFAULT ''");

  const defaultSettings = {
    workspace_name: 'WorkAdventure Virtual Office',
    default_policy_type: '1',
    allow_guest_access: 'true',
    default_enable_chat: 'true',
    default_enable_chat_upload: 'false',
    default_enable_chat_online_list: 'true',
    default_enable_chat_disconnected_list: 'true',
    default_can_report: 'true',
    default_primary_color: '#0e7c66',
    default_background_color: '#101c1f',
    default_loading_logo: '',
    default_login_logo: '',
    contact_page: '',
    show_powered_by: 'false',
    calendar_embed_url: '',
    n8n_webhook_url: '',
    n8n_notify_reports: 'true',
    n8n_notify_bans: 'true',
    n8n_notify_announcements: 'false',
    // Authentik / OIDC defaults
    oidc_enabled: config.oidcIssuer && config.oidcClientId ? 'true' : 'false',
    oidc_provider_name: config.oidcProviderName || 'Authentik (Google)',
    oidc_issuer: config.oidcIssuer || '',
    oidc_client_id: config.oidcClientId || '',
    oidc_client_secret: '',
    oidc_scopes: config.oidcScopes || 'openid profile email groups',
    oidc_admin_groups: config.oidcAdminGroups || 'authentik Admins,admin,superadmin',
    oidc_moderator_groups: config.oidcModeratorGroups || 'moderator,editor',
    oidc_allowed_emails: config.oidcAllowedEmails || '',
    oidc_auto_sync_user_groups: 'true'
  };

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(defaultSettings)) {
    insertSetting.run(k, v);
  }

  const groupCount = db.prepare('SELECT COUNT(*) AS cnt FROM groups').get().cnt;
  if (groupCount === 0) {
    const seedGroups = [
      ['admin', 'Administrator', 'role', '#c83e3b', 'Full access to all rooms, moderation, and map editing', 'authentik Admins', 1],
      ['editor', 'Map Editor', 'role', '#0e7c66', 'Can open and edit maps in the WorkAdventure Map Editor', 'editors', 1],
      ['member', 'Office Member', 'group', '#2563eb', 'Standard authenticated team member', 'members', 0],
      ['vip', 'VIP / Executive', 'tag', '#d97706', 'Access to restricted rooms and exclusive Woka textures', 'vip', 0],
      ['guest', 'Guest', 'tag', '#64748b', 'Temporary visitor with basic room permissions', '', 0]
    ];
    const insertGroup = db.prepare(`
      INSERT OR IGNORE INTO groups (slug, name, kind, color, description, authentik_group, can_edit_default)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const g of seedGroups) insertGroup.run(...g);
  }

  const roomCount = db.prepare('SELECT COUNT(*) AS cnt FROM rooms').get().cnt;
  if (roomCount === 0) {
    const startUrl = config.defaultStartRoom;
    const mapUrl = startUrl.startsWith('/_/global/')
      ? 'https://' + startUrl.slice('/_/global/'.length)
      : startUrl;
    db.prepare(`
      INSERT INTO rooms (slug, name, world, map_url, wam_url, description, is_start_room, policy_type, enable_chat, can_report, editable, enabled)
      VALUES (?, ?, ?, ?, ?, ?, 1, 1, 1, 1, 1, 1)
    `).run(
      startUrl,
      'Main Virtual Office',
      'default',
      mapUrl,
      startUrl.startsWith('/~/') ? `https://${config.workadventureDomain}/map-storage/${startUrl.slice(3)}` : '',
      'Primary landing floor for the team.'
    );
  }
}

export function getSettingsMap(db = getDb()) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const out = {};
  for (const row of rows) out[row.key] = row.value;
  return out;
}

export function safeJsonParse(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

export function logAudit(actor, action, target = '', details = '', ipAddress = '') {
  try {
    const db = getDb();
    db.prepare(
      'INSERT INTO audit_logs (actor, action, target, details, ip_address) VALUES (?, ?, ?, ?, ?)'
    ).run(String(actor), String(action), String(target), String(details), String(ipAddress));
  } catch {
    // Non-fatal
  }
}
