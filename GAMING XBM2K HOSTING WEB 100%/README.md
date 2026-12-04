# GAMING XBM2K HOSTING WEB 100%

Separate hosting-panel project. All changes in this folder are on branch `gaming-xbm2k-hosting-web-100`; the repository root and its existing bot project are not modified.

## Included in this branch

- Responsive login and registration dashboard (email + password).
- Admin account bootstrap from `.env`.
- ZIP project upload with path traversal checks and configurable upload size.
- Free account project quota (4); VIP quota is set by the selected admin package.
- Docker-backed Node.js 22 and Python 3.12 project containers.
- Start, stop, restart, recent logs, project file listing and per-project environment variables.
- Admin-created VIP packages, payment receipt submission, manual approve/reject, user list.
- Admin branding image upload and settings API.
- Automatic VIP expiry check when a user loads their account.

## Run in GitHub Codespaces (development/testing)

1. Open this folder in the Codespace terminal:
   `cd "GAMING XBM2K HOSTING WEB 100%"`
2. Create your local environment file:
   `cp .env.example .env`
3. Edit `.env`. Set a unique random `JWT_SECRET` (32+ characters), and change the admin email/password.
4. Install dependencies and start the web panel:
   `npm install`
   `npm start`
5. Open port **3000** in the Codespaces Ports tab.

## Docker requirement

The panel's project runner requires Docker Engine and access to its Docker socket. The supplied compose file mounts `/var/run/docker.sock`; this grants powerful host-level control. Do not expose this configuration to the public internet or use it for untrusted users. Codespaces may not provide a usable Docker daemon/socket in every configuration.

For a real public hosting service, move execution to a separately secured runner service with non-root containers, per-user CPU/RAM/disk/network quotas, egress controls, resource cleanup, audit logs, and a reviewed authorization boundary. Do not give public users access to the panel host's Docker socket.

## Important limitations — not production-ready

This branch is an implemented development foundation, **not a verified production hosting service**. The current project file feature lists files but does not yet provide full file editing/download. The payment flow is manual receipt review; it does not verify bank transfers automatically. The admin settings endpoint is available but the dashboard does not yet provide full QR/payment-instructions editing. Public internet routing/custom domains and persistent per-project ports are not implemented. PHP, React/Vite build/deploy presets and Discord/Telegram-specific templates are not included as separate runtime presets. Data is stored in local JSON files and is not suitable for concurrent production traffic. Image uploads and user ZIP contents need additional production hardening and malware scanning.

Do not enter real payment credentials, private keys, or sensitive data in a development deployment. Keep `.env` private; it is ignored by Git.

## Current branch

`gaming-xbm2k-hosting-web-100`

The folder name is exactly **GAMING XBM2K HOSTING WEB 100%**.
