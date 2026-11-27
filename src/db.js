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

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS admin_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'superadmin',
      must_change_password INTEGER NOT NULL DEFAULT 0,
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
      notes TEXT DEFAULT '',
      last_ip TEXT DEFAULT '',
      last_seen_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      world TEXT NOT NULL DEFAULT 'default',
      map_url TEXT NOT NULL,
      wam_url TEXT DEFAULT '',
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

  const defaultSettings = {
    workspace_name: 'WorkAdventure Virtual Office',
    default_policy_type: '1',
    allow_guest_access: 'true',
    default_enable_chat: 'true',
    default_enable_chat_upload: 'false',
    default_can_report: 'true',
    default_primary_color: '#6366f1',
    default_background_color: '#0f172a',
    default_loading_logo: '',
    default_login_logo: '',
    contact_page: '',
    show_powered_by: 'false',
    calendar_embed_url: '',
    n8n_webhook_url: '',
    n8n_notify_reports: 'true',
    n8n_notify_bans: 'true',
    n8n_notify_announcements: 'false'
  };

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(defaultSettings)) {
    insertSetting.run(k, v);
  }

  const roomCount = db.prepare('SELECT COUNT(*) AS cnt FROM rooms').get().cnt;
  if (roomCount === 0) {
    const startUrl = config.defaultStartRoom;
    const mapUrl = startUrl.startsWith('/_/global/')
      ? 'https://' + startUrl.slice('/_/global/'.length)
      : startUrl;
    db.prepare(`
      INSERT INTO rooms (slug, name, world, map_url, wam_url, is_start_room, policy_type, enable_chat, can_report, editable, enabled)
      VALUES (?, ?, ?, ?, ?, 1, 1, 1, 1, 1, 1)
    `).run(
      startUrl,
      'Main Virtual Office',
      'default',
      mapUrl,
      startUrl.startsWith('/~/') ? `https://${config.workadventureDomain}/map-storage/${startUrl.slice(3)}` : ''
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
