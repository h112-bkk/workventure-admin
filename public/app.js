import { state, esc, api, closeModal } from './api.js';
import { renderOverview, renderUsers, renderRooms, renderTextures } from './views-core.js';
import { renderAnnouncements, renderModeration, renderCalendar, renderSettings } from './views-ops.js';

function showLogin() {
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('login-view').classList.remove('hidden');
}

function showApp() {
  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  document.getElementById('current-admin-name').textContent = state.user.username;
  document.getElementById('current-admin-role').textContent = state.user.role;
  document.getElementById('sidebar-domain').textContent = state.domain || 'Admin Portal';
  document
    .getElementById('password-warning')
    .classList.toggle('hidden', !state.user.mustChangePassword);
  renderTab(state.tab);
}

async function renderTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  const container = document.getElementById('tab-content');
  container.innerHTML = '<div class="muted">Loading...</div>';
  try {
    if (tab === 'overview') await renderOverview(container);
    else if (tab === 'users') await renderUsers(container, renderTab);
    else if (tab === 'rooms') await renderRooms(container, renderTab);
    else if (tab === 'textures') await renderTextures(container, renderTab);
    else if (tab === 'announcements') await renderAnnouncements(container, renderTab);
    else if (tab === 'moderation') await renderModeration(container, renderTab);
    else if (tab === 'calendar') await renderCalendar(container, renderTab);
    else if (tab === 'settings') await renderSettings(container, renderTab);
  } catch (err) {
    container.innerHTML = `<div class="alert-error">${esc(err.message)}</div>`;
  }
}

async function init() {
  if (localStorage.getItem('wa_admin_theme') === 'light') {
    document.body.classList.add('light');
  }

  document.getElementById('theme-toggle-btn').addEventListener('click', () => {
    document.body.classList.toggle('light');
    localStorage.setItem('wa_admin_theme', document.body.classList.contains('light') ? 'light' : 'dark');
  });

  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('modal-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });

  document.getElementById('nav-list').addEventListener('click', (e) => {
    const btn = e.target.closest('.nav-item');
    if (btn && btn.dataset.tab) renderTab(btn.dataset.tab);
  });

  document.getElementById('logout-btn').addEventListener('click', async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    state.user = null;
    state.csrfToken = '';
    showLogin();
  });

  document.getElementById('login-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const errEl = document.getElementById('login-error');
    errEl.classList.add('hidden');
    try {
      const data = await api('/auth/login', {
        method: 'POST',
        body: {
          username: document.getElementById('login-username').value,
          password: document.getElementById('login-password').value
        }
      });
      state.user = data.user;
      state.csrfToken = data.csrfToken;
      showApp();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  try {
    const me = await api('/auth/me');
    state.user = me.user;
    state.csrfToken = me.csrfToken;
    state.domain = me.domain;
    state.basePath = me.basePath;
    showApp();
  } catch {
    showLogin();
  }
}

init();
