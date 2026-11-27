import crypto from 'node:crypto';
import { config } from './config.js';
import { getDb, getSettingsMap, safeJsonParse, logAudit } from './db.js';
import {
  hashPassword,
  verifyPassword,
  constantTimeEqual,
  checkRateLimit,
  recordFailedLogin,
  clearLoginAttempts,
  createSession,
  getSessionFromRequest,
  destroySession,
  buildSessionCookie,
  getClientIp
} from './auth.js';
import { fireWebhook } from './wa-api.js';

function parseTags(input) {
  if (Array.isArray(input)) {
    return Array.from(new Set(input.map((t) => String(t).trim()).filter(Boolean)));
  }
  return Array.from(
    new Set(
      String(input || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    )
  );
}

function parseCsvLine(line) {
  const result = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

export async function handleAdminApi(req, res, subPath, query, body, sendJson) {
  const db = getDb();
  const ip = getClientIp(req);

  // Inbound webhook for n8n calendar sync (secured by WEBHOOK_SECRET)
  if (req.method === 'POST' && subPath === '/api/webhooks/calendar') {
    const secret = req.headers['x-webhook-secret'] || '';
    if (!config.webhookSecret || !constantTimeEqual(secret, config.webhookSecret)) {
      return sendJson(res, 401, { error: 'Invalid webhook secret' });
    }
    const items = Array.isArray(body?.meetings) ? body.meetings : [body];
    let inserted = 0;
    const stmt = db.prepare(
      'INSERT INTO meetings (title, room_slug, starts_at, ends_at, organizer, description, source) VALUES (?, ?, ?, ?, ?, ?, \'webhook\')'
    );
    for (const item of items) {
      if (!item?.title || !item?.starts_at) continue;
      stmt.run(
        String(item.title),
        String(item.room_slug || ''),
        String(item.starts_at),
        String(item.ends_at || ''),
        String(item.organizer || ''),
        String(item.description || '')
      );
      inserted++;
    }
    logAudit('webhook', 'meetings.sync', `${inserted} meeting(s)`, '', ip);
    return sendJson(res, 200, { status: 'ok', inserted });
  }

  // Auth: Login
  if (req.method === 'POST' && subPath === '/auth/login') {
    const rl = checkRateLimit(ip);
    if (!rl.allowed) {
      return sendJson(res, 429, { error: `Too many login attempts. Retry in ${rl.retryAfterSec}s.` });
    }
    const username = String(body?.username || '').trim();
    const password = String(body?.password || '');
    const account = db.prepare('SELECT * FROM admin_accounts WHERE username = ?').get(username);
    if (!account || !verifyPassword(password, account.password_hash)) {
      recordFailedLogin(ip);
      logAudit(username || 'anonymous', 'auth.login_failed', '', 'Invalid credentials', ip);
      return sendJson(res, 401, { error: 'Invalid username or password' });
    }
    clearLoginAttempts(ip);
    const session = createSession(account.id, ip, req.headers['user-agent']);
    logAudit(account.username, 'auth.login', '', 'Admin portal sign-in', ip);
    res.setHeader('Set-Cookie', buildSessionCookie(req, session.cookieValue, config.sessionTtlHours * 3600));
    return sendJson(res, 200, {
      user: {
        id: account.id,
        username: account.username,
        role: account.role,
        mustChangePassword: Boolean(account.must_change_password)
      },
      csrfToken: session.csrfToken
    });
  }

  // Auth: Current session
  if (req.method === 'GET' && subPath === '/auth/me') {
    const session = getSessionFromRequest(req);
    if (!session) return sendJson(res, 401, { error: 'Not authenticated' });
    return sendJson(res, 200, {
      user: {
        id: session.admin_id,
        username: session.username,
        role: session.role,
        mustChangePassword: Boolean(session.must_change_password)
      },
      csrfToken: session.csrf_token,
      domain: config.workadventureDomain,
      basePath: config.basePath
    });
  }

  // All routes below require authenticated session
  const session = getSessionFromRequest(req);
  if (!session) return sendJson(res, 401, { error: 'Authentication required' });

  // CSRF check for all mutating requests
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const csrfHeader = req.headers['x-csrf-token'] || '';
    if (!constantTimeEqual(csrfHeader, session.csrf_token)) {
      return sendJson(res, 403, { error: 'Invalid CSRF token' });
    }
  }

  // Auth: Logout
  if (req.method === 'POST' && subPath === '/auth/logout') {
    destroySession(session.id);
    logAudit(session.username, 'auth.logout', '', '', ip);
    res.setHeader('Set-Cookie', buildSessionCookie(req, '', 0));
    return sendJson(res, 200, { status: 'ok' });
  }

  // Overview
  if (req.method === 'GET' && subPath === '/admin-api/overview') {
    const nowIso = new Date().toISOString();
    const stats = {
      users: db.prepare('SELECT COUNT(*) AS c FROM users').get().c,
      rooms: db.prepare('SELECT COUNT(*) AS c FROM rooms WHERE enabled = 1').get().c,
      activeBans: db
        .prepare("SELECT COUNT(*) AS c FROM bans WHERE active = 1 AND (expires_at IS NULL OR expires_at = '' OR expires_at > ?)")
        .get(nowIso).c,
      openReports: db.prepare("SELECT COUNT(*) AS c FROM reports WHERE status = 'open'").get().c,
      activeAnnouncements: db
        .prepare("SELECT COUNT(*) AS c FROM announcements WHERE active = 1 AND (expires_at IS NULL OR expires_at = '' OR expires_at > ?)")
        .get(nowIso).c,
      textures: db.prepare('SELECT COUNT(*) AS c FROM textures WHERE enabled = 1').get().c
    };
    const recentAudit = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 12').all();
    const upcomingMeetings = db
      .prepare('SELECT * FROM meetings WHERE starts_at >= ? ORDER BY starts_at ASC LIMIT 6')
      .all(nowIso);
    const settings = getSettingsMap(db);
    return sendJson(res, 200, {
      stats,
      recentAudit,
      upcomingMeetings,
      domain: config.workadventureDomain,
      apiTokenConfigured: Boolean(config.adminApiToken),
      workspaceName: settings.workspace_name || 'WorkAdventure Virtual Office'
    });
  }

  // Users CRUD + CSV Import/Export
  if (req.method === 'GET' && subPath === '/admin-api/users') {
    const q = (query.get('q') || '').trim().toLowerCase();
    const rows = q
      ? db
          .prepare(
            "SELECT * FROM users WHERE LOWER(username) LIKE ? OR LOWER(COALESCE(email,'')) LIKE ? OR LOWER(tags_json) LIKE ? ORDER BY id DESC"
          )
          .all(`%${q}%`, `%${q}%`, `%${q}%`)
      : db.prepare('SELECT * FROM users ORDER BY id DESC').all();
    return sendJson(
      res,
      200,
      rows.map((u) => ({
        ...u,
        tags: safeJsonParse(u.tags_json, []),
        can_edit: Boolean(u.can_edit)
      }))
    );
  }

  if (req.method === 'GET' && subPath === '/admin-api/users/export.csv') {
    const rows = db.prepare('SELECT uuid, username, email, tags_json, can_edit, visit_card_url FROM users ORDER BY id ASC').all();
    const lines = ['uuid,username,email,tags,can_edit,visit_card_url'];
    for (const r of rows) {
      const tags = safeJsonParse(r.tags_json, []).join(';');
      const cols = [r.uuid, r.username, r.email || '', tags, r.can_edit ? 'true' : 'false', r.visit_card_url || ''];
      lines.push(cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','));
    }
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="workadventure-users.csv"'
    });
    res.end(lines.join('\n'));
    return;
  }

  if (req.method === 'POST' && subPath === '/admin-api/users/import-csv') {
    const csv = String(body?.csv || '');
    const lines = csv.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return sendJson(res, 400, { error: 'Empty CSV' });
    let startIdx = 0;
    if (lines[0].toLowerCase().includes('username') || lines[0].toLowerCase().includes('email')) {
      startIdx = 1;
    }
    const stmt = db.prepare(`
      INSERT INTO users (uuid, username, email, tags_json, can_edit, visit_card_url)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(uuid) DO UPDATE SET
        username = excluded.username,
        email = excluded.email,
        tags_json = excluded.tags_json,
        can_edit = excluded.can_edit,
        updated_at = datetime('now')
    `);
    let count = 0;
    for (let i = startIdx; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const [username, email, tagsRaw, canEditRaw] = cols;
      if (!username && !email) continue;
      const cleanEmail = email || null;
      const existing = cleanEmail
        ? db.prepare('SELECT uuid FROM users WHERE LOWER(email) = LOWER(?)').get(cleanEmail)
        : null;
      const uuid = existing?.uuid || crypto.randomUUID();
      const tags = parseTags((tagsRaw || 'member').replace(/;/g, ','));
      const canEdit = ['true', '1', 'yes'].includes(String(canEditRaw || '').toLowerCase()) ? 1 : 0;
      stmt.run(uuid, username || cleanEmail.split('@')[0], cleanEmail, JSON.stringify(tags), canEdit, '');
      count++;
    }
    logAudit(session.username, 'users.import_csv', `${count} user(s)`, '', ip);
    return sendJson(res, 200, { status: 'ok', imported: count });
  }

  if (req.method === 'POST' && subPath === '/admin-api/users') {
    const username = String(body?.username || '').trim();
    const email = body?.email ? String(body.email).trim() : null;
    if (!username) return sendJson(res, 400, { error: 'Username is required' });
    const uuid = String(body?.uuid || '').trim() || crypto.randomUUID();
    const tags = parseTags(body?.tags ?? ['member']);
    const canEdit = body?.can_edit ? 1 : 0;
    const visitCardUrl = String(body?.visit_card_url || '').trim();
    const notes = String(body?.notes || '').trim();
    const info = db
      .prepare(
        'INSERT INTO users (uuid, email, username, tags_json, can_edit, visit_card_url, notes) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(uuid, email, username, JSON.stringify(tags), canEdit, visitCardUrl, notes);
    logAudit(session.username, 'user.create', email || username, `tags=${tags.join(',')}`, ip);
    return sendJson(res, 201, { id: Number(info.lastInsertRowid), uuid });
  }

  const userMatch = subPath.match(/^\/admin-api\/users\/(\d+)$/);
  if (userMatch) {
    const id = Number(userMatch[1]);
    if (req.method === 'PUT') {
      const username = String(body?.username || '').trim();
      const email = body?.email ? String(body.email).trim() : null;
      const tags = parseTags(body?.tags);
      const canEdit = body?.can_edit ? 1 : 0;
      const visitCardUrl = String(body?.visit_card_url || '').trim();
      const notes = String(body?.notes || '').trim();
      db.prepare(
        "UPDATE users SET username = ?, email = ?, tags_json = ?, can_edit = ?, visit_card_url = ?, notes = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(username, email, JSON.stringify(tags), canEdit, visitCardUrl, notes, id);
      logAudit(session.username, 'user.update', String(id), `${username} tags=${tags.join(',')}`, ip);
      return sendJson(res, 200, { status: 'ok' });
    }
    if (req.method === 'DELETE') {
      db.prepare('DELETE FROM users WHERE id = ?').run(id);
      logAudit(session.username, 'user.delete', String(id), '', ip);
      return sendJson(res, 200, { status: 'ok' });
    }
  }

  // Rooms CRUD
  if (req.method === 'GET' && subPath === '/admin-api/rooms') {
    const rows = db.prepare('SELECT * FROM rooms ORDER BY is_start_room DESC, id ASC').all();
    return sendJson(
      res,
      200,
      rows.map((r) => ({ ...r, required_tags: safeJsonParse(r.required_tags_json, []) }))
    );
  }

  if (req.method === 'POST' && subPath === '/admin-api/rooms') {
    const slug = String(body?.slug || '').trim();
    const name = String(body?.name || '').trim();
    const mapUrl = String(body?.map_url || '').trim();
    if (!slug || !name || !mapUrl) {
      return sendJson(res, 400, { error: 'slug, name, and map_url are required' });
    }
    const isStart = body?.is_start_room ? 1 : 0;
    if (isStart) db.prepare('UPDATE rooms SET is_start_room = 0').run();
    const info = db
      .prepare(`
        INSERT INTO rooms (
          slug, name, world, map_url, wam_url, is_start_room, policy_type, required_tags_json,
          enable_chat, enable_chat_upload, can_report, editable,
          primary_color, background_color, loading_logo, login_scene_logo, enabled
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        slug,
        name,
        String(body?.world || 'default').trim(),
        mapUrl,
        String(body?.wam_url || '').trim(),
        isStart,
        Number(body?.policy_type || 1),
        JSON.stringify(parseTags(body?.required_tags)),
        body?.enable_chat === false ? 0 : 1,
        body?.enable_chat_upload ? 1 : 0,
        body?.can_report === false ? 0 : 1,
        body?.editable === false ? 0 : 1,
        String(body?.primary_color || '').trim(),
        String(body?.background_color || '').trim(),
        String(body?.loading_logo || '').trim(),
        String(body?.login_scene_logo || '').trim(),
        body?.enabled === false ? 0 : 1
      );
    logAudit(session.username, 'room.create', slug, name, ip);
    return sendJson(res, 201, { id: Number(info.lastInsertRowid) });
  }

  const roomMatch = subPath.match(/^\/admin-api\/rooms\/(\d+)$/);
  if (roomMatch) {
    const id = Number(roomMatch[1]);
    if (req.method === 'PUT') {
      const isStart = body?.is_start_room ? 1 : 0;
      if (isStart) db.prepare('UPDATE rooms SET is_start_room = 0').run();
      db.prepare(`
        UPDATE rooms SET
          slug = ?, name = ?, world = ?, map_url = ?, wam_url = ?, is_start_room = ?,
          policy_type = ?, required_tags_json = ?, enable_chat = ?, enable_chat_upload = ?,
          can_report = ?, editable = ?, primary_color = ?, background_color = ?,
          loading_logo = ?, login_scene_logo = ?, enabled = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(
        String(body?.slug || '').trim(),
        String(body?.name || '').trim(),
        String(body?.world || 'default').trim(),
        String(body?.map_url || '').trim(),
        String(body?.wam_url || '').trim(),
        isStart,
        Number(body?.policy_type || 1),
        JSON.stringify(parseTags(body?.required_tags)),
        body?.enable_chat ? 1 : 0,
        body?.enable_chat_upload ? 1 : 0,
        body?.can_report ? 1 : 0,
        body?.editable ? 1 : 0,
        String(body?.primary_color || '').trim(),
        String(body?.background_color || '').trim(),
        String(body?.loading_logo || '').trim(),
        String(body?.login_scene_logo || '').trim(),
        body?.enabled === false ? 0 : 1,
        id
      );
      logAudit(session.username, 'room.update', String(id), body?.slug || '', ip);
      return sendJson(res, 200, { status: 'ok' });
    }
    if (req.method === 'DELETE') {
      db.prepare('DELETE FROM rooms WHERE id = ?').run(id);
      logAudit(session.username, 'room.delete', String(id), '', ip);
      return sendJson(res, 200, { status: 'ok' });
    }
  }

  // Textures CRUD
  if (req.method === 'GET' && subPath === '/admin-api/textures') {
    const rows = db.prepare('SELECT * FROM textures ORDER BY id DESC').all();
    return sendJson(
      res,
      200,
      rows.map((t) => ({ ...t, required_tags: safeJsonParse(t.required_tags_json, []) }))
    );
  }

  if (req.method === 'POST' && subPath === '/admin-api/textures') {
    const name = String(body?.name || '').trim();
    const url = String(body?.url || '').trim();
    if (!name || !url) return sendJson(res, 400, { error: 'name and url are required' });
    const textureId = String(body?.texture_id || '').trim() || `tex_${crypto.randomBytes(4).toString('hex')}`;
    const info = db
      .prepare(
        'INSERT INTO textures (texture_id, name, kind, layer, url, required_tags_json, enabled) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        textureId,
        name,
        String(body?.kind || 'woka'),
        String(body?.layer || 'woka'),
        url,
        JSON.stringify(parseTags(body?.required_tags)),
        body?.enabled === false ? 0 : 1
      );
    logAudit(session.username, 'texture.create', textureId, name, ip);
    return sendJson(res, 201, { id: Number(info.lastInsertRowid), texture_id: textureId });
  }

  const texMatch = subPath.match(/^\/admin-api\/textures\/(\d+)$/);
  if (texMatch && req.method === 'DELETE') {
    db.prepare('DELETE FROM textures WHERE id = ?').run(Number(texMatch[1]));
    logAudit(session.username, 'texture.delete', texMatch[1], '', ip);
    return sendJson(res, 200, { status: 'ok' });
  }

  // Announcements CRUD
  if (req.method === 'GET' && subPath === '/admin-api/announcements') {
    return sendJson(res, 200, db.prepare('SELECT * FROM announcements ORDER BY id DESC').all());
  }

  if (req.method === 'POST' && subPath === '/admin-api/announcements') {
    const title = String(body?.title || '').trim();
    const message = String(body?.message || '').trim();
    if (!message) return sendJson(res, 400, { error: 'Message is required' });
    const info = db
      .prepare(
        'INSERT INTO announcements (title, message, type, target_world, active, expires_at, created_by) VALUES (?, ?, ?, ?, 1, ?, ?)'
      )
      .run(
        title,
        message,
        String(body?.type || 'ban_banner'),
        String(body?.target_world || '*'),
        body?.expires_at ? String(body.expires_at) : null,
        session.username
      );
    logAudit(session.username, 'announcement.create', title || 'global', message.slice(0, 80), ip);
    fireWebhook('announcement.created', { id: Number(info.lastInsertRowid), title, message });
    return sendJson(res, 201, { id: Number(info.lastInsertRowid) });
  }

  const annMatch = subPath.match(/^\/admin-api\/announcements\/(\d+)$/);
  if (annMatch) {
    const id = Number(annMatch[1]);
    if (req.method === 'PATCH') {
      db.prepare('UPDATE announcements SET active = ? WHERE id = ?').run(body?.active ? 1 : 0, id);
      return sendJson(res, 200, { status: 'ok' });
    }
    if (req.method === 'DELETE') {
      db.prepare('DELETE FROM announcements WHERE id = ?').run(id);
      logAudit(session.username, 'announcement.delete', String(id), '', ip);
      return sendJson(res, 200, { status: 'ok' });
    }
  }

  // Moderation: Reports & Bans
  if (req.method === 'GET' && subPath === '/admin-api/moderation') {
    const reports = db.prepare('SELECT * FROM reports ORDER BY id DESC LIMIT 100').all();
    const bans = db.prepare('SELECT * FROM bans ORDER BY id DESC LIMIT 100').all();
    return sendJson(res, 200, { reports, bans });
  }

  const reportMatch = subPath.match(/^\/admin-api\/reports\/(\d+)$/);
  if (reportMatch && req.method === 'PATCH') {
    const id = Number(reportMatch[1]);
    const status = ['open', 'resolved', 'dismissed'].includes(body?.status) ? body.status : 'resolved';
    db.prepare(
      "UPDATE reports SET status = ?, resolution_note = ?, resolved_at = datetime('now') WHERE id = ?"
    ).run(status, String(body?.resolution_note || ''), id);
    logAudit(session.username, 'report.update', String(id), `status=${status}`, ip);
    return sendJson(res, 200, { status: 'ok' });
  }

  if (req.method === 'POST' && subPath === '/admin-api/bans') {
    const targetUuid = String(body?.target_uuid || '').trim();
    const targetEmail = String(body?.target_email || '').trim();
    const targetIp = String(body?.target_ip || '').trim();
    if (!targetUuid && !targetEmail && !targetIp) {
      return sendJson(res, 400, { error: 'Provide at least one target (UUID, email, or IP)' });
    }
    let expiresAt = null;
    const durationHours = Number(body?.duration_hours || 0);
    if (durationHours > 0) {
      expiresAt = new Date(Date.now() + durationHours * 3600 * 1000).toISOString();
    }
    const reason = String(body?.reason || 'Violation of office policy').trim();
    const info = db
      .prepare(
        'INSERT INTO bans (target_uuid, target_email, target_ip, reason, banned_by, expires_at, active) VALUES (?, ?, ?, ?, ?, ?, 1)'
      )
      .run(targetUuid, targetEmail, targetIp, reason, session.username, expiresAt);
    logAudit(session.username, 'ban.create', targetEmail || targetUuid || targetIp, reason, ip);
    fireWebhook('ban.created', { id: Number(info.lastInsertRowid), targetUuid, targetEmail, targetIp, reason, expiresAt });
    return sendJson(res, 201, { id: Number(info.lastInsertRowid) });
  }

  const banMatch = subPath.match(/^\/admin-api\/bans\/(\d+)$/);
  if (banMatch && req.method === 'DELETE') {
    db.prepare('UPDATE bans SET active = 0 WHERE id = ?').run(Number(banMatch[1]));
    logAudit(session.username, 'ban.revoke', banMatch[1], '', ip);
    return sendJson(res, 200, { status: 'ok' });
  }

  // Meetings
  if (req.method === 'GET' && subPath === '/admin-api/meetings') {
    return sendJson(res, 200, db.prepare('SELECT * FROM meetings ORDER BY starts_at ASC LIMIT 100').all());
  }

  if (req.method === 'POST' && subPath === '/admin-api/meetings') {
    const title = String(body?.title || '').trim();
    const startsAt = String(body?.starts_at || '').trim();
    if (!title || !startsAt) return sendJson(res, 400, { error: 'title and starts_at are required' });
    const info = db
      .prepare(
        'INSERT INTO meetings (title, room_slug, starts_at, ends_at, organizer, description, source) VALUES (?, ?, ?, ?, ?, ?, \'manual\')'
      )
      .run(
        title,
        String(body?.room_slug || ''),
        startsAt,
        String(body?.ends_at || ''),
        String(body?.organizer || session.username),
        String(body?.description || '')
      );
    logAudit(session.username, 'meeting.create', title, startsAt, ip);
    return sendJson(res, 201, { id: Number(info.lastInsertRowid) });
  }

  const meetingMatch = subPath.match(/^\/admin-api\/meetings\/(\d+)$/);
  if (meetingMatch && req.method === 'DELETE') {
    db.prepare('DELETE FROM meetings WHERE id = ?').run(Number(meetingMatch[1]));
    return sendJson(res, 200, { status: 'ok' });
  }

  // Settings & Security
  if (req.method === 'GET' && subPath === '/admin-api/settings') {
    const settings = getSettingsMap(db);
    const admins = db
      .prepare('SELECT id, username, role, must_change_password, created_at, last_login_at FROM admin_accounts ORDER BY id ASC')
      .all();
    const auditLogs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100').all();
    return sendJson(res, 200, { settings, admins, auditLogs });
  }

  if (req.method === 'PUT' && subPath === '/admin-api/settings') {
    const stmt = db.prepare(
      "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')"
    );
    for (const [k, v] of Object.entries(body || {})) {
      if (typeof k === 'string' && k.length < 80) {
        stmt.run(k, String(v ?? ''));
      }
    }
    logAudit(session.username, 'settings.update', Object.keys(body || {}).join(','), '', ip);
    return sendJson(res, 200, { status: 'ok' });
  }

  // Admin account password change
  if (req.method === 'POST' && subPath === '/admin-api/change-password') {
    const currentPassword = String(body?.currentPassword || '');
    const newPassword = String(body?.newPassword || '');
    if (newPassword.length < 10) {
      return sendJson(res, 400, { error: 'New password must be at least 10 characters' });
    }
    const account = db.prepare('SELECT * FROM admin_accounts WHERE id = ?').get(session.admin_id);
    if (!verifyPassword(currentPassword, account.password_hash)) {
      return sendJson(res, 400, { error: 'Current password is incorrect' });
    }
    db.prepare('UPDATE admin_accounts SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(
      hashPassword(newPassword),
      session.admin_id
    );
    logAudit(session.username, 'admin.password_changed', session.username, '', ip);
    return sendJson(res, 200, { status: 'ok' });
  }

  // Add/delete admin portal accounts (superadmin only)
  if (req.method === 'POST' && subPath === '/admin-api/admins') {
    if (session.role !== 'superadmin') return sendJson(res, 403, { error: 'Superadmin role required' });
    const username = String(body?.username || '').trim();
    const password = String(body?.password || '');
    const role = body?.role === 'moderator' ? 'moderator' : 'superadmin';
    if (!username || password.length < 10) {
      return sendJson(res, 400, { error: 'Username and password (min 10 chars) are required' });
    }
    const info = db
      .prepare('INSERT INTO admin_accounts (username, password_hash, role, must_change_password) VALUES (?, ?, ?, 0)')
      .run(username, hashPassword(password), role);
    logAudit(session.username, 'admin.create', username, `role=${role}`, ip);
    return sendJson(res, 201, { id: Number(info.lastInsertRowid) });
  }

  const adminMatch = subPath.match(/^\/admin-api\/admins\/(\d+)$/);
  if (adminMatch && req.method === 'DELETE') {
    if (session.role !== 'superadmin') return sendJson(res, 403, { error: 'Superadmin role required' });
    const id = Number(adminMatch[1]);
    if (id === session.admin_id) return sendJson(res, 400, { error: 'Cannot delete your own active account' });
    db.prepare('DELETE FROM admin_accounts WHERE id = ?').run(id);
    logAudit(session.username, 'admin.delete', String(id), '', ip);
    return sendJson(res, 200, { status: 'ok' });
  }

  // Full JSON backup export
  if (req.method === 'GET' && subPath === '/admin-api/backup') {
    const dump = {
      exportedAt: new Date().toISOString(),
      users: db.prepare('SELECT * FROM users').all(),
      rooms: db.prepare('SELECT * FROM rooms').all(),
      textures: db.prepare('SELECT * FROM textures').all(),
      announcements: db.prepare('SELECT * FROM announcements').all(),
      bans: db.prepare('SELECT * FROM bans').all(),
      meetings: db.prepare('SELECT * FROM meetings').all(),
      settings: getSettingsMap(db)
    };
    logAudit(session.username, 'backup.export', 'json', '', ip);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="workadventure-admin-backup-${new Date().toISOString().slice(0, 10)}.json"`
    });
    res.end(JSON.stringify(dump, null, 2));
    return;
  }

  return sendJson(res, 404, { error: 'Not found' });
}
