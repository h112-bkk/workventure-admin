# WorkAdventure Admin API & Dashboard

Zero-dependency Node.js 22+ (`node:sqlite` + `node:http` + `node:crypto`) Admin API and modern web dashboard for self-hosted WorkAdventure.

## Features
- **Full WorkAdventure Admin API:** `/api/capabilities`, `/api/map`, `/api/room/access`, `/api/room/sameWorld` (absolute URLs for reliable broadcasts), `/api/members`, `/api/chat/members`, `/api/ban`, `/api/report`, `/api/save-name`, `/api/save-textures`, `/api/woka/list`.
- **8-Tab Web Dashboard (`/admin/`):** Overview, Users & Roles (CSV import/export, Map Editor toggle), Rooms & Maps (Public / Members / Tag-Restricted policies + custom branding), Woka & Textures (tag-gated avatars), Global Announcements, Moderation (Reports & expiring/permanent Bans), Calendar & n8n Webhooks, Settings & Security (multi-admin RBAC, JSON backup export, Audit Log).
- **Security:** Salted `scrypt` password hashing, `HttpOnly` HMAC-signed sessions, per-session CSRF tokens, IP login rate-limiting, constant-time `ADMIN_API_TOKEN` verification, strict CSP/security headers, non-root Docker container.

## Local Quick Start
```bash
npm start
# Open http://localhost:3000/admin/
# Default login: admin / ChangeMeNow#2026!
```

## Deploy to Portainer via GitHub Container Registry (No local Docker needed)
1. Push this repo to GitHub (`main` branch).
2. GitHub Actions automatically builds `linux/amd64` + `linux/arm64` and pushes to `ghcr.io/<your-github-username>/workadventure-admin:latest`.
3. Set the GHCR package visibility to **Public** (or add GHCR credentials in Portainer → Registries).
4. Add the `admin` service to your Portainer `workventure` stack and proxy `/admin/` in Nginx.
