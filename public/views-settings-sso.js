import { state, esc, toast, api, copyText } from './api.js';

export function renderSsoPanel(panel, oidc, reload) {
  panel.innerHTML = `
    <div class="grid-asymmetric">
      <div class="card">
        <div class="card-header">
          <h3>OpenID Connect (Authentik)</h3>
          <span class="pill ${oidc.enabled ? 'pill-accent' : 'pill-subtle'}">${oidc.enabled ? 'Enabled' : 'Disabled'}</span>
        </div>
        <form id="oidc-form" class="form-stack">
          <label class="checkbox-row">
            <input type="checkbox" id="oidc-en" ${oidc.enabled ? 'checked' : ''} />
            <span>Enable OIDC single sign-on on the login screen</span>
          </label>
          <div class="form-row">
            <label><span>Provider display name</span><input id="oidc-name" value="${esc(oidc.providerName)}" /></label>
            <label><span>Scopes</span><input id="oidc-scopes" value="${esc(oidc.scopes)}" /></label>
          </div>
          <label>
            <span>Issuer URL</span>
            <input id="oidc-issuer" type="url" value="${esc(oidc.issuer)}" />
          </label>
          <div class="form-row">
            <label><span>Client ID</span><input id="oidc-cid" value="${esc(oidc.clientId)}" /></label>
            <label>
              <span>Client Secret ${oidc.hasClientSecret ? '(saved — leave blank to keep)' : ''}</span>
              <input id="oidc-csec" type="password" />
            </label>
          </div>
          <div class="form-row">
            <label><span>Superadmin groups</span><input id="oidc-ag" value="${esc(oidc.adminGroups)}" /></label>
            <label><span>Moderator groups</span><input id="oidc-mg" value="${esc(oidc.moderatorGroups)}" /></label>
          </div>
          <label><span>Allowed admin emails (optional, comma-separated)</span><input id="oidc-emails" value="${esc(oidc.allowedEmails)}" /></label>
          <label class="checkbox-row">
            <input type="checkbox" id="oidc-sync" ${oidc.autoSyncUserGroups ? 'checked' : ''} />
            <span>Sync OIDC groups and avatar to WorkAdventure Users on sign-in</span>
          </label>
          <div id="oidc-test-result" class="hidden"></div>
          <div class="chip-bar">
            <button class="btn btn-primary" type="submit">Save SSO settings</button>
            <button class="btn btn-ghost" id="btn-test-oidc" type="button">Test discovery</button>
          </div>
        </form>
      </div>

      <div class="card">
        <div class="card-header"><h3>Provider Setup</h3></div>
        <div class="form-stack small secondary">
          <div>
            <strong>1. Callback URL</strong>
            <p style="margin:4px 0 6px">Add this Redirect URI in your Authentik OAuth2/OIDC Provider:</p>
            <div class="copy-box">
              <code id="oidc-redir-code">${esc(oidc.redirectUri)}</code>
              <button class="btn btn-ghost btn-sm" id="btn-copy-redir" type="button">Copy</button>
            </div>
          </div>
          <div>
            <strong>2. Identity Source</strong>
            <p style="margin:4px 0">Attach your external OAuth source in Authentik's authentication flow so admins can sign in seamlessly.</p>
          </div>
          <div>
            <strong>3. Scopes &amp; Group Claims</strong>
            <p style="margin:4px 0">Enable <code>openid</code>, <code>profile</code>, <code>email</code>, and <code>groups</code> scopes to map Authentik groups to Superadmin or Moderator roles.</p>
          </div>
        </div>
      </div>
    </div>
  `;

  panel.querySelector('#btn-copy-redir').addEventListener('click', () => copyText(oidc.redirectUri, 'Redirect URI copied'));

  panel.querySelector('#btn-test-oidc').addEventListener('click', async () => {
    const resEl = panel.querySelector('#oidc-test-result');
    resEl.className = 'pill pill-subtle';
    resEl.textContent = 'Testing OIDC discovery...';
    try {
      const data = await api('/admin-api/oidc/test', {
        method: 'POST',
        body: { issuer: panel.querySelector('#oidc-issuer').value }
      });
      resEl.className = 'alert-success';
      resEl.innerHTML = `<strong>Discovery OK:</strong> ${esc(data.issuer)}<div class="small">Auth endpoint: <code>${esc(data.authorization_endpoint)}</code></div>`;
    } catch (err) {
      resEl.className = 'alert-error';
      resEl.textContent = err.message;
    }
  });

  panel.querySelector('#oidc-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const enabled = panel.querySelector('#oidc-en').checked;
    await api('/admin-api/settings', {
      method: 'PUT',
      body: {
        oidc_enabled: String(enabled),
        oidc_provider_name: panel.querySelector('#oidc-name').value,
        oidc_issuer: panel.querySelector('#oidc-issuer').value,
        oidc_client_id: panel.querySelector('#oidc-cid').value,
        oidc_client_secret: panel.querySelector('#oidc-csec').value,
        oidc_scopes: panel.querySelector('#oidc-scopes').value,
        oidc_admin_groups: panel.querySelector('#oidc-ag').value,
        oidc_moderator_groups: panel.querySelector('#oidc-mg').value,
        oidc_allowed_emails: panel.querySelector('#oidc-emails').value,
        oidc_auto_sync_user_groups: String(panel.querySelector('#oidc-sync').checked)
      }
    });
    state.oidcEnabled = enabled && Boolean(panel.querySelector('#oidc-issuer').value && panel.querySelector('#oidc-cid').value);
    state.oidcProviderName = panel.querySelector('#oidc-name').value || 'Authentik (Google)';
    toast('SSO settings saved');
    reload('settings');
  });
}
