import { esc, toast, api, openModal, closeModal, formatTime } from './api.js';

export async function renderAnnouncements(el, reload) {
  const list = await api('/admin-api/announcements');
  el.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Announcements</h2>
        <p class="page-subtitle">Broadcast banners to users entering your virtual office worlds.</p>
      </div>
      <button class="btn btn-primary btn-sm" id="btn-add-ann" type="button">New announcement</button>
    </div>
    <div class="card table-wrap" style="padding:0">
      <table>
        <thead><tr><th>Announcement</th><th>World</th><th>Status</th><th>Expires</th><th>Actions</th></tr></thead>
        <tbody id="ann-tbody">
          ${list.length === 0 ? '<tr><td colspan="5" class="muted" style="padding:24px">No announcements published yet.</td></tr>' : list.map((a) => `
            <tr>
              <td><strong>${esc(a.title || '(No title)')}</strong><div class="small secondary">${esc(a.message)}</div></td>
              <td><code>${esc(a.target_world)}</code></td>
              <td><span class="pill ${a.active ? 'pill-accent' : 'pill-warn'}">${a.active ? 'Active' : 'Paused'}</span></td>
              <td class="small muted">${esc(a.expires_at ? formatTime(a.expires_at) : 'Never')}</td>
              <td>
                <div class="chip-bar">
                  <button class="btn btn-ghost btn-sm" data-toggle-ann="${a.id}" data-active="${a.active ? '0' : '1'}" type="button">${a.active ? 'Pause' : 'Activate'}</button>
                  <button class="btn btn-danger btn-sm" data-del-ann="${a.id}" type="button">Delete</button>
                </div>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>
  `;

  document.getElementById('btn-add-ann').addEventListener('click', () => {
    openModal('New announcement', `
      <form id="ann-form" class="form-stack">
        <label><span>Title</span><input id="a-title" placeholder="Town Hall at 3 PM" /></label>
        <label><span>Message</span><textarea id="a-msg" placeholder="Join us in the Main Auditorium..." required></textarea></label>
        <div class="form-row">
          <label><span>Target world (* = all)</span><input id="a-world" value="*" /></label>
          <label><span>Expires at (optional)</span><input id="a-exp" type="datetime-local" /></label>
        </div>
        <div>
          <div class="small secondary" style="font-weight:600;margin-bottom:6px">In-game banner preview</div>
          <div class="ann-preview" id="ann-live-preview">Your announcement banner will appear here.</div>
        </div>
        <button class="btn btn-primary" type="submit">Publish announcement</button>
      </form>
    `, (body) => {
      function updatePrev() {
        const t = body.querySelector('#a-title').value.trim();
        const m = body.querySelector('#a-msg').value.trim();
        body.querySelector('#ann-live-preview').textContent = t && m ? `${t}: ${m}` : m || t || 'Your announcement banner will appear here.';
      }
      body.querySelector('#a-title').addEventListener('input', updatePrev);
      body.querySelector('#a-msg').addEventListener('input', updatePrev);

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
      toast('Announcement deleted');
      reload('announcements');
    }
  });
}

export async function renderModeration(el, reload) {
  const { reports, bans } = await api('/admin-api/moderation');
  el.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Moderation</h2>
        <p class="page-subtitle">Review player reports and manage temporary or permanent access restrictions.</p>
      </div>
      <button class="btn btn-danger btn-sm" id="btn-add-ban" type="button">Add restriction</button>
    </div>
    <div class="card">
      <div class="card-header"><h3>Incoming Reports</h3></div>
      <div class="table-wrap"><table>
        <thead><tr><th>Reported User</th><th>Reporter</th><th>Comment</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody id="reports-tbody">
          ${reports.length === 0 ? '<tr><td colspan="5" class="muted">No reports submitted.</td></tr>' : reports.map((r) => `
            <tr>
              <td><code>${esc(r.reported_user_uuid)}</code></td>
              <td class="small">${esc(r.reported_by_uuid)}</td>
              <td>${esc(r.comment)}</td>
              <td><span class="pill ${r.status === 'open' ? 'pill-warn' : 'pill-accent'}">${esc(r.status)}</span></td>
              <td>
                ${r.status === 'open' ? `<div class="chip-bar">
                  <button class="btn btn-ghost btn-sm" data-resolve-rep="${r.id}" type="button">Resolve</button>
                  <button class="btn btn-danger btn-sm" data-ban-uuid="${esc(r.reported_user_uuid)}" type="button">Ban</button>
                </div>` : '<span class="muted small">Closed</span>'}
              </td>
            </tr>`).join('')}
        </tbody>
      </table></div>
    </div>
    <div class="card">
      <div class="card-header"><h3>Access Restrictions</h3></div>
      <div class="table-wrap"><table>
        <thead><tr><th>Target</th><th>Reason</th><th>Expires</th><th>Status</th><th>Action</th></tr></thead>
        <tbody id="bans-tbody">
          ${bans.length === 0 ? '<tr><td colspan="5" class="muted">No access restrictions recorded.</td></tr>' : bans.map((b) => `
            <tr>
              <td><strong>${esc(b.target_email || b.target_uuid || b.target_ip)}</strong></td>
              <td>${esc(b.reason)}</td>
              <td class="small muted">${esc(b.expires_at ? formatTime(b.expires_at) : 'Permanent')}</td>
              <td><span class="pill ${b.active ? 'pill-danger' : 'pill-subtle'}">${b.active ? 'Active' : 'Revoked'}</span></td>
              <td>${b.active ? `<button class="btn btn-ghost btn-sm" data-unban="${b.id}" type="button">Revoke</button>` : '-'}</td>
            </tr>`).join('')}
        </tbody>
      </table></div>
    </div>
  `;

  function openBanModal(prefillUuid = '') {
    openModal('Add access restriction', `
      <form id="ban-form" class="form-stack">
        <label><span>User UUID</span><input id="b-uuid" value="${esc(prefillUuid)}" /></label>
        <div class="form-row">
          <label><span>User email</span><input id="b-email" type="email" /></label>
          <label><span>IP address</span><input id="b-ip" /></label>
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
        <button class="btn btn-danger" type="submit">Apply restriction</button>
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
      <div>
        <h2>Calendar &amp; n8n Webhooks</h2>
        <p class="page-subtitle">Schedule office events and connect outbound notifications to n8n.</p>
      </div>
      <div class="header-actions">
        ${s.calendar_embed_url && /^https:\/\//i.test(s.calendar_embed_url)
          ? `<a class="btn btn-ghost btn-sm" href="${esc(s.calendar_embed_url)}" target="_blank" rel="noopener">Open shared calendar</a>`
          : ''}
        <button class="btn btn-primary btn-sm" id="btn-add-meeting" type="button">Schedule meeting</button>
      </div>
    </div>
    <div class="grid-2">
      <div class="card">
        <div class="card-header"><h3>Scheduled Meetings</h3></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Meeting</th><th>Starts</th><th>Source</th><th></th></tr></thead>
          <tbody id="meet-tbody">
            ${meetings.length === 0 ? '<tr><td colspan="4" class="muted">No meetings scheduled yet.</td></tr>' : meetings.map((m) => `
              <tr>
                <td><strong>${esc(m.title)}</strong><div class="small muted">${esc(m.room_slug || '')}</div></td>
                <td class="small">${esc(formatTime(m.starts_at))}</td>
                <td><span class="pill pill-info">${esc(m.source)}</span></td>
                <td><button class="btn btn-danger btn-sm" data-del-meet="${m.id}" type="button">Delete</button></td>
              </tr>`).join('')}
          </tbody>
        </table></div>
      </div>
      <div class="card">
        <div class="card-header"><h3>Webhook &amp; Calendar Settings</h3></div>
        <form id="int-form" class="form-stack">
          <label><span>Shared calendar URL</span><input id="s-cal" value="${esc(s.calendar_embed_url || '')}" placeholder="https://calendar.google.com/..." /></label>
          <label><span>n8n outbound webhook URL</span><input id="s-n8n" value="${esc(s.n8n_webhook_url || '')}" placeholder="https://n8n.example.com/webhook/..." /></label>
          <label class="checkbox-row"><input type="checkbox" id="s-n-rep" ${s.n8n_notify_reports === 'true' ? 'checked' : ''} /><span>Notify on player reports</span></label>
          <label class="checkbox-row"><input type="checkbox" id="s-n-ban" ${s.n8n_notify_bans === 'true' ? 'checked' : ''} /><span>Notify on access bans</span></label>
          <label class="checkbox-row"><input type="checkbox" id="s-n-ann" ${s.n8n_notify_announcements === 'true' ? 'checked' : ''} /><span>Notify on announcements</span></label>
          <div class="chip-bar">
            <button class="btn btn-primary" type="submit">Save integrations</button>
            <button class="btn btn-ghost" id="btn-test-webhook" type="button">Send test webhook</button>
          </div>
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

  document.getElementById('btn-test-webhook').addEventListener('click', async () => {
    try {
      const res = await api('/admin-api/webhooks/test', {
        method: 'POST',
        body: { url: document.getElementById('s-n8n').value }
      });
      toast(`Webhook delivered (HTTP ${res.httpStatus})`);
    } catch (err) { toast(err.message, 'error'); }
  });

  document.getElementById('btn-add-meeting').addEventListener('click', () => {
    openModal('Schedule meeting', `
      <form id="meet-form" class="form-stack">
        <label><span>Meeting title</span><input id="m-title" required /></label>
        <label><span>Starts at</span><input id="m-start" type="datetime-local" required /></label>
        <label><span>Room slug</span><input id="m-room" placeholder="/~/meeting-room.wam" /></label>
        <button class="btn btn-primary" type="submit">Save meeting</button>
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
