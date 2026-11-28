export const state = {
  user: null,
  csrfToken: '',
  domain: '',
  basePath: '',
  oidcEnabled: false,
  oidcProviderName: 'Authentik (Google)',
  tab: 'overview',
  groups: [],
  cache: {}
};

export const POLICY_LABELS = {
  1: 'Public',
  2: 'Members only',
  3: 'Tag-restricted'
};

export function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getBasePrefix() {
  const path = window.location.pathname;
  return path.endsWith('/') ? path.slice(0, -1) : path.replace(/\/[^/]*$/, '');
}

export const API_BASE = getBasePrefix();

export function toast(msg, type = 'success') {
  const wrap = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

export async function api(path, options = {}) {
  const method = options.method || 'GET';
  const headers = { ...(options.headers || {}) };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (!['GET', 'HEAD'].includes(method) && state.csrfToken) {
    headers['X-CSRF-Token'] = state.csrfToken;
  }
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    credentials: 'same-origin',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

export async function loadGroupsCache() {
  try {
    const res = await api('/admin-api/groups');
    state.groups = res.groups || [];
    return res;
  } catch {
    return { groups: [], unregisteredTags: [] };
  }
}

export function getGroupMeta(slug) {
  return state.groups.find((g) => g.slug === slug) || null;
}

export function renderTagPill(slug) {
  const g = getGroupMeta(slug);
  if (g) {
    return `<span class="pill" style="background:${esc(g.color)}1f;color:${esc(g.color)};border-color:${esc(g.color)}44"><span class="color-dot" style="background:${esc(g.color)}"></span>${esc(g.name || g.slug)}</span>`;
  }
  return `<span class="pill pill-subtle">${esc(slug)}</span>`;
}

export function renderTagPickerHtml(selectedTags = [], extraInputId = 'tag-extra-input') {
  const selected = new Set(selectedTags);
  const allSlugs = new Set([...state.groups.map((g) => g.slug), ...selected]);
  const buttons = Array.from(allSlugs).map((slug) => {
    const g = getGroupMeta(slug);
    const isSel = selected.has(slug);
    const dot = g ? `<span class="color-dot" style="background:${isSel ? '#ffffff' : esc(g.color)}"></span>` : '';
    return `<button type="button" class="tag-pick-btn ${isSel ? 'selected' : ''}" data-pick-tag="${esc(slug)}">${dot}${esc(g?.name || slug)} <span class="small" style="opacity:0.75">(${esc(slug)})</span></button>`;
  });
  return `
    <div class="tag-picker" data-tag-picker>
      ${buttons.join('') || '<span class="muted small">No groups defined yet</span>'}
    </div>
    <input type="text" id="${esc(extraInputId)}" placeholder="Add custom tag(s), comma-separated (optional)" />
  `;
}

export function mountTagPicker(rootEl, extraInputId = 'tag-extra-input') {
  const picker = rootEl.querySelector('[data-tag-picker]');
  if (!picker) return () => [];
  picker.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pick-tag]');
    if (!btn) return;
    btn.classList.toggle('selected');
  });
  return () => {
    const picked = Array.from(picker.querySelectorAll('.tag-pick-btn.selected')).map((b) => b.dataset.pickTag);
    const extraEl = rootEl.querySelector(`#${extraInputId}`);
    const extra = extraEl
      ? extraEl.value.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    return Array.from(new Set([...picked, ...extra]));
  };
}

export function openModal(title, html, onMount, { wide = false } = {}) {
  document.getElementById('modal-title').textContent = title;
  const card = document.getElementById('modal-card');
  card.classList.toggle('modal-lg', Boolean(wide));
  const body = document.getElementById('modal-body');
  body.innerHTML = html;
  document.getElementById('modal-backdrop').classList.remove('hidden');
  if (onMount) onMount(body);
}

export function closeModal() {
  document.getElementById('modal-backdrop').classList.add('hidden');
  document.getElementById('modal-body').innerHTML = '';
}

export function formatTime(iso) {
  if (!iso) return 'Never';
  const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function copyText(text, label = 'Copied to clipboard') {
  navigator.clipboard?.writeText(text).then(
    () => toast(label),
    () => toast('Copy failed — select manually', 'error')
  );
}
