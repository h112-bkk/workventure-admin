import { state, POLICY_LABELS, esc, API_BASE, toast, api, openModal, closeModal } from './api.js';

export async function renderOverview(el) {
  const data = await api('/admin-api/overview');
  document.getElementById('sidebar-workspace').textContent = data.workspaceName;
  el.innerHTML = `
    <div class="page-header">
      <h2>Overview</h2>
      <div class="header-actions">
        <span class="badge ${data.apiTokenConfigured ? 'badge-success' : 'badge-warn'}">
          ${data.apiTokenConfigured ? 'API Token Protected' : 'API Token Unset'}
        </span>
        <a class="btn btn-ghost btn-sm" href="https://${esc(data.domain)}" target="_blank" rel="noopener">Open Office</a>
      </div>
    </div>
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">Users</div><div class="kpi-value">${data.stats.users}</div></div>
      <div class="kpi-card"><div class="kpi-label">Active Rooms</div><div class="kpi-value">${data.stats.rooms}</div></div>
      <div class="kpi-card"><div class="kpi-label">Active Bans</div><div class="kpi-value">${data.stats.activeBans}</div></div>
      <div class="kpi-card"><div class="kpi-label">Open Reports</div><div class="kpi-value">${data.stats.openReports}</div></div>
      <div class="kpi-card"><div class="kpi-label">Announcements</div><div class="kpi-value">${data.stats.activeAnnouncements}</div></div>
      <div class="kpi-card"><div class="kpi-label">Custom Textures</div><div class="kpi-value">${data.stats.textures}</div></div>
    </div>
    <div class="grid-2">
      <div class="card">
        <h3>Upcoming Meetings</h3>
        ${data.upcomingMeetings.length === 0 ? '<p class="muted">No upcoming meetings scheduled.</p>' : `
          <div class="table-wrap"><table>
            <thead><tr><th>Title</th><th>Starts At</th><th>Room</th></tr></thead>
            <tbody>
              ${data.upcomingMeetings.map((m) => `<tr><td>${esc(m.title)}</td><td>${esc(m.starts_at)}</td><td>${esc(m.room_slug || '-')}</td></tr>`).join('')}
            </tbody>
          </table></div>`}
      </div>
      <div class="card">
        <h3>Recent Audit Activity</h3>
        <div class="table-wrap"><table>
          <thead><tr><th>Actor</th><th>Action</th><th>Target</th><th>Time</th></tr></thead>
          <tbody>
            ${data.recentAudit.map((a) => `<tr><td>${esc(a.actor)}</td><td><span class="badge badge-info">${esc(a.action)}</span></td><td>${esc(a.target)}</td><td class="small muted">${esc(a.created_at)}</td></tr>`).join('')}
          </tbody>
        </table></div>
      </div>
    </div>
  `;
}

export async function renderUsers(el, reload) {
  const users = await api('/admin-api/users');
  state.cache.users = users;
  el.innerHTML = `
    <div class="page-header">
      <h2>Users &amp; Roles</h2>
      <div class="header-actions">
        <input type="search" id="user-search" placeholder="Search name, email, tag..." />
        <button class="btn btn-ghost btn-sm" id="btn-import-csv" type="button">Import CSV</button>
        <a class="btn btn-ghost btn-sm" href="${API_BASE}/admin-api/users/export.csv">Export CSV</a>
        <button class="btn btn-primary btn-sm" id="btn-add-user" type="button">+ Add User</button>
      </div>
    </div>
    <div class="card table-wrap">
      <table>
        <thead><tr><th>User</th><th>Email</th><th>Roles / Tags</th><th>Map Editor</th><th>Last Seen</th><th>Actions</th></tr></thead>
        <tbody id="users-tbody"></tbody>
      </table>
    </div>
  `;

  function drawRows(filter = '') {
    const q = filter.trim().toLowerCase();
    const list = q
      ? users.filter((u) => `${u.username} ${u.email || ''} ${(u.tags || []).join(' ')}`.toLowerCase().includes(q))
      : users;
    document.getElementById('users-tbody').innerHTML = list.length === 0
      ? '<tr><td colspan="6" class="muted">No users found.</td></tr>'
      : list.map((u) => `
          <tr>
            <td><strong>${esc(u.username)}</strong><div class="small muted">${esc(u.uuid.slice(0, 14))}...</div></td>
            <td>${esc(u.email || '-')}</td>
            <td>${(u.tags || []).map((t) => `<span class="badge badge-info">${esc(t)}</span>`).join('')}</td>
            <td><span class="badge ${u.can_edit ? 'badge-success' : 'badge-warn'}">${u.can_edit ? 'Allowed' : 'No'}</span></td>
            <td class="small muted">${esc(u.last_seen_at || 'Never')}</td>
            <td>
              <button class="btn btn-ghost btn-sm" data-edit-user="${u.id}" type="button">Edit</button>
              <button class="btn btn-danger btn-sm" data-del-user="${u.id}" type="button">Delete</button>
            </td>
          </tr>`).join('');
  }
  drawRows();

  function openUserModal(u = null) {
    openModal(u ? 'Edit User' : 'Add User', `
      <form id="user-form" class="form-stack">
        <div class="form-row">
          <label><span>Display Name</span><input id="u-name" value="${esc(u?.username || '')}" required /></label>
          <label><span>Email (OIDC)</span><input id="u-email" type="email" value="${esc(u?.email || '')}" /></label>
        </div>
        <label><span>Roles / Tags (comma-separated)</span><input id="u-tags" value="${esc((u?.tags || ['member']).join(', '))}" placeholder="admin, editor, member" /></label>
        <label><span>Visit Card URL (optional)</span><input id="u-card" value="${esc(u?.visit_card_url || '')}" /></label>
        <label class="checkbox-row"><input type="checkbox" id="u-edit" ${u?.can_edit ? 'checked' : ''} /><span>Allow Map Editor</span></label>
        <button class="btn btn-primary" type="submit">Save User</button>
      </form>
    `, (body) => {
      body.querySelector('#user-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const payload = {
          username: body.querySelector('#u-name').value,
          email: body.querySelector('#u-email').value,
          tags: body.querySelector('#u-tags').value,
          visit_card_url: body.querySelector('#u-card').value,
          can_edit: body.querySelector('#u-edit').checked
        };
        try {
          if (u) await api(`/admin-api/users/${u.id}`, { method: 'PUT', body: payload });
          else await api('/admin-api/users', { method: 'POST', body: payload });
          toast('User saved');
          closeModal();
          reload('users');
        } catch (err) { toast(err.message, 'error'); }
      });
    });
  }

  document.getElementById('user-search').addEventListener('input', (e) => drawRows(e.target.value));
  document.getElementById('btn-add-user').addEventListener('click', () => openUserModal());
  document.getElementById('btn-import-csv').addEventListener('click', () => {
    openModal('Import Users (CSV)', `
      <form id="csv-form" class="form-stack">
        <p class="small muted">Format: <code>username,email,tags,can_edit</code> (tags separated by <code>;</code>)</p>
        <textarea id="csv-text" placeholder="alice,alice@company.com,admin;editor,true" required></textarea>
        <button class="btn btn-primary" type="submit">Import</button>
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
  const rooms = await api('/admin-api/rooms');
  el.innerHTML = `
    <div class="page-header">
      <h2>Rooms &amp; Maps</h2>
      <button class="btn btn-primary btn-sm" id="btn-add-room" type="button">+ Add Room</button>
    </div>
    <div class="card table-wrap">
      <table>
        <thead><tr><th>Room</th><th>Slug / Path</th><th>Policy</th><th>Features</th><th>Actions</th></tr></thead>
        <tbody id="rooms-tbody">
          ${rooms.map((r) => `
            <tr>
              <td><strong>${esc(r.name)}</strong> ${r.is_start_room ? '<span class="badge badge-success">Start Room</span>' : ''}<div class="small muted">World: ${esc(r.world)}</div></td>
              <td><code>${esc(r.slug)}</code></td>
              <td><span class="badge badge-info">${esc(POLICY_LABELS[r.policy_type] || 'Public')}</span>${(r.required_tags || []).map((t) => `<span class="badge badge-warn">${esc(t)}</span>`).join('')}</td>
              <td class="small">${r.enable_chat ? 'Chat ' : ''}${r.editable ? 'Editor ' : ''}${r.can_report ? 'Report' : ''}</td>
              <td>
                <button class="btn btn-ghost btn-sm" data-edit-room="${r.id}" type="button">Edit</button>
                <button class="btn btn-danger btn-sm" data-del-room="${r.id}" type="button">Delete</button>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>
  `;

  function openRoomModal(r = null) {
    openModal(r ? 'Edit Room' : 'Add Room', `
      <form id="room-form" class="form-stack">
        <div class="form-row">
          <label><span>Room Name</span><input id="r-name" value="${esc(r?.name || '')}" required /></label>
          <label><span>World Group</span><input id="r-world" value="${esc(r?.world || 'default')}" /></label>
        </div>
        <label><span>Room Slug / Path</span><input id="r-slug" value="${esc(r?.slug || '/~/office.wam')}" required /></label>
        <label><span>Map URL (.tmj / .json)</span><input id="r-map" value="${esc(r?.map_url || '')}" required /></label>
        <label><span>WAM URL (optional)</span><input id="r-wam" value="${esc(r?.wam_url || '')}" /></label>
        <div class="form-row">
          <label><span>Access Policy</span>
            <select id="r-policy">
              <option value="1" ${(!r || r.policy_type === 1) ? 'selected' : ''}>1 - Public</option>
              <option value="2" ${r?.policy_type === 2 ? 'selected' : ''}>2 - Members Only</option>
              <option value="3" ${r?.policy_type === 3 ? 'selected' : ''}>3 - Tag-Restricted</option>
            </select>
          </label>
          <label><span>Required Tags</span><input id="r-tags" value="${esc((r?.required_tags || []).join(', '))}" placeholder="team, vip" /></label>
        </div>
        <div class="form-row">
          <label><span>Primary Color</span><input id="r-pcol" value="${esc(r?.primary_color || '')}" placeholder="#6366f1" /></label>
          <label><span>Background Color</span><input id="r-bcol" value="${esc(r?.background_color || '')}" placeholder="#0f172a" /></label>
        </div>
        <label class="checkbox-row"><input type="checkbox" id="r-start" ${r?.is_start_room ? 'checked' : ''} /><span>Set as Start Room</span></label>
        <label class="checkbox-row"><input type="checkbox" id="r-chat" ${(!r || r.enable_chat) ? 'checked' : ''} /><span>Enable Chat</span></label>
        <label class="checkbox-row"><input type="checkbox" id="r-edit" ${(!r || r.editable) ? 'checked' : ''} /><span>Allow Map Editing</span></label>
        <label class="checkbox-row"><input type="checkbox" id="r-rep" ${(!r || r.can_report) ? 'checked' : ''} /><span>Allow Reports</span></label>
        <button class="btn btn-primary" type="submit">Save Room</button>
      </form>
    `, (body) => {
      body.querySelector('#room-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const payload = {
          name: body.querySelector('#r-name').value,
          world: body.querySelector('#r-world').value,
          slug: body.querySelector('#r-slug').value,
          map_url: body.querySelector('#r-map').value,
          wam_url: body.querySelector('#r-wam').value,
          policy_type: Number(body.querySelector('#r-policy').value),
          required_tags: body.querySelector('#r-tags').value,
          primary_color: body.querySelector('#r-pcol').value,
          background_color: body.querySelector('#r-bcol').value,
          is_start_room: body.querySelector('#r-start').checked,
          enable_chat: body.querySelector('#r-chat').checked,
          editable: body.querySelector('#r-edit').checked,
          can_report: body.querySelector('#r-rep').checked,
          enabled: true
        };
        try {
          if (r) await api(`/admin-api/rooms/${r.id}`, { method: 'PUT', body: payload });
          else await api('/admin-api/rooms', { method: 'POST', body: payload });
          toast('Room saved');
          closeModal();
          reload('rooms');
        } catch (err) { toast(err.message, 'error'); }
      });
    });
  }

  document.getElementById('btn-add-room').addEventListener('click', () => openRoomModal());
  document.getElementById('rooms-tbody').addEventListener('click', async (e) => {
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
  const textures = await api('/admin-api/textures');
  el.innerHTML = `
    <div class="page-header">
      <h2>Woka &amp; Companion Textures</h2>
      <button class="btn btn-primary btn-sm" id="btn-add-tex" type="button">+ Add Texture</button>
    </div>
    <div class="card table-wrap">
      <table>
        <thead><tr><th>Name</th><th>ID</th><th>Layer</th><th>URL</th><th>Required Tags</th><th>Actions</th></tr></thead>
        <tbody id="tex-tbody">
          ${textures.length === 0 ? '<tr><td colspan="6" class="muted">No custom textures configured yet.</td></tr>' : textures.map((t) => `
            <tr>
              <td><strong>${esc(t.name)}</strong></td>
              <td><code>${esc(t.texture_id)}</code></td>
              <td><span class="badge badge-info">${esc(t.layer)}</span></td>
              <td class="small">${esc(t.url)}</td>
              <td>${(t.required_tags || []).length ? t.required_tags.map((x) => `<span class="badge badge-warn">${esc(x)}</span>`).join('') : '<span class="muted small">Everyone</span>'}</td>
              <td><button class="btn btn-danger btn-sm" data-del-tex="${t.id}" type="button">Delete</button></td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>
  `;
  document.getElementById('btn-add-tex').addEventListener('click', () => {
    openModal('Add Custom Texture', `
      <form id="tex-form" class="form-stack">
        <div class="form-row">
          <label><span>Name</span><input id="t-name" required /></label>
          <label><span>Layer</span>
            <select id="t-layer">
              <option value="woka">Full Woka</option>
              <option value="body">Body</option>
              <option value="hair">Hair</option>
              <option value="clothes">Clothes</option>
              <option value="hat">Hat</option>
              <option value="accessory">Accessory</option>
            </select>
          </label>
        </div>
        <label><span>Sprite Image URL (PNG)</span><input id="t-url" type="url" required placeholder="https://..." /></label>
        <label><span>Restrict to Tags (optional)</span><input id="t-tags" placeholder="admin, vip" /></label>
        <button class="btn btn-primary" type="submit">Add Texture</button>
      </form>
    `, (body) => {
      body.querySelector('#tex-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          await api('/admin-api/textures', {
            method: 'POST',
            body: {
              name: body.querySelector('#t-name').value,
              layer: body.querySelector('#t-layer').value,
              url: body.querySelector('#t-url').value,
              required_tags: body.querySelector('#t-tags').value
            }
          });
          toast('Texture added');
          closeModal();
          reload('textures');
        } catch (err) { toast(err.message, 'error'); }
      });
    });
  });
  document.getElementById('tex-tbody').addEventListener('click', async (e) => {
    const id = e.target.dataset.delTex;
    if (id && confirm('Delete this texture?')) {
      await api(`/admin-api/textures/${id}`, { method: 'DELETE' });
      toast('Texture deleted');
      reload('textures');
    }
  });
}
