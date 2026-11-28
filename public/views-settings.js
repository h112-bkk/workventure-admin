import { state, esc, API_BASE, toast, api, openModal, closeModal, formatTime } from './api.js';
import { renderSsoPanel } from './views-settings-sso.js';

function renderBrandingPanel(panel, s) {
  panel.innerHTML = `
    <div class="grid-asymmetric">
      <div class="card">
        <div class="card-header"><h3>Workspace Branding &amp; Room Defaults</h3></div>
        <form id="ws-form" class="form-stack">
          <div class="form-row">
            <label><span>Workspace name</span><input id="set-ws" value="${esc(s.workspace_name || '')}" /></label>
            <label><span>Default room policy</span>
              <select id="set-pol">
                <option value="1" ${(s.default_policy_type || '1') === '1' ? 'selected' : ''}>1 — Public</option>
                <option value="2" ${s.default_policy_type === '2' ? 'selected' : ''}>2 — Members only</option>
                <option value="3" ${s.default_policy_type === '3' ? 'selected' : ''}>3 — Tag-restricted</option>
              </select>
            </label>
          </div>
          <div class="form-row">
            <label><span>Primary accent color</span>
              <div class="color-input-wrap">
                <input type="color" id="set-pcol-pick" value="${esc(s.default_primary_color || '#0e7c66')}" />
                <input type="text" id="set-pcol" value="${esc(s.default_primary_color || '#0e7c66')}" />
              </div>
            </label>
            <label><span>Loading background color</span>
              <div class="color-input-wrap">
                <input type="color" id="set-bcol-pick" value="${esc(s.default_background_color || '#101c1f')}" />
                <input type="text" id="set-bcol" value="${esc(s.default_background_color || '#101c1f')}" />
              </div>
            </label>
          </div>
          <div class="form-row">
            <label><span>Loading screen logo URL</span><input id="set-logo" value="${esc(s.default_loading_logo || '')}" /></label>
            <label><span>Login scene logo URL</span><input id="set-login-logo" value="${esc(s.default_login_logo || '')}" /></label>
          </div>
          <label><span>Contact / Help URL</span><input id="set-contact" value="${esc(s.contact_page || '')}" /></label>
          <div class="form-row">
            <label class="checkbox-row"><input type="checkbox" id="set-guest" ${s.allow_guest_access === 'true' ? 'checked' : ''} /><span>Allow guest access</span></label>
            <label class="checkbox-row"><input type="checkbox" id="set-chat" ${s.default_enable_chat !== 'false' ? 'checked' : ''} /><span>Enable chat by default</span></label>
            <label class="checkbox-row"><input type="checkbox" id="set-upload" ${s.default_enable_chat_upload === 'true' ? 'checked' : ''} /><span>Allow chat file upload</span></label>
            <label class="checkbox-row"><input type="checkbox" id="set-online" ${s.default_enable_chat_online_list !== 'false' ? 'checked' : ''} /><span>Show online member list</span></label>
            <label class="checkbox-row"><input type="checkbox" id="set-report" ${s.default_can_report !== 'false' ? 'checked' : ''} /><span>Allow player reports</span></label>
            <label class="checkbox-row"><input type="checkbox" id="set-powered" ${s.show_powered_by === 'true' ? 'checked' : ''} /><span>Show Powered by WorkAdventure</span></label>
          </div>
          <button class="btn btn-primary" type="submit">Save workspace defaults</button>
        </form>
      </div>

      <div class="card">
        <div class="card-header"><h3>Live Branding Preview</h3></div>
        <div id="brand-live-preview" style="border:1px solid var(--border);border-radius:var(--radius);overflow:hidden"></div>
        <p class="small muted" style="margin:12px 0 0">Inherited by all rooms unless overridden per room.</p>
      </div>
    </div>
  `;

  const pPick = panel.querySelector('#set-pcol-pick');
  const pTxt = panel.querySelector('#set-pcol');
  const bPick = panel.querySelector('#set-bcol-pick');
  const bTxt = panel.querySelector('#set-bcol');
  pPick.addEventListener('input', () => { pTxt.value = pPick.value; drawBrandPreview(); });
  bPick.addEventListener('input', () => { bTxt.value = bPick.value; drawBrandPreview(); });

  function drawBrandPreview() {
    const bg = bTxt.value || '#101c1f';
    const pri = pTxt.value || '#0e7c66';
    const logo = panel.querySelector('#set-logo').value.trim();
    const title = panel.querySelector('#set-ws').value.trim() || 'WorkAdventure Virtual Office';
    panel.querySelector('#brand-live-preview').innerHTML = `
      <div class="room-preview-stage" style="height:210px;background-color:${esc(bg)}">
        <div class="room-preview-overlay">
          ${logo ? `<img class="room-preview-logo" src="${esc(logo)}" alt="Logo" />` : ''}
          <div class="room-preview-title">${esc(title)}</div>
          <div class="room-preview-bar"><span style="background:${esc(pri)}"></span></div>
        </div>
      </div>
    `;
  }
  panel.querySelector('#ws-form').addEventListener('input', drawBrandPreview);
  drawBrandPreview();

  panel.querySelector('#ws-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    await api('/admin-api/settings', {
      method: 'PUT',
      body: {
        workspace_name: panel.querySelector('#set-ws').value,
        default_policy_type: panel.querySelector('#set-pol').value,
        default_primary_color: pTxt.value,
        default_background_color: bTxt.value,
        default_loading_logo: panel.querySelector('#set-logo').value,
        default_login_logo: panel.querySelector('#set-login-logo').value,
        contact_page: panel.querySelector('#set-contact').value,
        allow_guest_access: String(panel.querySelector('#set-guest').checked),
        default_enable_chat: String(panel.querySelector('#set-chat').checked),
        default_enable_chat_upload: String(panel.querySelector('#set-upload').checked),
        default_enable_chat_online_list: String(panel.querySelector('#set-online').checked),
        default_can_report: String(panel.querySelector('#set-report').checked),
        show_powered_by: String(panel.querySelector('#set-powered').checked)
      }
    });
    toast('Workspace defaults saved');
  });
}

function renderAccountsPanel(panel, admins, reload) {
  panel.innerHTML = `
    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <h3>Admin Portal Accounts</h3>
          <button class="btn btn-primary btn-sm" id="btn-add-admin" type="button">Add local admin</button>
        </div>
        <div class="table-wrap"><table>
          <thead><tr><th>Account</th><th>Auth</th><th>Role</th><th>Last Login</th><th></th></tr></thead>
          <tbody id="admins-tbody">
            ${admins.map((a) => `
              <tr>
                <td>
                  <div class="user-cell">
                    <div class="user-avatar" style="width:30px;height:30px">${a.avatar_url ? `<img src="${esc(a.avatar_url)}" alt="" />` : esc(a.username.slice(0, 1).toUpperCase())}</div>
                    <div><strong>${esc(a.username)}</strong><div class="small muted">${esc(a.email || '')}</div></div>
                  </div>
                </td>
                <td><span class="pill ${String(a.auth_provider || '').includes('oidc') ? 'pill-accent' : 'pill-subtle'}">${esc(a.auth_provider || 'local')}</span></td>
                <td><span class="pill pill-info">${esc(a.role)}</span></td>
                <td class="small muted">${esc(formatTime(a.last_login_at))}</td>
                <td>${a.id !== state.user.id ? `<button class="btn btn-danger btn-sm" data-del-admin="${a.id}" type="button">Delete</button>` : '<span class="muted small">You</span>'}</td>
              </tr>`).join('')}
          </tbody>
        </table></div>
      </div>

      <div class="card">
        <div class="card-header"><h3>Change Local Password</h3></div>
        <form id="pw-form" class="form-stack">
          <label><span>Current password</span><input id="pw-cur" type="password" required /></label>
          <label><span>New password (min 10 chars)</span><input id="pw-new" type="password" minlength="10" required /></label>
          <button class="btn btn-primary" type="submit">Update password</button>
        </form>
      </div>
    </div>
  `;

  panel.querySelector('#pw-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      await api('/admin-api/change-password', {
        method: 'POST',
        body: {
          currentPassword: panel.querySelector('#pw-cur').value,
          newPassword: panel.querySelector('#pw-new').value
        }
      });
      state.user.mustChangePassword = false;
      document.getElementById('password-warning').classList.add('hidden');
      ev.target.reset();
      toast('Password updated');
    } catch (err) { toast(err.message, 'error'); }
  });

  panel.querySelector('#btn-add-admin').addEventListener('click', () => {
    openModal('Add local admin account', `
      <form id="add-admin-form" class="form-stack">
        <label><span>Username</span><input id="na-user" required /></label>
        <label><span>Password (min 10 chars)</span><input id="na-pass" type="password" minlength="10" required /></label>
        <label><span>Role</span>
          <select id="na-role">
            <option value="superadmin">Superadmin</option>
            <option value="moderator">Moderator</option>
          </select>
        </label>
        <button class="btn btn-primary" type="submit">Create account</button>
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

  panel.querySelector('#admins-tbody').addEventListener('click', async (e) => {
    if (e.target.dataset.delAdmin && confirm('Delete admin account?')) {
      await api(`/admin-api/admins/${e.target.dataset.delAdmin}`, { method: 'DELETE' });
      toast('Admin deleted');
      reload('settings');
    }
  });
}

function renderAuditPanel(panel, auditLogs) {
  panel.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>Audit Log (Latest ${auditLogs.length})</h3>
        <input type="search" id="audit-search" placeholder="Filter by actor, action, target..." style="min-width:240px" />
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th><th>IP</th></tr></thead>
        <tbody id="audit-tbody"></tbody>
      </table></div>
    </div>
  `;
  function drawAudit(q = '') {
    const low = q.trim().toLowerCase();
    const rows = low
      ? auditLogs.filter((l) => `${l.actor} ${l.action} ${l.target} ${l.details}`.toLowerCase().includes(low))
      : auditLogs;
    panel.querySelector('#audit-tbody').innerHTML = rows.map((l) => `
      <tr>
        <td class="small muted">${esc(formatTime(l.created_at))}</td>
        <td><strong>${esc(l.actor)}</strong></td>
        <td><span class="pill pill-subtle mono">${esc(l.action)}</span></td>
        <td class="small">${esc(l.target || '-')}</td>
        <td class="small muted">${esc(l.details || '')}</td>
        <td class="small muted">${esc(l.ip_address || '')}</td>
      </tr>
    `).join('');
  }
  drawAudit();
  panel.querySelector('#audit-search').addEventListener('input', (e) => drawAudit(e.target.value));
}

export async function renderSettings(el, reload) {
  const { settings: s, oidc, admins, auditLogs } = await api('/admin-api/settings');
  let activeSub = state.cache.settingsTab || 'sso';

  el.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Settings &amp; Authentik SSO</h2>
        <p class="page-subtitle">Configure Authentik Google login, workspace branding defaults, admin accounts, and backups.</p>
      </div>
      <div class="header-actions">
        <button class="btn btn-ghost btn-sm" id="btn-restore-json" type="button">Restore backup</button>
        <a class="btn btn-ghost btn-sm" href="${API_BASE}/admin-api/backup">Export JSON backup</a>
      </div>
    </div>

    <div class="subtab-bar" id="settings-subtabs">
      <button class="subtab-btn ${activeSub === 'sso' ? 'active' : ''}" data-sub="sso" type="button">Authentik / Google SSO</button>
      <button class="subtab-btn ${activeSub === 'branding' ? 'active' : ''}" data-sub="branding" type="button">Workspace &amp; Defaults</button>
      <button class="subtab-btn ${activeSub === 'accounts' ? 'active' : ''}" data-sub="accounts" type="button">Admins &amp; Security</button>
      <button class="subtab-btn ${activeSub === 'audit' ? 'active' : ''}" data-sub="audit" type="button">Audit Log (${auditLogs.length})</button>
    </div>

    <div id="settings-panel"></div>
  `;

  function drawPanel() {
    const panel = document.getElementById('settings-panel');
    if (activeSub === 'sso') renderSsoPanel(panel, oidc, reload);
    else if (activeSub === 'branding') renderBrandingPanel(panel, s);
    else if (activeSub === 'accounts') renderAccountsPanel(panel, admins, reload);
    else if (activeSub === 'audit') renderAuditPanel(panel, auditLogs);
  }
  drawPanel();

  document.getElementById('settings-subtabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sub]');
    if (!btn) return;
    activeSub = btn.dataset.sub;
    state.cache.settingsTab = activeSub;
    document.querySelectorAll('#settings-subtabs .subtab-btn').forEach((b) => b.classList.toggle('active', b === btn));
    drawPanel();
  });

  document.getElementById('btn-restore-json').addEventListener('click', () => {
    openModal('Restore settings & groups from JSON backup', `
      <form id="restore-form" class="form-stack">
        <p class="small muted" style="margin:0">Paste a JSON backup exported from this portal to restore workspace settings and groups.</p>
        <textarea id="restore-json" placeholder='{"settings":{},"groups":[]}' required></textarea>
        <button class="btn btn-primary" type="submit">Restore</button>
      </form>
    `, (body) => {
      body.querySelector('#restore-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          const parsed = JSON.parse(body.querySelector('#restore-json').value);
          const res = await api('/admin-api/backup/restore', { method: 'POST', body: parsed });
          toast(`Restored ${res.restored} item(s)`);
          closeModal();
          reload('settings');
        } catch (err) { toast(err.message, 'error'); }
      });
    });
  });
}
