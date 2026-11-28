import {
  state,
  POLICY_LABELS,
  esc,
  API_BASE,
  toast,
  api,
  openModal,
  closeModal,
  loadGroupsCache,
  renderTagPill,
  renderTagPickerHtml,
  mountTagPicker,
  formatTime
} from './api.js';

function renderRoomPreviewStage(room, defaults = {}) {
  const bg = room.background_color || defaults.backgroundColor || '#101c1f';
  const primary = room.primary_color || defaults.primaryColor || '#0e7c66';
  const logo = room.loading_logo || room.login_scene_logo || defaults.loadingLogo || '';
  const thumb = room.preview_image || '';
  const bgStyle = thumb
    ? `background-image:linear-gradient(rgba(10,18,22,0.52),rgba(10,18,22,0.68)),url('${esc(thumb)}');background-color:${esc(bg)};`
    : `background-color:${esc(bg)};`;
  return `
    <div class="room-preview-stage" style="${bgStyle}">
      <div class="room-preview-badges">
        ${room.is_start_room ? '<span class="pill pill-accent" style="background:rgba(14,124,102,0.92);color:#fff">Start room</span>' : `<span class="pill pill-subtle" style="background:rgba(15,23,26,0.72);color:#e2e8f0;border-color:rgba(255,255,255,0.16)">${esc(room.world || 'default')}</span>`}
        <span class="pill pill-subtle" style="background:rgba(15,23,26,0.72);color:#e2e8f0;border-color:rgba(255,255,255,0.16)">${esc(POLICY_LABELS[room.policy_type] || 'Public')}</span>
      </div>
      <div class="room-preview-overlay">
        ${logo ? `<img class="room-preview-logo" src="${esc(logo)}" alt="${esc(room.name)}" />` : ''}
        <div class="room-preview-title">${esc(room.name || 'Untitled Room')}</div>
        <div class="room-preview-bar"><span style="background:${esc(primary)}"></span></div>
      </div>
    </div>
  `;
}

export async function renderOverview(el, navigate) {
  const data = await api('/admin-api/overview');
  document.getElementById('sidebar-workspace').textContent = data.workspaceName;

  const startRoom = data.startRoom || {
    name: data.workspaceName,
    slug: '/',
    world: 'default',
    policy_type: 1,
    is_start_room: 1
  };
  const totalTagged = (data.groupsBreakdown || []).reduce((acc, g) => acc + g.count, 0) || 1;

  el.innerHTML = `
    <section class="hero-banner">
      <div class="hero-main">
        <div>
          <div class="hero-meta-row" style="margin-bottom:10px">
            <span class="pill ${data.apiTokenConfigured ? 'pill-accent' : 'pill-warn'}">${data.apiTokenConfigured ? 'Admin API secured' : 'API token unset'}</span>
            <span class="pill ${data.oidcEnabled ? 'pill-accent' : 'pill-subtle'}">${data.oidcEnabled ? `${esc(data.oidcProviderName)} enabled` : 'Local auth only'}</span>
          </div>
          <h2>${esc(data.workspaceName)}</h2>
          <p class="muted" style="margin:0">Hosting at <code>https://${esc(data.domain)}</code></p>
        </div>
        <div class="hero-actions">
          <a class="btn btn-primary btn-sm" href="https://${esc(data.domain)}" target="_blank" rel="noopener">Launch Virtual Office</a>
          <button class="btn btn-ghost btn-sm" data-goto="rooms" type="button">Manage rooms</button>
          <button class="btn btn-ghost btn-sm" data-goto="groups" type="button">Groups &amp; roles</button>
          <button class="btn btn-ghost btn-sm" data-goto="settings" type="button">Configure Authentik SSO</button>
        </div>
      </div>
      <div style="display:flex;flex-direction:column">
        ${renderRoomPreviewStage(startRoom, data.branding)}
        <div style="padding:12px 16px;background:var(--surface-subtle);font-size:12.5px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex:1">
          <span class="muted truncate">Start path: <code>${esc(startRoom.slug)}</code></span>
          <a href="https://${esc(data.domain)}${esc(startRoom.slug.startsWith('/') ? startRoom.slug : '/' + startRoom.slug)}" target="_blank" rel="noopener">Open</a>
        </div>
      </div>
    </section>

    <div class="card" style="padding:0;overflow:hidden">
      <div class="stat-strip" style="border-top:none;background:var(--surface)">
        <div class="stat-cell"><div class="stat-label">Members</div><div class="stat-value">${data.stats.users}</div></div>
        <div class="stat-cell"><div class="stat-label">Groups &amp; Roles</div><div class="stat-value">${data.stats.groups}</div></div>
        <div class="stat-cell"><div class="stat-label">Active Rooms</div><div class="stat-value">${data.stats.rooms}</div></div>
        <div class="stat-cell"><div class="stat-label">Custom Textures</div><div class="stat-value">${data.stats.textures}</div></div>
        <div class="stat-cell"><div class="stat-label">Announcements</div><div class="stat-value">${data.stats.activeAnnouncements}</div></div>
        <div class="stat-cell"><div class="stat-label">Open Reports</div><div class="stat-value" style="${data.stats.openReports ? 'color:var(--highlight)' : ''}">${data.stats.openReports}</div></div>
        <div class="stat-cell"><div class="stat-label">Active Bans</div><div class="stat-value" style="${data.stats.activeBans ? 'color:var(--danger)' : ''}">${data.stats.activeBans}</div></div>
      </div>
    </div>

    <div class="grid-asymmetric">
      <div>
        <div class="card">
          <div class="card-header">
            <h3>Role &amp; Group Distribution</h3>
            <button class="btn btn-ghost btn-sm" data-goto="groups" type="button">Manage groups</button>
          </div>
          <div class="dist-bar">
            ${(data.groupsBreakdown || [])
              .filter((g) => g.count > 0)
              .map((g) => `<div style="width:${Math.max(4, Math.round((g.count / totalTagged) * 100))}%;background:${esc(g.color)}" title="${esc(g.name)}: ${g.count}"></div>`)
              .join('') || '<div style="width:100%;background:var(--border)"></div>'}
          </div>
          <div class="chip-bar">
            ${(data.groupsBreakdown || []).map((g) => `
              <span class="pill" style="background:${esc(g.color)}18;color:${esc(g.color)};border-color:${esc(g.color)}33">
                <span class="color-dot" style="background:${esc(g.color)}"></span>
                ${esc(g.name)} (${g.count})
              </span>
            `).join('')}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3>Recent Audit Activity</h3>
            <button class="btn btn-ghost btn-sm" data-goto="settings" type="button">Full log</button>
          </div>
          <div class="table-wrap"><table>
            <thead><tr><th>Actor</th><th>Action</th><th>Target</th><th>When</th></tr></thead>
            <tbody>
              ${data.recentAudit.length === 0 ? '<tr><td colspan="4" class="muted">No activity recorded yet.</td></tr>' : data.recentAudit.map((a) => `
                <tr>
                  <td><strong>${esc(a.actor)}</strong></td>
                  <td><span class="pill pill-subtle mono">${esc(a.action)}</span></td>
                  <td class="small">${esc(a.target || '-')}</td>
                  <td class="small muted">${esc(formatTime(a.created_at))}</td>
                </tr>`).join('')}
            </tbody>
          </table></div>
        </div>
      </div>

      <div>
        <div class="card">
          <div class="card-header">
            <h3>Upcoming Meetings</h3>
            <button class="btn btn-ghost btn-sm" data-goto="calendar" type="button">Calendar</button>
          </div>
          ${data.upcomingMeetings.length === 0 ? '<p class="muted" style="margin:0">No upcoming meetings scheduled. Sync via n8n webhook or add one manually.</p>' : `
            <div class="table-wrap"><table>
              <thead><tr><th>Title</th><th>Starts</th></tr></thead>
              <tbody>
                ${data.upcomingMeetings.map((m) => `
                  <tr>
                    <td><strong>${esc(m.title)}</strong><div class="small muted">${esc(m.room_slug || 'General')}</div></td>
                    <td class="small">${esc(formatTime(m.starts_at))}</td>
                  </tr>`).join('')}
              </tbody>
            </table></div>`}
        </div>
      </div>
    </div>
  `;

  el.querySelectorAll('[data-goto]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.goto));
  });
}

export async function renderUsers(el, reload) {
  await loadGroupsCache();
  const users = await api('/admin-api/users');
  state.cache.users = users;
  let activeGroupFilter = '';

  el.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Users</h2>
        <p class="page-subtitle">Manage office members, assign groups/roles, and toggle Map Editor access.</p>
      </div>
      <div class="header-actions">
        <button class="btn btn-ghost btn-sm" id="btn-import-csv" type="button">Import CSV</button>
        <a class="btn btn-ghost btn-sm" href="${API_BASE}/admin-api/users/export.csv">Export CSV</a>
        <button class="btn btn-primary btn-sm" id="btn-add-user" type="button">Add user</button>
      </div>
    </div>

    <div class="filter-bar">
      <div class="chip-bar" id="user-group-filters">
        <button class="filter-chip active" data-filter-group="" type="button">All (${users.length})</button>
        ${state.groups.map((g) => `<button class="filter-chip" data-filter-group="${esc(g.slug)}" type="button"><span class="color-dot" style="background:${esc(g.color)}"></span>${esc(g.name)}</button>`).join('')}
      </div>
      <input type="search" id="user-search" placeholder="Search name, email, or tag..." style="min-width:240px" />
    </div>

    <div class="card table-wrap" style="padding:0">
      <table>
        <thead><tr><th>Member</th><th>Email</th><th>Groups &amp; Roles</th><th>Map Editor</th><th>Last Seen</th><th>Actions</th></tr></thead>
        <tbody id="users-tbody"></tbody>
      </table>
    </div>
  `;

  function renderAvatar(u) {
    if (u.preview?.type === 'photo') {
      return `<div class="user-avatar"><img src="${esc(u.preview.url)}" alt="${esc(u.username)}" /></div>`;
    }
    if (u.preview?.type === 'sprite') {
      return `<div class="user-avatar"><div class="user-avatar-sprite" style="background-image:url('${esc(u.preview.url)}')"></div></div>`;
    }
    return `<div class="user-avatar">${esc((u.username || '?').slice(0, 1).toUpperCase())}</div>`;
  }

  function drawRows() {
    const q = (document.getElementById('user-search')?.value || '').trim().toLowerCase();
    const list = users.filter((u) => {
      if (activeGroupFilter && !(u.tags || []).includes(activeGroupFilter)) return false;
      if (!q) return true;
      return `${u.username} ${u.email || ''} ${(u.tags || []).join(' ')}`.toLowerCase().includes(q);
    });

    document.getElementById('users-tbody').innerHTML = list.length === 0
      ? '<tr><td colspan="6" class="muted" style="padding:24px">No matching users found.</td></tr>'
      : list.map((u) => `
          <tr>
            <td>
              <div class="user-cell">
                ${renderAvatar(u)}
                <div>
                  <strong>${esc(u.username)}</strong>
                  <div class="small muted mono" style="background:none;padding:0">${esc(u.uuid.slice(0, 12))}</div>
                </div>
              </div>
            </td>
            <td class="small">${esc(u.email || '-')}</td>
            <td><div class="chip-bar">${(u.tags || []).map((t) => renderTagPill(t)).join('') || '<span class="muted small">None</span>'}</div></td>
            <td>
              <button class="toggle-btn ${u.can_edit ? 'on' : ''}" data-toggle-edit="${u.id}" data-cur="${u.can_edit ? '1' : '0'}" type="button">
                ${u.can_edit ? 'Allowed' : 'Disabled'}
              </button>
            </td>
            <td class="small muted">${esc(formatTime(u.last_seen_at))}</td>
            <td>
              <div class="chip-bar">
                <button class="btn btn-ghost btn-sm" data-edit-user="${u.id}" type="button">Edit</button>
                <button class="btn btn-danger btn-sm" data-del-user="${u.id}" type="button">Delete</button>
              </div>
            </td>
          </tr>`).join('');
  }
  drawRows();

  function openUserModal(u = null) {
    openModal(u ? `Edit ${u.username}` : 'Add user', `
      <form id="user-form" class="form-stack">
        <div class="form-row">
          <label><span>Display name</span><input id="u-name" value="${esc(u?.username || '')}" required /></label>
          <label><span>Email (OIDC / Google)</span><input id="u-email" type="email" value="${esc(u?.email || '')}" placeholder="name@company.com" /></label>
        </div>
        <label>
          <span>Groups, Roles &amp; Tags</span>
          ${renderTagPickerHtml(u?.tags || ['member'], 'u-tags-extra')}
        </label>
        <div class="form-row">
          <label><span>Avatar / Photo URL (optional)</span><input id="u-avatar" type="url" value="${esc(u?.avatar_url || '')}" placeholder="https://..." /></label>
          <label><span>Visit card URL (optional)</span><input id="u-card" type="url" value="${esc(u?.visit_card_url || '')}" placeholder="https://..." /></label>
        </div>
        <label><span>Admin notes</span><input id="u-notes" value="${esc(u?.notes || '')}" placeholder="Team, department, or notes" /></label>
        <label class="checkbox-row"><input type="checkbox" id="u-edit" ${u?.can_edit ? 'checked' : ''} /><span>Allow WorkAdventure Map Editor</span></label>
        <button class="btn btn-primary" type="submit">${u ? 'Save changes' : 'Create user'}</button>
      </form>
    `, (body) => {
      const getSelectedTags = mountTagPicker(body, 'u-tags-extra');
      body.querySelector('#user-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const payload = {
          username: body.querySelector('#u-name').value,
          email: body.querySelector('#u-email').value,
          tags: getSelectedTags(),
          avatar_url: body.querySelector('#u-avatar').value,
          visit_card_url: body.querySelector('#u-card').value,
          notes: body.querySelector('#u-notes').value,
          can_edit: body.querySelector('#u-edit').checked
        };
        try {
          if (u) await api(`/admin-api/users/${u.id}`, { method: 'PUT', body: payload });
          else await api('/admin-api/users', { method: 'POST', body: payload });
          toast(u ? 'User updated' : 'User created');
          closeModal();
          reload('users');
        } catch (err) { toast(err.message, 'error'); }
      });
    });
  }

  document.getElementById('user-search').addEventListener('input', drawRows);
  document.getElementById('user-group-filters').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-filter-group]');
    if (!btn) return;
    activeGroupFilter = btn.dataset.filterGroup;
    document.querySelectorAll('#user-group-filters .filter-chip').forEach((b) => b.classList.toggle('active', b === btn));
    drawRows();
  });

  document.getElementById('btn-add-user').addEventListener('click', () => openUserModal());
  document.getElementById('btn-import-csv').addEventListener('click', () => {
    openModal('Import users from CSV', `
      <form id="csv-form" class="form-stack">
        <p class="small muted" style="margin:0">Columns: <code>username,email,tags,can_edit</code> (separate multiple tags with <code>;</code>)</p>
        <textarea id="csv-text" placeholder="alice,alice@company.com,admin;editor,true" required></textarea>
        <button class="btn btn-primary" type="submit">Import users</button>
      </form>
    `, (body) => {
      body.querySelector('#csv-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          const res = await api('/admin-api/users/import-csv', {
            method: 'POST',
            body: { csv: body.querySelector('#csv-text').value }
          });
          toast(`Imported ${res.imported} user(s)`);
          closeModal();
          reload('users');
        } catch (err) { toast(err.message, 'error'); }
      });
    });
  });

  document.getElementById('users-tbody').addEventListener('click', async (e) => {
    const toggleBtn = e.target.closest('[data-toggle-edit]');
    if (toggleBtn) {
      const id = toggleBtn.dataset.toggleEdit;
      const next = toggleBtn.dataset.cur !== '1';
      try {
        await api(`/admin-api/users/${id}/quick`, { method: 'PATCH', body: { can_edit: next } });
        toast(next ? 'Map Editor enabled' : 'Map Editor disabled');
        reload('users');
      } catch (err) { toast(err.message, 'error'); }
      return;
    }
    const editId = e.target.dataset.editUser;
    const delId = e.target.dataset.delUser;
    if (editId) {
      const u = users.find((x) => String(x.id) === editId);
      if (u) openUserModal(u);
    } else if (delId && confirm('Delete this user?')) {
      await api(`/admin-api/users/${delId}`, { method: 'DELETE' });
      toast('User deleted');
      reload('users');
    }
  });
}

export async function renderRooms(el, reload) {
  await loadGroupsCache();
  const [rooms, settingsData] = await Promise.all([api('/admin-api/rooms'), api('/admin-api/settings')]);
  const defaults = {
    primaryColor: settingsData.settings.default_primary_color || '#0e7c66',
    backgroundColor: settingsData.settings.default_background_color || '#101c1f',
    loadingLogo: settingsData.settings.default_loading_logo || ''
  };

  el.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Rooms &amp; Maps</h2>
        <p class="page-subtitle">Configure floor plans, visual previews, access policies, and room-level branding.</p>
      </div>
      <button class="btn btn-primary btn-sm" id="btn-add-room" type="button">Add room</button>
    </div>

    <div class="card-grid" id="rooms-grid">
      ${rooms.length === 0 ? '<div class="card muted">No rooms configured yet.</div>' : rooms.map((r) => {
        const roomUrl = `https://${state.domain}${r.slug.startsWith('/') ? r.slug : '/' + r.slug}`;
        return `
          <article class="room-card">
            ${renderRoomPreviewStage(r, defaults)}
            <div class="room-card-body">
              <div>
                <div style="font-weight:700;font-size:15px">${esc(r.name)}</div>
                <div class="small muted mono" style="background:none;padding:0;margin-top:2px;word-break:break-all">${esc(r.slug)}</div>
              </div>
              ${r.description ? `<p class="small secondary" style="margin:0">${esc(r.description)}</p>` : ''}
              <div class="chip-bar">
                ${(r.required_tags || []).map((t) => renderTagPill(t)).join('')}
                ${r.enable_chat ? '<span class="pill pill-subtle">Chat</span>' : ''}
                ${r.editable ? '<span class="pill pill-subtle">Map Editor</span>' : ''}
                ${r.enable_chat_upload ? '<span class="pill pill-subtle">Uploads</span>' : ''}
              </div>
            </div>
            <div class="room-card-footer">
              <a class="btn btn-ghost btn-sm" href="${esc(roomUrl)}" target="_blank" rel="noopener">Enter room</a>
              <div class="chip-bar">
                <button class="btn btn-ghost btn-sm" data-edit-room="${r.id}" type="button">Edit</button>
                <button class="btn btn-danger btn-sm" data-del-room="${r.id}" type="button">Delete</button>
              </div>
            </div>
          </article>
        `;
      }).join('')}
    </div>
  `;

  function openRoomModal(r = null) {
    openModal(r ? `Edit ${r.name}` : 'Add room', `
      <form id="room-form" class="modal-split">
        <div class="form-stack">
          <div class="form-row">
            <label><span>Room name</span><input id="r-name" value="${esc(r?.name || '')}" placeholder="Main Virtual Office" required /></label>
            <label><span>World group</span><input id="r-world" value="${esc(r?.world || 'default')}" /></label>
          </div>
          <label><span>Room slug / path</span><input id="r-slug" value="${esc(r?.slug || '/~/office.wam')}" required /></label>
          <label><span>Map URL (.tmj / .json)</span><input id="r-map" value="${esc(r?.map_url || '')}" required /></label>
          <div class="form-row">
            <label><span>WAM URL (optional)</span><input id="r-wam" value="${esc(r?.wam_url || '')}" /></label>
            <label><span>Access policy</span>
              <select id="r-policy">
                <option value="1" ${(!r || r.policy_type === 1) ? 'selected' : ''}>1 — Public (Anyone)</option>
                <option value="2" ${r?.policy_type === 2 ? 'selected' : ''}>2 — Members only (OIDC)</option>
                <option value="3" ${r?.policy_type === 3 ? 'selected' : ''}>3 — Tag-restricted</option>
              </select>
            </label>
          </div>
          <label><span>Description (optional)</span><input id="r-desc" value="${esc(r?.description || '')}" placeholder="Short note about this floor or room" /></label>
          <label>
            <span>Required Groups / Tags (for policy 3)</span>
            ${renderTagPickerHtml(r?.required_tags || [], 'r-tags-extra')}
          </label>
          <div class="form-row">
            <label><span>Map preview image URL</span><input id="r-thumb" type="url" value="${esc(r?.preview_image || '')}" placeholder="https://.../map-preview.png" /></label>
            <label><span>Loading logo URL</span><input id="r-logo" type="url" value="${esc(r?.loading_logo || '')}" placeholder="https://.../logo.png" /></label>
          </div>
          <div class="form-row">
            <label><span>Primary accent</span>
              <div class="color-input-wrap">
                <input type="color" id="r-pcol-pick" value="${esc(r?.primary_color || defaults.primaryColor)}" />
                <input type="text" id="r-pcol" value="${esc(r?.primary_color || '')}" placeholder="${esc(defaults.primaryColor)}" />
              </div>
            </label>
            <label><span>Background color</span>
              <div class="color-input-wrap">
                <input type="color" id="r-bcol-pick" value="${esc(r?.background_color || defaults.backgroundColor)}" />
                <input type="text" id="r-bcol" value="${esc(r?.background_color || '')}" placeholder="${esc(defaults.backgroundColor)}" />
              </div>
            </label>
          </div>
          <div class="form-row">
            <label class="checkbox-row"><input type="checkbox" id="r-start" ${r?.is_start_room ? 'checked' : ''} /><span>Set as Start Room</span></label>
            <label class="checkbox-row"><input type="checkbox" id="r-chat" ${(!r || r.enable_chat) ? 'checked' : ''} /><span>Enable Chat</span></label>
            <label class="checkbox-row"><input type="checkbox" id="r-upload" ${r?.enable_chat_upload ? 'checked' : ''} /><span>Chat File Upload</span></label>
            <label class="checkbox-row"><input type="checkbox" id="r-edit" ${(!r || r.editable) ? 'checked' : ''} /><span>Allow Map Editing</span></label>
            <label class="checkbox-row"><input type="checkbox" id="r-rep" ${(!r || r.can_report) ? 'checked' : ''} /><span>Allow Reports</span></label>
          </div>
          <button class="btn btn-primary" type="submit">${r ? 'Save room' : 'Create room'}</button>
        </div>

        <div class="form-stack">
          <div class="small secondary" style="font-weight:600">Live loading screen preview</div>
          <div id="room-live-preview" style="border:1px solid var(--border);border-radius:var(--radius);overflow:hidden"></div>
          <p class="small muted" style="margin:0">Colors, logo, and preview image update immediately as you edit. Leave color fields blank to inherit workspace defaults.</p>
        </div>
      </form>
    `, (body) => {
      const getSelectedTags = mountTagPicker(body, 'r-tags-extra');
      const pPick = body.querySelector('#r-pcol-pick');
      const pTxt = body.querySelector('#r-pcol');
      const bPick = body.querySelector('#r-bcol-pick');
      const bTxt = body.querySelector('#r-bcol');

      pPick.addEventListener('input', () => { pTxt.value = pPick.value; updatePreview(); });
      bPick.addEventListener('input', () => { bTxt.value = bPick.value; updatePreview(); });

      function updatePreview() {
        body.querySelector('#room-live-preview').innerHTML = renderRoomPreviewStage({
          name: body.querySelector('#r-name').value || 'Untitled Room',
          world: body.querySelector('#r-world').value || 'default',
          policy_type: Number(body.querySelector('#r-policy').value),
          is_start_room: body.querySelector('#r-start').checked,
          primary_color: pTxt.value,
          background_color: bTxt.value,
          loading_logo: body.querySelector('#r-logo').value,
          preview_image: body.querySelector('#r-thumb').value
        }, defaults);
      }
      body.querySelector('#room-form').addEventListener('input', updatePreview);
      body.querySelector('#room-form').addEventListener('change', updatePreview);
      updatePreview();

      body.querySelector('#room-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const payload = {
          name: body.querySelector('#r-name').value,
          world: body.querySelector('#r-world').value,
          slug: body.querySelector('#r-slug').value,
          map_url: body.querySelector('#r-map').value,
          wam_url: body.querySelector('#r-wam').value,
          description: body.querySelector('#r-desc').value,
          preview_image: body.querySelector('#r-thumb').value,
          loading_logo: body.querySelector('#r-logo').value,
          policy_type: Number(body.querySelector('#r-policy').value),
          required_tags: getSelectedTags(),
          primary_color: pTxt.value,
          background_color: bTxt.value,
          is_start_room: body.querySelector('#r-start').checked,
          enable_chat: body.querySelector('#r-chat').checked,
          enable_chat_upload: body.querySelector('#r-upload').checked,
          editable: body.querySelector('#r-edit').checked,
          can_report: body.querySelector('#r-rep').checked,
          enabled: true
        };
        try {
          if (r) await api(`/admin-api/rooms/${r.id}`, { method: 'PUT', body: payload });
          else await api('/admin-api/rooms', { method: 'POST', body: payload });
          toast(r ? 'Room updated' : 'Room created');
          closeModal();
          reload('rooms');
        } catch (err) { toast(err.message, 'error'); }
      });
    }, { wide: true });
  }

  document.getElementById('btn-add-room').addEventListener('click', () => openRoomModal());
  document.getElementById('rooms-grid').addEventListener('click', async (e) => {
    const editId = e.target.dataset.editRoom;
    const delId = e.target.dataset.delRoom;
    if (editId) {
      const r = rooms.find((x) => String(x.id) === editId);
      if (r) openRoomModal(r);
    } else if (delId && confirm('Delete this room?')) {
      await api(`/admin-api/rooms/${delId}`, { method: 'DELETE' });
      toast('Room deleted');
      reload('rooms');
    }
  });
}

export async function renderTextures(el, reload) {
  await loadGroupsCache();
  const [textures, builtin] = await Promise.all([
    api('/admin-api/textures'),
    api('/admin-api/textures/builtin')
  ]);
  let viewMode = 'custom';
  let spriteMode = 'crop';

  el.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Woka &amp; Companion Textures</h2>
        <p class="page-subtitle">Preview pixel-art character sprites, gate custom avatars by group, or browse built-in characters.</p>
      </div>
      <div class="header-actions">
        <button class="btn btn-ghost btn-sm" id="btn-toggle-sprite-mode" type="button">Show full sheets</button>
        <button class="btn btn-primary btn-sm" id="btn-add-tex" type="button">Add texture</button>
      </div>
    </div>

    <div class="subtab-bar">
      <button class="subtab-btn active" data-tex-tab="custom" type="button">Custom Textures (${textures.length})</button>
      <button class="subtab-btn" data-tex-tab="builtin" type="button">Built-in Woka &amp; Companions (${builtin.woka.length + builtin.companions.length})</button>
    </div>

    <div id="tex-stage"></div>
  `;

  function spriteVisual(url) {
    if (spriteMode === 'full') {
      return `<img class="sprite-full" src="${esc(url)}" alt="Sprite sheet" loading="lazy" />`;
    }
    return `<div class="sprite-crop" style="background-image:url('${esc(url)}')"></div>`;
  }

  function draw() {
    const stage = document.getElementById('tex-stage');
    if (viewMode === 'custom') {
      stage.innerHTML = textures.length === 0
        ? '<div class="card muted">No custom textures added yet. Add a PNG spritesheet URL to offer custom or VIP avatars in WorkAdventure.</div>'
        : `<div class="sprite-grid">${textures.map((t) => `
            <article class="sprite-card">
              <div class="sprite-stage">${spriteVisual(t.preview_url || t.url)}</div>
              <div class="sprite-card-body">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
                  <strong class="truncate">${esc(t.name)}</strong>
                  <span class="pill pill-subtle">${esc(t.kind === 'companion' ? 'Companion' : t.layer)}</span>
                </div>
                <div class="small muted mono truncate" style="background:none;padding:0">${esc(t.texture_id)}</div>
                <div class="chip-bar">
                  ${(t.required_tags || []).length ? t.required_tags.map((x) => renderTagPill(x)).join('') : '<span class="pill pill-accent">Everyone</span>'}
                </div>
              </div>
              <div class="sprite-card-footer">
                <button class="btn btn-ghost btn-sm" data-edit-tex="${t.id}" type="button">Edit</button>
                <button class="btn btn-danger btn-sm" data-del-tex="${t.id}" type="button">Delete</button>
              </div>
            </article>
          `).join('')}</div>`;
    } else {
      const items = [...builtin.woka, ...builtin.companions];
      stage.innerHTML = `
        <p class="small muted" style="margin:0 0 14px">Built-in WorkAdventure sprites resolved from <code>https://${esc(state.domain)}/resources/...</code> (plus ${builtin.totalWoka} modular customization layers).</p>
        <div class="sprite-grid">
          ${items.map((item) => `
            <article class="sprite-card">
              <div class="sprite-stage">${spriteVisual(item.url)}</div>
              <div class="sprite-card-body">
                <div style="display:flex;justify-content:space-between;align-items:center">
                  <strong>${esc(item.id)}</strong>
                  <span class="pill ${item.kind === 'companion' ? 'pill-warn' : 'pill-info'}">${esc(item.kind)}</span>
                </div>
                <div class="small muted truncate">${esc(item.url.split('/').pop())}</div>
              </div>
            </article>
          `).join('')}
        </div>
      `;
    }
  }
  draw();

  function openTexModal(t = null) {
    openModal(t ? `Edit ${t.name}` : 'Add custom texture', `
      <form id="tex-form" class="modal-split">
        <div class="form-stack">
          <div class="form-row">
            <label><span>Name</span><input id="t-name" value="${esc(t?.name || '')}" placeholder="VIP Cyber Avatar" required /></label>
            <label><span>Type</span>
              <select id="t-kind">
                <option value="woka" ${(!t || t.kind === 'woka') ? 'selected' : ''}>Woka (Character)</option>
                <option value="companion" ${t?.kind === 'companion' ? 'selected' : ''}>Companion (Pet)</option>
              </select>
            </label>
          </div>
          <label><span>Layer</span>
            <select id="t-layer">
              ${['woka', 'body', 'eyes', 'hair', 'clothes', 'hat', 'accessory'].map((l) => `<option value="${l}" ${(t?.layer || 'woka') === l ? 'selected' : ''}>${l}</option>`).join('')}
            </select>
          </label>
          <label><span>Spritesheet PNG URL</span><input id="t-url" type="url" value="${esc(t?.url || '')}" required placeholder="https://..." /></label>
          <label><span>Custom preview image URL (optional)</span><input id="t-prev" type="url" value="${esc(t?.preview_url || '')}" placeholder="Defaults to spritesheet URL" /></label>
          <label>
            <span>Restrict to Groups / Tags (leave empty for everyone)</span>
            ${renderTagPickerHtml(t?.required_tags || [], 't-tags-extra')}
          </label>
          <button class="btn btn-primary" type="submit">${t ? 'Save texture' : 'Add texture'}</button>
        </div>

        <div class="form-stack">
          <div class="small secondary" style="font-weight:600">Live sprite preview</div>
          <div class="sprite-stage" id="tex-live-crop" style="height:150px;border:1px solid var(--border);border-radius:var(--radius)"></div>
          <div class="sprite-stage" id="tex-live-full" style="height:130px;border:1px solid var(--border);border-radius:var(--radius)"></div>
          <p class="small muted" style="margin:0">Top: front-facing 32×32 character crop. Bottom: full spritesheet.</p>
        </div>
      </form>
    `, (body) => {
      const getSelectedTags = mountTagPicker(body, 't-tags-extra');
      function updatePreview() {
        const u = body.querySelector('#t-prev').value.trim() || body.querySelector('#t-url').value.trim();
        body.querySelector('#tex-live-crop').innerHTML = u
          ? `<div class="sprite-crop" style="background-image:url('${esc(u)}')"></div>`
          : '<span class="muted small">Enter PNG URL to preview</span>';
        body.querySelector('#tex-live-full').innerHTML = u
          ? `<img class="sprite-full" src="${esc(u)}" alt="Spritesheet preview" />`
          : '<span class="muted small">Full sheet preview</span>';
      }
      body.querySelector('#t-url').addEventListener('input', updatePreview);
      body.querySelector('#t-prev').addEventListener('input', updatePreview);
      updatePreview();

      body.querySelector('#tex-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const payload = {
          name: body.querySelector('#t-name').value,
          kind: body.querySelector('#t-kind').value,
          layer: body.querySelector('#t-layer').value,
          url: body.querySelector('#t-url').value,
          preview_url: body.querySelector('#t-prev').value,
          required_tags: getSelectedTags(),
          enabled: true
        };
        try {
          if (t) await api(`/admin-api/textures/${t.id}`, { method: 'PUT', body: payload });
          else await api('/admin-api/textures', { method: 'POST', body: payload });
          toast(t ? 'Texture updated' : 'Texture added');
          closeModal();
          reload('textures');
        } catch (err) { toast(err.message, 'error'); }
      });
    }, { wide: true });
  }

  document.getElementById('btn-add-tex').addEventListener('click', () => openTexModal());
  document.getElementById('btn-toggle-sprite-mode').addEventListener('click', (e) => {
    spriteMode = spriteMode === 'crop' ? 'full' : 'crop';
    e.target.textContent = spriteMode === 'crop' ? 'Show full sheets' : 'Show character crop';
    draw();
  });
  el.querySelectorAll('[data-tex-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewMode = btn.dataset.texTab;
      el.querySelectorAll('[data-tex-tab]').forEach((b) => b.classList.toggle('active', b === btn));
      draw();
    });
  });
  document.getElementById('tex-stage').addEventListener('click', async (e) => {
    const editId = e.target.dataset.editTex;
    const delId = e.target.dataset.delTex;
    if (editId) {
      const t = textures.find((x) => String(x.id) === editId);
      if (t) openTexModal(t);
    } else if (delId && confirm('Delete this texture?')) {
      await api(`/admin-api/textures/${delId}`, { method: 'DELETE' });
      toast('Texture deleted');
      reload('textures');
    }
  });
}
