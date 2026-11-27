import { state, esc, API_BASE, toast, api, openModal, closeModal } from './api.js';

export async function renderAnnouncements(el, reload) {
  const list = await api('/admin-api/announcements');
  el.innerHTML = `
    <div class="page-header">
      <h2>Global Announcements</h2>
      <button class="btn btn-primary btn-sm" id="btn-add-ann" type="button">+ New Announcement</button>
    </div>
    <div class="card table-wrap">
      <table>
        <thead><tr><th>Title &amp; Message</th><th>World</th><th>Status</th><th>Expires</th><th>Actions</th></tr></thead>
        <tbody id="ann-tbody">
          ${list.length === 0 ? '<tr><td colspan="5" class="muted">No announcements yet.</td></tr>' : list.map((a) => `
            <tr>
              <td><strong>${esc(a.title || '(No title)')}</strong><div>${esc(a.message)}</div></td>
              <td><code>${esc(a.target_world)}</code></td>
              <td><span class="badge ${a.active ? 'badge-success' : 'badge-warn'}">${a.active ? 'Active' : 'Paused'}</span></td>
              <td class="small muted">${esc(a.expires_at || 'Never')}</td>
              <td>
                <button class="btn btn-ghost btn-sm" data-toggle-ann="${a.id}" data-active="${a.active ? '0' : '1'}" type="button">${a.active ? 'Pause' : 'Activate'}</button>
                <button class="btn btn-danger btn-sm" data-del-ann="${a.id}" type="button">Delete</button>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>
  `;
  document.getElementById('btn-add-ann').addEventListener('click', () => {
    openModal('New Announcement', `
      <form id="ann-form" class="form-stack">
        <label><span>Title</span><input id="a-title" placeholder="Town Hall at 3 PM" /></label>
        <label><span>Message</span><textarea id="a-msg" required></textarea></label>
        <div class="form-row">
          <label><span>Target World (* = All)</span><input id="a-world" value="*" /></label>
          <label><span>Expires At (optional)</span><input id="a-exp" type="datetime-local" /></label>
        </div>
        <button class="btn btn-primary" type="submit">Publish Announcement</button>
      </form>
    `, (body) => {
      body.querySelector('#ann-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const expVal = body.querySelector('#a-exp').value;
        try {
          await api('/admin-api/announcements', {
            method: 'POST',
            body: {
              title: body.querySelector('#a-title').value,
              message: body.querySelector('#a-msg').value,
              target_world: body.querySelector('#a-world').value || '*',
              expires_at: expVal ? new Date(expVal).toISOString() : null
            }
          });
          toast('Announcement published');
          closeModal();
          reload('announcements');
        } catch (err) { toast(err.message, 'error'); }
      });
    });
  });
  document.getElementById('ann-tbody').addEventListener('click', async (e) => {
    const toggleId = e.target.dataset.toggleAnn;
    const delId = e.target.dataset.delAnn;
    if (toggleId) {
      await api(`/admin-api/announcements/${toggleId}`, {
        method: 'PATCH',
        body: { active: e.target.dataset.active === '1' }
      });
      reload('announcements');
    } else if (delId && confirm('Delete announcement?')) {
      await api(`/admin-api/announcements/${delId}`, { method: 'DELETE' });
      toast('Deleted');
      reload('announcements');
    }
  });
}

export async function renderModeration(el, reload) {
  const { reports, bans } = await api('/admin-api/moderation');
  el.innerHTML = `
    <div class="page-header">
      <h2>Moderation</h2>
      <button class="btn btn-danger btn-sm" id="btn-add-ban" type="button">+ Add Restriction</button>
    </div>
    <div class="card">
      <h3>Incoming Reports</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>Reported User</th><th>Reporter</th><th>Comment</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody id="reports-tbody">
          ${reports.length === 0 ? '<tr><td colspan="5" class="muted">No reports.</td></tr>' : reports.map((r) => `
            <tr>
              <td><code>${esc(r.reported_user_uuid)}</code></td>
              <td class="small">${esc(r.reported_by_uuid)}</td>
              <td>${esc(r.comment)}</td>
              <td><span class="badge ${r.status === 'open' ? 'badge-warn' : 'badge-success'}">${esc(r.status)}</span></td>
              <td>
                ${r.status === 'open' ? `<button class="btn btn-ghost btn-sm" data-resolve-rep="${r.id}" type="button">Resolve</button>
                <button class="btn btn-danger btn-sm" data-ban-uuid="${esc(r.reported_user_uuid)}" type="button">Ban</button>` : '<span class="muted small">Done</span>'}
              </td>
            </tr>`).join('')}
        </tbody>
      </table></div>
    </div>
    <div class="card">
      <h3>Access Restrictions (Bans)</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>Target</th><th>Reason</th><th>Expires</th><th>Status</th><th>Action</th></tr></thead>
        <tbody id="bans-tbody">
          ${bans.length === 0 ? '<tr><td colspan="5" class="muted">No active bans.</td></tr>' : bans.map((b) => `
            <tr>
              <td>${esc(b.target_email || b.target_uuid || b.target_ip)}</td>
              <td>${esc(b.reason)}</td>
              <td class="small muted">${esc(b.expires_at || 'Permanent')}</td>
              <td><span class="badge ${b.active ? 'badge-danger' : 'badge-info'}">${b.active ? 'Active' : 'Revoked'}</span></td>
              <td>${b.active ? `<button class="btn btn-ghost btn-sm" data-unban="${b.id}" type="button">Revoke</button>` : '-'}</td>
            </tr>`).join('')}
        </tbody>
      </table></div>
    </div>
  `;

  function openBanModal(prefillUuid = '') {
    openModal('Add Access Restriction', `
      <form id="ban-form" class="form-stack">
        <label><span>User UUID</span><input id="b-uuid" value="${esc(prefillUuid)}" /></label>
        <div class="form-row">
          <label><span>User Email</span><input id="b-email" type="email" /></label>
          <label><span>IP Address</span><input id="b-ip" /></label>
        </div>
        <label><span>Duration</span>
          <select id="b-dur">
            <option value="1">1 Hour</option>
            <option value="24" selected>24 Hours</option>
            <option value="168">7 Days</option>
            <option value="720">30 Days</option>
            <option value="0">Permanent</option>
          </select>
        </label>
        <label><span>Reason</span><input id="b-reason" value="Policy violation" required /></label>
        <button class="btn btn-danger" type="submit">Save Restriction</button>
      </form>
    `, (body) => {
      body.querySelector('#ban-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          await api('/admin-api/bans', {
            method: 'POST',
            body: {
              target_uuid: body.querySelector('#b-uuid').value,
              target_email: body.querySelector('#b-email').value,
              target_ip: body.querySelector('#b-ip').value,
              duration_hours: Number(body.querySelector('#b-dur').value),
              reason: body.querySelector('#b-reason').value
            }
          });
          toast('Restriction saved');
          closeModal();
          reload('moderation');
        } catch (err) { toast(err.message, 'error'); }
      });
    });
  }

  document.getElementById('btn-add-ban').addEventListener('click', () => openBanModal());
  document.getElementById('reports-tbody').addEventListener('click', async (e) => {
    if (e.target.dataset.resolveRep) {
      await api(`/admin-api/reports/${e.target.dataset.resolveRep}`, { method: 'PATCH', body: { status: 'resolved' } });
      toast('Report resolved');
      reload('moderation');
    } else if (e.target.dataset.banUuid) {
      openBanModal(e.target.dataset.banUuid);
    }
  });
  document.getElementById('bans-tbody').addEventListener('click', async (e) => {
    if (e.target.dataset.unban) {
      await api(`/admin-api/bans/${e.target.dataset.unban}`, { method: 'DELETE' });
      toast('Restriction revoked');
      reload('moderation');
    }
  });
}

export async function renderCalendar(el, reload) {
  const [meetings, settingsData] = await Promise.all([api('/admin-api/meetings'), api('/admin-api/settings')]);
  const s = settingsData.settings;
  el.innerHTML = `
    <div class="page-header">
      <h2>Calendar &amp; Integrations</h2>
      <div class="header-actions">
        ${s.calendar_embed_url && /^https:\/\//i.test(s.calendar_embed_url)
          ? `<a class="btn btn-ghost btn-sm" href="${esc(s.calendar_embed_url)}" target="_blank" rel="noopener">Open Shared Calendar</a>`
          : ''}
        <button class="btn btn-primary btn-sm" id="btn-add-meeting" type="button">+ Schedule Meeting</button>
      </div>
    </div>
    <div class="grid-2">
      <div class="card">
        <h3>Scheduled Meetings</h3>
        <div class="table-wrap"><table>
          <thead><tr><th>Title</th><th>Starts At</th><th>Source</th><th></th></tr></thead>
          <tbody id="meet-tbody">
            ${meetings.length === 0 ? '<tr><td colspan="4" class="muted">No meetings yet.</td></tr>' : meetings.map((m) => `
              <tr>
                <td><strong>${esc(m.title)}</strong><div class="small muted">${esc(m.room_slug || '')}</div></td>
                <td class="small">${esc(m.starts_at)}</td>
                <td><span class="badge badge-info">${esc(m.source)}</span></td>
                <td><button class="btn btn-danger btn-sm" data-del-meet="${m.id}" type="button">Delete</button></td>
              </tr>`).join('')}
          </tbody>
        </table></div>
      </div>
      <div class="card">
        <h3>Webhook &amp; Calendar Settings</h3>
        <form id="int-form" class="form-stack">
          <label><span>Shared Calendar URL</span><input id="s-cal" value="${esc(s.calendar_embed_url || '')}" placeholder="https://calendar.google.com/..." /></label>
          <label><span>Outbound Webhook URL</span><input id="s-n8n" value="${esc(s.n8n_webhook_url || '')}" placeholder="https://..." /></label>
          <label class="checkbox-row"><input type="checkbox" id="s-n-rep" ${s.n8n_notify_reports === 'true' ? 'checked' : ''} /><span>Notify on Reports</span></label>
          <label class="checkbox-row"><input type="checkbox" id="s-n-ban" ${s.n8n_notify_bans === 'true' ? 'checked' : ''} /><span>Notify on Bans</span></label>
          <label class="checkbox-row"><input type="checkbox" id="s-n-ann" ${s.n8n_notify_announcements === 'true' ? 'checked' : ''} /><span>Notify on Announcements</span></label>
          <button class="btn btn-primary" type="submit">Save Integrations</button>
        </form>
      </div>
    </div>
  `;

  document.getElementById('int-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    await api('/admin-api/settings', {
      method: 'PUT',
      body: {
        calendar_embed_url: document.getElementById('s-cal').value,
        n8n_webhook_url: document.getElementById('s-n8n').value,
        n8n_notify_reports: String(document.getElementById('s-n-rep').checked),
        n8n_notify_bans: String(document.getElementById('s-n-ban').checked),
        n8n_notify_announcements: String(document.getElementById('s-n-ann').checked)
      }
    });
    toast('Integrations saved');
    reload('calendar');
  });

  document.getElementById('btn-add-meeting').addEventListener('click', () => {
    openModal('Schedule Meeting', `
      <form id="meet-form" class="form-stack">
        <label><span>Meeting Title</span><input id="m-title" required /></label>
        <label><span>Starts At</span><input id="m-start" type="datetime-local" required /></label>
        <label><span>Room Slug</span><input id="m-room" placeholder="/~/meeting-room.wam" /></label>
        <button class="btn btn-primary" type="submit">Save Meeting</button>
      </form>
    `, (body) => {
      body.querySelector('#meet-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        await api('/admin-api/meetings', {
          method: 'POST',
          body: {
            title: body.querySelector('#m-title').value,
            starts_at: new Date(body.querySelector('#m-start').value).toISOString(),
            room_slug: body.querySelector('#m-room').value
          }
        });
        toast('Meeting scheduled');
        closeModal();
        reload('calendar');
      });
    });
  });

  document.getElementById('meet-tbody').addEventListener('click', async (e) => {
    if (e.target.dataset.delMeet) {
      await api(`/admin-api/meetings/${e.target.dataset.delMeet}`, { method: 'DELETE' });
      reload('calendar');
    }
  });
}

export async function renderSettings(el, reload) {
  const { settings: s, admins, auditLogs } = await api('/admin-api/settings');
  el.innerHTML = `
    <div class="page-header">
      <h2>Settings &amp; Security</h2>
      <a class="btn btn-ghost btn-sm" href="${API_BASE}/admin-api/backup">Export JSON Backup</a>
    </div>
    <div class="grid-2">
      <div class="card">
        <h3>Workspace Defaults</h3>
        <form id="ws-form" class="form-stack">
          <label><span>Workspace Name</span><input id="set-ws" value="${esc(s.workspace_name || '')}" /></label>
          <div class="form-row">
            <label><span>Primary Color</span><input id="set-pcol" value="${esc(s.default_primary_color || '#6366f1')}" /></label>
            <label><span>Background Color</span><input id="set-bcol" value="${esc(s.default_background_color || '#0f172a')}" /></label>
          </div>
          <label><span>Loading Logo URL</span><input id="set-logo" value="${esc(s.default_loading_logo || '')}" /></label>
          <label class="checkbox-row"><input type="checkbox" id="set-guest" ${s.allow_guest_access === 'true' ? 'checked' : ''} /><span>Allow Guest Access by Default</span></label>
          <button class="btn btn-primary" type="submit">Save Defaults</button>
        </form>
      </div>
      <div class="card">
        <h3>Change Password</h3>
        <form id="pw-form" class="form-stack">
          <label><span>Current Password</span><input id="pw-cur" type="password" required /></label>
          <label><span>New Password (min 10 chars)</span><input id="pw-new" type="password" minlength="10" required /></label>
          <button class="btn btn-primary" type="submit">Update Password</button>
        </form>
      </div>
    </div>
    <div class="card">
      <div class="page-header">
        <h3>Admin Portal Accounts</h3>
        <button class="btn btn-primary btn-sm" id="btn-add-admin" type="button">+ Add Admin</button>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>Username</th><th>Role</th><th>Last Login</th><th>Action</th></tr></thead>
        <tbody id="admins-tbody">
          ${admins.map((a) => `
            <tr>
              <td><strong>${esc(a.username)}</strong></td>
              <td><span class="badge badge-info">${esc(a.role)}</span></td>
              <td class="small muted">${esc(a.last_login_at || 'Never')}</td>
              <td>${a.id !== state.user.id ? `<button class="btn btn-danger btn-sm" data-del-admin="${a.id}" type="button">Delete</button>` : '<span class="muted small">Current</span>'}</td>
            </tr>`).join('')}
        </tbody>
      </table></div>
    </div>
    <div class="card">
      <h3>Audit Log (Latest 100)</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>IP</th></tr></thead>
        <tbody>
          ${auditLogs.map((l) => `<tr><td class="small muted">${esc(l.created_at)}</td><td>${esc(l.actor)}</td><td><span class="badge badge-info">${esc(l.action)}</span></td><td>${esc(l.target)}</td><td class="small muted">${esc(l.ip_address)}</td></tr>`).join('')}
        </tbody>
      </table></div>
    </div>
  `;

  document.getElementById('ws-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    await api('/admin-api/settings', {
      method: 'PUT',
      body: {
        workspace_name: document.getElementById('set-ws').value,
        default_primary_color: document.getElementById('set-pcol').value,
        default_background_color: document.getElementById('set-bcol').value,
        default_loading_logo: document.getElementById('set-logo').value,
        allow_guest_access: String(document.getElementById('set-guest').checked)
      }
    });
    toast('Settings saved');
  });

  document.getElementById('pw-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      await api('/admin-api/change-password', {
        method: 'POST',
        body: {
          currentPassword: document.getElementById('pw-cur').value,
          newPassword: document.getElementById('pw-new').value
        }
      });
      state.user.mustChangePassword = false;
      document.getElementById('password-warning').classList.add('hidden');
      ev.target.reset();
      toast('Password updated');
    } catch (err) { toast(err.message, 'error'); }
  });

  document.getElementById('btn-add-admin').addEventListener('click', () => {
    openModal('Add Admin Account', `
      <form id="add-admin-form" class="form-stack">
        <label><span>Username</span><input id="na-user" required /></label>
        <label><span>Password (min 10 chars)</span><input id="na-pass" type="password" minlength="10" required /></label>
        <label><span>Role</span>
          <select id="na-role">
            <option value="superadmin">Superadmin</option>
            <option value="moderator">Moderator</option>
          </select>
        </label>
        <button class="btn btn-primary" type="submit">Create Account</button>
      </form>
    `, (body) => {
      body.querySelector('#add-admin-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          await api('/admin-api/admins', {
            method: 'POST',
            body: {
              username: body.querySelector('#na-user').value,
              password: body.querySelector('#na-pass').value,
              role: body.querySelector('#na-role').value
            }
          });
          toast('Admin account created');
          closeModal();
          reload('settings');
        } catch (err) { toast(err.message, 'error'); }
      });
    });
  });

  document.getElementById('admins-tbody').addEventListener('click', async (e) => {
    if (e.target.dataset.delAdmin && confirm('Delete admin account?')) {
      await api(`/admin-api/admins/${e.target.dataset.delAdmin}`, { method: 'DELETE' });
      toast('Admin deleted');
      reload('settings');
    }
  });
}
