import crypto from 'node:crypto';
import { config } from './config.js';
import { getDb, getSettingsMap, safeJsonParse, logAudit } from './db.js';
import { BUILTIN_WOKA_TEXTURES, BUILTIN_COMPANION_TEXTURES } from './builtin-textures.js';

export async function fireWebhook(event, payload, forceUrl = null) {
  try {
    const settings = getSettingsMap();
    const url = (forceUrl || settings.n8n_webhook_url || '').trim();
    if (!url) return { ok: false, error: 'Webhook URL is not configured' };
    if (!forceUrl) {
      if (event === 'report.created' && settings.n8n_notify_reports !== 'true') return { ok: false, skipped: true };
      if (event === 'ban.created' && settings.n8n_notify_bans !== 'true') return { ok: false, skipped: true };
      if (event === 'announcement.created' && settings.n8n_notify_announcements !== 'true') return { ok: false, skipped: true };
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-WorkAdventure-Event': event },
      body: JSON.stringify({ event, timestamp: new Date().toISOString(), data: payload }),
      signal: AbortSignal.timeout(6000)
    });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function extractRoomSlug(playUri) {
  if (!playUri) return config.defaultStartRoom;
  try {
    const u = new URL(playUri);
    return u.pathname || config.defaultStartRoom;
  } catch {
    return String(playUri).split('#')[0].split('?')[0];
  }
}

function findRoomForPlayUri(db, playUri) {
  const slug = extractRoomSlug(playUri);
  const normalized = slug.startsWith('/') ? slug : '/' + slug;
  const noSlash = normalized.replace(/^\/+/, '');

  // 1. Exact slug match (with or without leading slash)
  let room = db
    .prepare('SELECT * FROM rooms WHERE (slug = ? OR slug = ?) AND enabled = 1')
    .get(normalized, noSlash);

  // 2. Root path -> start room
  if (!room && (normalized === '/' || normalized === '')) {
    room = db.prepare('SELECT * FROM rooms WHERE is_start_room = 1 AND enabled = 1').get();
  }

  // 3. Match by map_url suffix (e.g. /conference.tmj matching a room whose map_url ends with /conference.tmj)
  if (!room && noSlash) {
    room = db
      .prepare('SELECT * FROM rooms WHERE enabled = 1 AND (map_url LIKE ? OR wam_url LIKE ?) LIMIT 1')
      .get(`%/${noSlash}`, `%/${noSlash}`);
  }

  const startRoom = db.prepare('SELECT * FROM rooms WHERE is_start_room = 1 AND enabled = 1').get();
  return { room, startRoom, slug: normalized };
}

function findActiveBan(db, { uuid, email, ip }) {
  const nowIso = new Date().toISOString();
  db.prepare(
    "UPDATE bans SET active = 0 WHERE active = 1 AND expires_at IS NOT NULL AND expires_at != '' AND expires_at <= ?"
  ).run(nowIso);

  const conditions = [];
  const params = [];
  if (uuid) {
    conditions.push('target_uuid = ?');
    params.push(uuid);
  }
  if (email) {
    conditions.push('LOWER(target_email) = LOWER(?)');
    params.push(email);
  }
  if (ip) {
    conditions.push('target_ip = ?');
    params.push(ip);
  }
  if (conditions.length === 0) return null;

  return db
    .prepare(`SELECT * FROM bans WHERE active = 1 AND (${conditions.join(' OR ')}) ORDER BY id DESC LIMIT 1`)
    .get(...params);
}

function normalizePlayUrl(slug) {
  const cleanSlug = slug.startsWith('/') ? slug : '/' + slug;
  return `https://${config.workadventureDomain}${cleanSlug}`;
}

export async function handleWorkAdventureApi(req, res, pathname, query, body, sendJson) {
  const db = getDb();
  const settings = getSettingsMap(db);

  // 1. Capabilities
  if (req.method === 'GET' && pathname === '/api/capabilities') {
    const customTexCount = db.prepare('SELECT COUNT(*) AS c FROM textures WHERE enabled = 1').get().c;
    const caps = {
      'api/save-name': 'v1',
      'api/save-textures': 'v1',
      'api/save-companion-texture': 'v1',
      'api/chat/members': 'v1',
      'api/members': 'v1'
    };
    if (customTexCount > 0) {
      caps['api/woka/list'] = 'v1';
    }
    return sendJson(res, 200, caps);
  }

  // 2. Map resolution
  if (req.method === 'GET' && pathname === '/api/map') {
    const playUri = query.get('playUri') || '';
    const { room, startRoom, slug } = findRoomForPlayUri(db, playUri);

    if (!room) {
      let fallbackMapUrl;
      let fallbackWamUrl;
      if (slug.startsWith('/_/global/')) {
        fallbackMapUrl = 'https://' + slug.slice('/_/global/'.length);
      } else if (slug.startsWith('/~/')) {
        fallbackWamUrl = `https://${config.workadventureDomain}/map-storage/${slug.slice(3)}`;
      } else if (/\.(tmj|json)$/i.test(slug) && startRoom?.map_url) {
        // Resolve relative sibling map (e.g. /conference.tmj) against the start room's map_url directory
        try {
          fallbackMapUrl = new URL(slug.replace(/^\/+/, ''), startRoom.map_url).toString();
        } catch {
          fallbackMapUrl = `https://${config.workadventureDomain}${slug}`;
        }
      } else if (startRoom?.map_url) {
        fallbackMapUrl = startRoom.map_url;
      } else {
        fallbackMapUrl = `https://${config.workadventureDomain}${slug}`;
      }
      return sendJson(res, 200, {
        mapUrl: fallbackMapUrl,
        wamUrl: fallbackWamUrl || undefined,
        group: startRoom?.world || 'default',
        authenticationMandatory: settings.allow_guest_access !== 'true',
        policy_type: Number(settings.default_policy_type || 1),
        tags: [],
        enableChat: settings.default_enable_chat === 'true',
        enableChatUpload: settings.default_enable_chat_upload === 'true',
        enableChatOnlineList: settings.default_enable_chat_online_list !== 'false',
        enableChatDisconnectedList: settings.default_enable_chat_disconnected_list !== 'false',
        canReport: settings.default_can_report === 'true',
        editable: true,
        showPoweredBy: settings.show_powered_by === 'true',
        loadingLogo: settings.default_loading_logo || undefined,
        loginSceneLogo: settings.default_login_logo || undefined,
        primaryColor: settings.default_primary_color || undefined,
        backgroundColor: settings.default_background_color || undefined,
        contactPage: settings.contact_page || undefined
      });
    }

    const requiredTags = safeJsonParse(room.required_tags_json, []);
    const payload = {
      mapUrl: room.map_url,
      wamUrl: room.wam_url || undefined,
      group: room.world || 'default',
      authenticationMandatory: room.policy_type === 2 || room.policy_type === 3,
      policy_type: room.policy_type,
      tags: requiredTags,
      enableChat: Boolean(room.enable_chat),
      enableChatUpload: Boolean(room.enable_chat_upload),
      enableChatOnlineList: Boolean(room.enable_chat_online_list),
      enableChatDisconnectedList: Boolean(room.enable_chat_disconnected_list),
      canReport: Boolean(room.can_report),
      editable: Boolean(room.editable),
      showPoweredBy: settings.show_powered_by === 'true',
      loadingLogo: room.loading_logo || settings.default_loading_logo || undefined,
      loginSceneLogo: room.login_scene_logo || settings.default_login_logo || undefined,
      primaryColor: room.primary_color || settings.default_primary_color || undefined,
      backgroundColor: room.background_color || settings.default_background_color || undefined,
      contactPage: settings.contact_page || undefined,
      metatags: {
        title: `${room.name} — ${settings.workspace_name || 'WorkAdventure'}`,
        description: room.description || `Virtual office room: ${room.name}`
      }
    };
    return sendJson(res, 200, payload);
  }

  // 3. Room access & user provisioning
  if (req.method === 'GET' && pathname === '/api/room/access') {
    const userIdentifier = query.get('userIdentifier') || '';
    const playUri = query.get('playUri') || '';
    const ipAddress = query.get('ipAddress') || '';
    const characterTextureIds = Array.from(
      new Set([
        ...query.getAll('characterTextureIds'),
        ...query.getAll('characterTextureIds[]')
      ].map((s) => String(s).trim()).filter(Boolean))
    );
    const companionTextureId = (query.get('companionTextureId') || '').trim();

    const isEmail = userIdentifier.includes('@');
    let user = null;
    if (userIdentifier) {
      user = isEmail
        ? db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR uuid = ?').get(userIdentifier, userIdentifier)
        : db.prepare('SELECT * FROM users WHERE uuid = ? OR LOWER(email) = LOWER(?)').get(userIdentifier, userIdentifier);
    }

    const activeBan = findActiveBan(db, {
      uuid: user?.uuid || userIdentifier,
      email: user?.email || (isEmail ? userIdentifier : ''),
      ip: ipAddress
    });

    if (activeBan) {
      return sendJson(res, 200, {
        status: 'error',
        type: 'error',
        title: 'Access Denied',
        subtitle: 'You have been banned from this virtual office',
        details: activeBan.reason || 'Banned by administrator',
        code: 'BANNED'
      });
    }

    const { room } = findRoomForPlayUri(db, playUri);

    if (!user && userIdentifier) {
      const newUuid = isEmail ? crypto.randomUUID() : userIdentifier;
      const defaultName = isEmail ? userIdentifier.split('@')[0] : `User-${userIdentifier.slice(0, 6)}`;
      db.prepare(`
        INSERT OR IGNORE INTO users (uuid, email, username, tags_json, can_edit, last_ip, last_seen_at)
        VALUES (?, ?, ?, '["member"]', 0, ?, datetime('now'))
      `).run(newUuid, isEmail ? userIdentifier : null, defaultName, ipAddress);
      user = db.prepare('SELECT * FROM users WHERE uuid = ? OR LOWER(email) = LOWER(?)').get(newUuid, userIdentifier);
    } else if (user) {
      db.prepare("UPDATE users SET last_ip = ?, last_seen_at = datetime('now') WHERE id = ?").run(ipAddress, user.id);
    }

    const userTags = user ? safeJsonParse(user.tags_json, ['member']) : ['guest'];
    if (room) {
      const requiredTags = safeJsonParse(room.required_tags_json, []);
      if (room.policy_type === 2 && !userIdentifier) {
        return sendJson(res, 200, {
          status: 'error',
          type: 'unauthorized',
          title: 'Login Required',
          subtitle: 'This room requires authentication',
          details: 'Please sign in to access this room.'
        });
      }
      if (room.policy_type === 3 && requiredTags.length > 0) {
        const isAdmin = userTags.includes('admin');
        const hasTag = requiredTags.some((t) => userTags.includes(t));
        if (!isAdmin && !hasTag) {
          return sendJson(res, 200, {
            status: 'error',
            type: 'unauthorized',
            title: 'Restricted Room',
            subtitle: 'Missing required role or tag',
            details: `Required tag: ${requiredTags.join(', ')}`
          });
        }
      }
    }

    const nowIso = new Date().toISOString();
    const world = room?.world || 'default';
    const announcements = db
      .prepare(`
        SELECT id, title, message, type FROM announcements
        WHERE active = 1
          AND (target_world = '*' OR target_world = ?)
          AND (expires_at IS NULL OR expires_at = '' OR expires_at > ?)
        ORDER BY id DESC LIMIT 5
      `)
      .all(world, nowIso);

    const savedTextures = user ? safeJsonParse(user.character_textures_json, []) : [];
    const effectiveTags = Array.from(new Set(userTags));

    // Check if any assigned group grants Map Editor permission by default
    const editableGroups = db
      .prepare('SELECT slug FROM groups WHERE can_edit_default = 1')
      .all()
      .map((g) => g.slug);
    const groupGrantsEdit = effectiveTags.some((t) => editableGroups.includes(t));

    if ((user?.can_edit || groupGrantsEdit) && !effectiveTags.includes('editor')) {
      effectiveTags.push('editor');
    }

    const userRoomToken = crypto
      .createHmac('sha256', config.sessionSecret)
      .update(`${user?.uuid || userIdentifier}:${world}`)
      .digest('hex');

    const resolveTexture = (id, builtinMap) => {
      if (!id || typeof id !== 'string') return null;
      const row = db.prepare('SELECT texture_id, url FROM textures WHERE texture_id = ? AND enabled = 1').get(id);
      if (row) return { id: row.texture_id, url: row.url };
      if (builtinMap && builtinMap[id]) return { id, url: builtinMap[id] };
      return null;
    };

    const rawCharIds = characterTextureIds.length > 0 ? characterTextureIds : savedTextures;
    const resolvedCharTextures = rawCharIds
      .map((item) => (typeof item === 'object' && item?.id && item?.url ? item : resolveTexture(item, BUILTIN_WOKA_TEXTURES)))
      .filter(Boolean);

    if (user && characterTextureIds.length > 0 && resolvedCharTextures.length > 0) {
      db.prepare("UPDATE users SET character_textures_json = ?, updated_at = datetime('now') WHERE id = ?").run(
        JSON.stringify(characterTextureIds),
        user.id
      );
    }

    const rawCompId = companionTextureId || user?.companion_texture_id || '';
    const resolvedCompanion = resolveTexture(rawCompId, BUILTIN_COMPANION_TEXTURES);
    if (user && companionTextureId && resolvedCompanion) {
      db.prepare("UPDATE users SET companion_texture_id = ?, updated_at = datetime('now') WHERE id = ?").run(
        companionTextureId,
        user.id
      );
    }

    const isAutoPlaceholderName = !user?.username || /^(User|Guest)-[a-f0-9]{6}$/i.test(user.username);
    const resolvedUsername = isAutoPlaceholderName
      ? (isEmail ? userIdentifier.split('@')[0] : null)
      : user.username;

    return sendJson(res, 200, {
      status: 'ok',
      email: user?.email || (isEmail ? userIdentifier : null),
      username: resolvedUsername,
      userUuid: user?.uuid || userIdentifier || crypto.randomUUID(),
      tags: effectiveTags,
      visitCardUrl: user?.visit_card_url || null,
      isCharacterTexturesValid: true,
      characterTextures: resolvedCharTextures,
      isCompanionTextureValid: true,
      companionTexture: resolvedCompanion || undefined,
      messages: announcements.map((a) => ({
        type: a.type || 'ban_banner',
        message: a.title ? `${a.title}: ${a.message}` : a.message
      })),
      activatedInviteUser: true,
      canEdit: Boolean(user?.can_edit || groupGrantsEdit || effectiveTags.includes('admin') || effectiveTags.includes('editor')),
      world,
      chatID: user?.email || user?.uuid || undefined,
      userRoomToken
    });
  }

  // 4. Same-world rooms (returns full absolute URLs for reliable cross-room broadcasts)
  if (req.method === 'GET' && pathname === '/api/room/sameWorld') {
    const roomUrl = query.get('roomUrl') || '';
    const { room } = findRoomForPlayUri(db, roomUrl);
    const world = room?.world || 'default';
    const rooms = db.prepare('SELECT slug, name FROM rooms WHERE world = ? AND enabled = 1').all(world);
    return sendJson(
      res,
      200,
      rooms.map((r) => ({
        roomUrl: normalizePlayUrl(r.slug),
        name: r.name
      }))
    );
  }

  // 5. Members directory & Chat members
  if (req.method === 'GET' && (pathname === '/api/members' || pathname === '/api/chat/members')) {
    const searchText = (query.get('searchText') || '').trim().toLowerCase();
    const rows = searchText
      ? db
          .prepare(
            "SELECT uuid, username, email, tags_json, visit_card_url FROM users WHERE LOWER(username) LIKE ? OR LOWER(COALESCE(email, '')) LIKE ? ORDER BY username ASC LIMIT 100"
          )
          .all(`%${searchText}%`, `%${searchText}%`)
      : db.prepare('SELECT uuid, username, email, tags_json, visit_card_url FROM users ORDER BY username ASC LIMIT 100').all();

    return sendJson(
      res,
      200,
      rows.map((u) => ({
        id: u.uuid,
        uuid: u.uuid,
        name: u.username,
        email: u.email,
        tags: safeJsonParse(u.tags_json, []),
        visitCardUrl: u.visit_card_url || null
      }))
    );
  }

  // 6. Check ban / Create ban
  if (req.method === 'GET' && pathname === '/api/ban') {
    const uuid = query.get('userIdentifier') || query.get('uuid') || '';
    const ip = query.get('ipAddress') || '';
    const ban = findActiveBan(db, { uuid, email: uuid.includes('@') ? uuid : '', ip });
    return sendJson(res, 200, { is_banned: Boolean(ban), message: ban?.reason || '' });
  }

  if (req.method === 'POST' && pathname === '/api/ban') {
    const targetUuid = String(body?.uuidToBan || body?.userIdentifier || '');
    const targetIp = String(body?.ipAddress || '');
    const reason = String(body?.message || body?.reason || 'Banned in-game');
    const byUser = String(body?.byUserUuid || 'moderator');
    if (!targetUuid && !targetIp) {
      return sendJson(res, 400, { error: 'uuidToBan or ipAddress is required' });
    }
    const info = db
      .prepare('INSERT INTO bans (target_uuid, target_ip, reason, banned_by, active) VALUES (?, ?, ?, ?, 1)')
      .run(targetUuid, targetIp, reason, byUser);
    logAudit(byUser, 'wa.ban', targetUuid || targetIp, reason);
    fireWebhook('ban.created', { id: info.lastInsertRowid, targetUuid, targetIp, reason, byUser });
    return sendJson(res, 200, { status: 'ok', id: Number(info.lastInsertRowid) });
  }

  // 7. Player reports
  if (req.method === 'POST' && pathname === '/api/report') {
    const reportedUserUuid = String(body?.reportedUserUuid || body?.reportedUser || 'unknown');
    const reportedByUuid = String(body?.reporterUserUuid || body?.reportedBy || 'unknown');
    const comment = String(body?.reportComment || body?.comment || '');
    const roomUrl = String(body?.roomUrl || '');
    const info = db
      .prepare(
        "INSERT INTO reports (reported_user_uuid, reported_by_uuid, comment, room_url, status) VALUES (?, ?, ?, ?, 'open')"
      )
      .run(reportedUserUuid, reportedByUuid, comment, roomUrl);
    logAudit(reportedByUuid, 'wa.report', reportedUserUuid, comment);
    fireWebhook('report.created', {
      id: Number(info.lastInsertRowid),
      reportedUserUuid,
      reportedByUuid,
      comment,
      roomUrl
    });
    return sendJson(res, 200, { status: 'ok', id: Number(info.lastInsertRowid) });
  }

  // 8. Save user display name (WorkAdventure expects HTTP 204)
  if (req.method === 'POST' && pathname === '/api/save-name') {
    const userIdentifier = String(body?.userIdentifier || '').trim();
    const name = String(body?.name || '').trim().slice(0, 64);
    if (!userIdentifier || !name) {
      return sendJson(res, 400, { error: 'userIdentifier and name are required' });
    }
    const existing = db
      .prepare('SELECT id FROM users WHERE uuid = ? OR LOWER(email) = LOWER(?)')
      .get(userIdentifier, userIdentifier);
    if (existing) {
      db.prepare("UPDATE users SET username = ?, updated_at = datetime('now') WHERE id = ?").run(name, existing.id);
    } else {
      const isEmail = userIdentifier.includes('@');
      db.prepare(
        "INSERT OR IGNORE INTO users (uuid, email, username, tags_json) VALUES (?, ?, ?, '[\"member\"]')"
      ).run(isEmail ? crypto.randomUUID() : userIdentifier, isEmail ? userIdentifier : null, name);
    }
    res.writeHead(204);
    res.end();
    return true;
  }

  // 9. Save user Woka & Companion textures (WorkAdventure expects HTTP 204)
  if (req.method === 'POST' && pathname === '/api/save-textures') {
    const userIdentifier = String(body?.userIdentifier || '').trim();
    const rawTextures = body?.textures ?? body?.textureIds ?? body?.characterTextureIds ?? [];
    const textures = Array.isArray(rawTextures) ? rawTextures : [];
    const companion = body?.companionTextureId !== undefined ? String(body.companionTextureId || '') : null;
    if (!userIdentifier) {
      return sendJson(res, 400, { error: 'userIdentifier is required' });
    }
    let existing = db
      .prepare('SELECT id FROM users WHERE uuid = ? OR LOWER(email) = LOWER(?)')
      .get(userIdentifier, userIdentifier);
    if (!existing) {
      const isEmail = userIdentifier.includes('@');
      const defaultName = isEmail ? userIdentifier.split('@')[0] : `Guest-${userIdentifier.slice(0, 6)}`;
      db.prepare(
        "INSERT OR IGNORE INTO users (uuid, email, username, tags_json) VALUES (?, ?, ?, '[\"member\"]')"
      ).run(isEmail ? crypto.randomUUID() : userIdentifier, isEmail ? userIdentifier : null, defaultName);
      existing = db
        .prepare('SELECT id FROM users WHERE uuid = ? OR LOWER(email) = LOWER(?)')
        .get(userIdentifier, userIdentifier);
    }
    if (existing) {
      if (companion !== null) {
        db.prepare(
          "UPDATE users SET character_textures_json = ?, companion_texture_id = ?, updated_at = datetime('now') WHERE id = ?"
        ).run(JSON.stringify(textures), companion, existing.id);
      } else {
        db.prepare(
          "UPDATE users SET character_textures_json = ?, updated_at = datetime('now') WHERE id = ?"
        ).run(JSON.stringify(textures), existing.id);
      }
    }
    res.writeHead(204);
    res.end();
    return true;
  }

  // 9b. Save user Companion texture (WorkAdventure expects HTTP 204)
  if (req.method === 'POST' && pathname === '/api/save-companion-texture') {
    const userIdentifier = String(body?.userIdentifier || '').trim();
    const textureId = body?.texture ? String(body.texture) : (body?.companionTextureId ? String(body.companionTextureId) : '');
    if (!userIdentifier) {
      return sendJson(res, 400, { error: 'userIdentifier is required' });
    }
    let existing = db
      .prepare('SELECT id FROM users WHERE uuid = ? OR LOWER(email) = LOWER(?)')
      .get(userIdentifier, userIdentifier);
    if (!existing) {
      const isEmail = userIdentifier.includes('@');
      const defaultName = isEmail ? userIdentifier.split('@')[0] : `Guest-${userIdentifier.slice(0, 6)}`;
      db.prepare(
        "INSERT OR IGNORE INTO users (uuid, email, username, tags_json) VALUES (?, ?, ?, '[\"member\"]')"
      ).run(isEmail ? crypto.randomUUID() : userIdentifier, isEmail ? userIdentifier : null, defaultName);
      existing = db
        .prepare('SELECT id FROM users WHERE uuid = ? OR LOWER(email) = LOWER(?)')
        .get(userIdentifier, userIdentifier);
    }
    if (existing) {
      db.prepare(
        "UPDATE users SET companion_texture_id = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(textureId, existing.id);
    }
    res.writeHead(204);
    res.end();
    return true;
  }

  // 10. Custom Woka & Companion textures catalog (tag-gated)
  if (req.method === 'GET' && pathname === '/api/woka/list') {
    const uuid = query.get('uuid') || '';
    const user = uuid
      ? db.prepare('SELECT tags_json FROM users WHERE uuid = ? OR LOWER(email) = LOWER(?)').get(uuid, uuid)
      : null;
    const userTags = user ? safeJsonParse(user.tags_json, ['member']) : ['guest'];
    const isAdmin = userTags.includes('admin');

    const rows = db.prepare('SELECT * FROM textures WHERE enabled = 1 ORDER BY id ASC').all();
    const layers = {
      woka: { collections: [{ name: 'Custom Avatars', textures: [] }] },
      body: { collections: [{ name: 'Custom Bodies', textures: [] }] },
      eyes: { collections: [{ name: 'Custom Eyes', textures: [] }] },
      hair: { collections: [{ name: 'Custom Hair', textures: [] }] },
      clothes: { collections: [{ name: 'Custom Clothes', textures: [] }] },
      hat: { collections: [{ name: 'Custom Hats', textures: [] }] },
      accessory: { collections: [{ name: 'Custom Accessories', textures: [] }] }
    };

    for (const t of rows) {
      if (t.kind !== 'woka') continue;
      const reqTags = safeJsonParse(t.required_tags_json, []);
      if (reqTags.length > 0 && !isAdmin && !reqTags.some((tag) => userTags.includes(tag))) {
        continue;
      }
      const bucket = layers[t.layer] || layers.woka;
      bucket.collections[0].textures.push({
        id: t.texture_id,
        name: t.name,
        url: t.url
      });
    }

    return sendJson(res, 200, layers);
  }

  return false;
}
