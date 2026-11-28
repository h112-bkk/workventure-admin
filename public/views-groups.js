import { esc, toast, api, openModal, closeModal, loadGroupsCache } from './api.js';

const COLOR_PRESETS = ['#0e7c66', '#2563eb', '#c83e3b', '#c97a10', '#7c3aed', '#0891b2', '#be185d', '#475569'];

export async function renderGroups(el, reload) {
  const [groupRes, allUsers] = await Promise.all([loadGroupsCache(), api('/admin-api/users')]);
  const groups = groupRes.groups || [];
  const unregistered = groupRes.unregisteredTags || [];
  let kindFilter = '';

  el.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Groups, Roles &amp; Tags</h2>
        <p class="page-subtitle">Define access roles, map Authentik OIDC groups, and bulk-assign members across rooms and avatars.</p>
      </div>
      <button class="btn btn-primary btn-sm" id="btn-add-group" type="button">Create group or role</button>
    </div>

    ${unregistered.length > 0 ? `
      <div class="banner-warn" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
        <div>
          <strong>Discovered unregistered tags:</strong>
          ${unregistered.map((u) => `<code>${esc(u.slug)}</code> (${u.member_count})`).join(' ')}
        </div>
        <div class="chip-bar">
          ${unregistered.map((u) => `<button class="btn btn-ghost btn-sm" data-register-tag="${esc(u.slug)}" type="button">Register "${esc(u.slug)}"</button>`).join('')}
        </div>
      </div>
    ` : ''}

    <div class="filter-bar">
      <div class="chip-bar" id="group-kind-filter">
        <button class="filter-chip active" data-kind="" type="button">All (${groups.length})</button>
        <button class="filter-chip" data-kind="role" type="button">Roles (${groups.filter((g) => g.kind === 'role').length})</button>
        <button class="filter-chip" data-kind="group" type="button">Groups (${groups.filter((g) => g.kind === 'group').length})</button>
        <button class="filter-chip" data-kind="tag" type="button">Tags (${groups.filter((g) => g.kind === 'tag').length})</button>
      </div>
    </div>

    <div class="card-grid" id="groups-grid"></div>
  `;

  function drawGrid() {
    const list = kindFilter ? groups.filter((g) => g.kind === kindFilter) : groups;
    document.getElementById('groups-grid').innerHTML = list.length === 0
      ? '<div class="card muted">No groups in this category yet.</div>'
      : list.map((g) => `
          <article class="group-card">
            <div class="group-card-top">
              <div style="display:flex;gap:10px;align-items:flex-start">
                <span class="group-swatch" style="background:${esc(g.color)}"></span>
                <div>
                  <strong style="font-size:15px">${esc(g.name)}</strong>
                  <div class="small muted mono" style="background:none;padding:0">${esc(g.slug)}</div>
                </div>
              </div>
              <span class="pill pill-subtle">${esc(g.kind)}</span>
            </div>

            ${g.description ? `<p class="small secondary" style="margin:0">${esc(g.description)}</p>` : ''}

            <div class="chip-bar">
              ${g.authentik_group ? `<span class="pill pill-info">Authentik: ${esc(g.authentik_group)}</span>` : '<span class="pill pill-subtle">Local only</span>'}
              ${g.can_edit_default ? '<span class="pill pill-accent">Grants Map Editor</span>' : ''}
            </div>

            <div class="group-metrics">
              <span><strong>${g.member_count}</strong> members</span>
              <span><strong>${g.room_count}</strong> rooms</span>
              <span><strong>${g.texture_count}</strong> textures</span>
            </div>

            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
              <button class="btn btn-primary btn-sm" data-manage-members="${g.id}" type="button">Assign members</button>
              <div class="chip-bar">
                <button class="btn btn-ghost btn-sm" data-edit-group="${g.id}" type="button">Edit</button>
                <button class="btn btn-danger btn-sm" data-del-group="${g.id}" type="button">Delete</button>
              </div>
            </div>
          </article>
        `).join('');
  }
  drawGrid();

  function openGroupModal(g = null, prefillSlug = '') {
    const curColor = g?.color || '#0e7c66';
    openModal(g ? `Edit ${g.name}` : 'Create group, role, or tag', `
      <form id="group-form" class="form-stack">
        <div class="form-row">
          <label><span>Display name</span><input id="g-name" value="${esc(g?.name || prefillSlug)}" placeholder="Engineering Team" required /></label>
          <label><span>Tag slug (used by WorkAdventure)</span><input id="g-slug" value="${esc(g?.slug || prefillSlug)}" placeholder="engineering" required /></label>
        </div>
        <div class="form-row">
          <label><span>Category</span>
            <select id="g-kind">
              <option value="role" ${(g?.kind || 'role') === 'role' ? 'selected' : ''}>Role (permissions)</option>
              <option value="group" ${g?.kind === 'group' ? 'selected' : ''}>Group (team / department)</option>
              <option value="tag" ${g?.kind === 'tag' ? 'selected' : ''}>Tag (room / avatar access)</option>
            </select>
          </label>
          <label><span>Authentik group name (optional)</span><input id="g-ak" value="${esc(g?.authentik_group || '')}" placeholder="e.g. authentik Admins" /></label>
        </div>
        <label><span>Badge color</span>
          <div class="color-input-wrap">
            <input type="color" id="g-color-pick" value="${esc(curColor)}" />
            <input type="text" id="g-color" value="${esc(curColor)}" />
            <div class="chip-bar">
              ${COLOR_PRESETS.map((c) => `<button type="button" data-swatch="${c}" style="width:20px;height:20px;border-radius:50%;border:1px solid var(--border-strong);background:${c};cursor:pointer"></button>`).join('')}
            </div>
          </div>
        </label>
        <label><span>Description</span><input id="g-desc" value="${esc(g?.description || '')}" placeholder="What this group or role unlocks" /></label>
        <label class="checkbox-row"><input type="checkbox" id="g-edit" ${g?.can_edit_default ? 'checked' : ''} /><span>Automatically grant Map Editor permission to members</span></label>
        <button class="btn btn-primary" type="submit">${g ? 'Save changes' : 'Create'}</button>
      </form>
    `, (body) => {
      const pick = body.querySelector('#g-color-pick');
      const txt = body.querySelector('#g-color');
      pick.addEventListener('input', () => { txt.value = pick.value; });
      body.querySelectorAll('[data-swatch]').forEach((btn) => {
        btn.addEventListener('click', () => {
          pick.value = btn.dataset.swatch;
          txt.value = btn.dataset.swatch;
        });
      });
      if (!g) {
        body.querySelector('#g-name').addEventListener('input', (e) => {
          const slugEl = body.querySelector('#g-slug');
          if (!slugEl.dataset.touched) {
            slugEl.value = e.target.value.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
          }
        });
        body.querySelector('#g-slug').addEventListener('input', (e) => { e.target.dataset.touched = '1'; });
      }

      body.querySelector('#group-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const payload = {
          name: body.querySelector('#g-name').value,
          slug: body.querySelector('#g-slug').value,
          kind: body.querySelector('#g-kind').value,
          authentik_group: body.querySelector('#g-ak').value,
          color: txt.value,
          description: body.querySelector('#g-desc').value,
          can_edit_default: body.querySelector('#g-edit').checked
        };
        try {
          if (g) await api(`/admin-api/groups/${g.id}`, { method: 'PUT', body: payload });
          else await api('/admin-api/groups', { method: 'POST', body: payload });
          toast(g ? 'Group updated' : 'Group created');
          closeModal();
          reload('groups');
        } catch (err) { toast(err.message, 'error'); }
      });
    });
  }

  function openMembersModal(g) {
    const memberIds = new Set((g.members || []).map((m) => m.id));
    openModal(`Assign members — ${g.name}`, `
      <form id="gm-form" class="form-stack">
        <input type="search" id="gm-search" placeholder="Filter users by name or email..." />
        <div id="gm-list" style="max-height:340px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius-sm);padding:8px;display:flex;flex-direction:column;gap:6px">
          ${allUsers.length === 0 ? '<p class="muted small">No users yet.</p>' : allUsers.map((u) => `
            <label class="checkbox-row" data-gm-row="${esc(`${u.username} ${u.email || ''}`.toLowerCase())}" style="padding:6px 8px;border-radius:6px;background:var(--surface-subtle)">
              <input type="checkbox" name="uid" value="${u.id}" ${memberIds.has(u.id) ? 'checked' : ''} />
              <span><strong>${esc(u.username)}</strong> <span class="small muted">${esc(u.email || '')}</span></span>
            </label>
          `).join('')}
        </div>
        <button class="btn btn-primary" type="submit">Save member assignments</button>
      </form>
    `, (body) => {
      body.querySelector('#gm-search').addEventListener('input', (e) => {
        const q = e.target.value.trim().toLowerCase();
        body.querySelectorAll('[data-gm-row]').forEach((row) => {
          row.classList.toggle('hidden', Boolean(q) && !row.dataset.gmRow.includes(q));
        });
      });
      body.querySelector('#gm-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const ids = Array.from(body.querySelectorAll('input[name="uid"]:checked')).map((i) => Number(i.value));
        try {
          const res = await api(`/admin-api/groups/${g.id}/members`, { method: 'POST', body: { user_ids: ids } });
          toast(`Updated ${res.changed} member(s)`);
          closeModal();
          reload('groups');
        } catch (err) { toast(err.message, 'error'); }
      });
    });
  }

  document.getElementById('btn-add-group').addEventListener('click', () => openGroupModal());
  el.querySelectorAll('[data-register-tag]').forEach((btn) => {
    btn.addEventListener('click', () => openGroupModal(null, btn.dataset.registerTag));
  });
  document.getElementById('group-kind-filter').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-kind]');
    if (!btn) return;
    kindFilter = btn.dataset.kind;
    document.querySelectorAll('#group-kind-filter .filter-chip').forEach((b) => b.classList.toggle('active', b === btn));
    drawGrid();
  });

  document.getElementById('groups-grid').addEventListener('click', async (e) => {
    const memId = e.target.dataset.manageMembers;
    const editId = e.target.dataset.editGroup;
    const delId = e.target.dataset.delGroup;
    if (memId) {
      const g = groups.find((x) => String(x.id) === memId);
      if (g) openMembersModal(g);
    } else if (editId) {
      const g = groups.find((x) => String(x.id) === editId);
      if (g) openGroupModal(g);
    } else if (delId && confirm('Delete this group/role definition?')) {
      await api(`/admin-api/groups/${delId}`, { method: 'DELETE' });
      toast('Group deleted');
      reload('groups');
    }
  });
}
