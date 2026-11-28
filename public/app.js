import { state, esc, api, closeModal, loadGroupsCache } from './api.js';
import { renderOverview, renderUsers, renderRooms, renderTextures } from './views-core.js';
import { renderGroups } from './views-groups.js';
import { renderAnnouncements, renderModeration, renderCalendar } from './views-ops.js';
import { renderSettings } from './views-settings.js';

const TAB_TITLES = {
  overview: 'Overview',
  users: 'Users',
  groups: 'Groups, Roles & Tags',
  rooms: 'Rooms & Maps',
  textures: 'Woka & Textures',
  announcements: 'Announcements',
  moderation: 'Moderation',
  calendar: 'Calendar & n8n',
  settings: 'Settings & Authentik SSO'
};

function setMobileMenu(open) {
  document.getElementById('sidebar').classList.toggle('open', open);
  document.getElementById('mobile-overlay').classList.toggle('hidden', !open);
}

function updateThemeButton() {
  const isDark = document.body.classList.contains('dark');
  document.getElementById('theme-toggle-btn').textContent = isDark ? 'Light mode' : 'Dark mode';
}

async function hydrateLoginBranding() {
  try {
    const cfg = await api('/auth/config');
    document.getElementById('login-workspace-title').textContent = cfg.workspaceName || 'WorkAdventure Virtual Office';
    document.getElementById('login-domain-pill').textContent = cfg.domain || 'Virtual Office';
    if (cfg.backgroundColor) {
      document.getElementById('login-showcase').style.backgroundColor = cfg.backgroundColor;
    }
    if (cfg.loadingLogo) {
      document.getElementById('login-brand-mark').innerHTML = `<img src="${esc(cfg.loadingLogo)}" alt="Logo" />`;
    }
    const oidcBlock = document.getElementById('oidc-login-block');
    if (cfg.oidcEnabled) {
      oidcBlock.classList.remove('hidden');
      document.getElementById('oidc-provider-label').textContent = `Continue with ${cfg.providerName || 'Authentik (Google)'}`;
    } else {
      oidcBlock.classList.add('hidden');
    }
  } catch {
    // Non-fatal
  }

  const params = new URLSearchParams(window.location.search);
  const authErr = params.get('auth_error');
  if (authErr) {
    const errEl = document.getElementById('login-error');
    errEl.textContent = authErr;
    errEl.classList.remove('hidden');
    window.history.replaceState({}, '', window.location.pathname);
  }
}

function showLogin() {
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('login-view').classList.remove('hidden');
  hydrateLoginBranding();
}

function showApp() {
  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  document.getElementById('current-admin-name').textContent = state.user.username;
  document.getElementById('current-admin-role').textContent = state.user.role;
  document.getElementById('sidebar-domain').textContent = state.domain || 'Admin Studio';

  const avatarEl = document.getElementById('current-admin-avatar');
  if (state.user.avatarUrl) {
    avatarEl.innerHTML = `<img src="${esc(state.user.avatarUrl)}" alt="${esc(state.user.username)}" />`;
  } else {
    avatarEl.textContent = (state.user.username || 'A').slice(0, 1).toUpperCase();
  }

  const ssoBadge = document.getElementById('current-admin-sso');
  ssoBadge.classList.toggle('hidden', !String(state.user.authProvider || '').includes('oidc'));

  const ssoPill = document.getElementById('topbar-sso-pill');
  ssoPill.textContent = state.oidcEnabled ? `${state.oidcProviderName} active` : 'SSO not configured';
  ssoPill.classList.toggle('online', Boolean(state.oidcEnabled));

  const officeBtn = document.getElementById('topbar-open-office');
  officeBtn.href = state.domain ? `https://${state.domain}` : '/';

  document
    .getElementById('password-warning')
    .classList.toggle('hidden', !state.user.mustChangePassword);

  loadGroupsCache().then(() => renderTab(state.tab));
}

async function renderTab(tab) {
  state.tab = tab;
  setMobileMenu(false);
  document.getElementById('topbar-title').textContent = TAB_TITLES[tab] || tab;
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  const container = document.getElementById('tab-content');
  container.innerHTML = '<div class="card muted">Loading workspace data...</div>';
  try {
    if (tab === 'overview') await renderOverview(container, renderTab);
    else if (tab === 'users') await renderUsers(container, renderTab);
    else if (tab === 'groups') await renderGroups(container, renderTab);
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
  if (localStorage.getItem('wa_admin_theme') === 'dark') {
    document.body.classList.add('dark');
  }
  updateThemeButton();

  document.getElementById('theme-toggle-btn').addEventListener('click', () => {
    document.body.classList.toggle('dark');
    localStorage.setItem('wa_admin_theme', document.body.classList.contains('dark') ? 'dark' : 'light');
    updateThemeButton();
  });

  document.getElementById('mobile-menu-btn').addEventListener('click', () => setMobileMenu(true));
  document.getElementById('mobile-overlay').addEventListener('click', () => setMobileMenu(false));
  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('modal-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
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
      state.domain = data.domain;
      state.basePath = data.basePath;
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
    state.oidcEnabled = me.oidcEnabled;
    state.oidcProviderName = me.oidcProviderName;
    showApp();
  } catch {
    showLogin();
  }
}

init();
