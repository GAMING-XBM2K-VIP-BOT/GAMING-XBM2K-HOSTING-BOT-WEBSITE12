# GAMING XBM2K HOSTING WEB 100%

A separate hosting-control-panel project. Work is committed to branch `gaming-xbm2k-hosting-web-100` inside this folder; the repository root and its existing bot project are not changed.

## Features in this build

### User panel
- Email/password registration and login.
- ZIP upload for Node.js 22 bots/apps, Python 3.12 bots/apps, PHP 8.3 websites, and static websites.
- Project start, stop, restart, delete and recent logs.
- Project file listing, text-file editing and deletion.
- Per-project environment variables.
- Free quota of 4 projects; VIP quota comes from the selected plan.
- Static public website path: `/site/<project-id>/`. A static ZIP may contain `index.html` at its root, or a prebuilt React/Vite `dist/index.html` / CRA `build/index.html`.
- Admin-published ZIP package templates can be deployed by users.
- VIP plan selection, payment instructions, QR display and receipt submission.

### Admin panel
- Create, edit and delete VIP plans; delete all plans.
- Set plan price, duration and project limit.
- Review payment receipts and approve/reject requests. Approval activates the selected plan.
- Assign or remove VIP plans for individual users.
- Upload ZIP package templates, set runtime/name/description, delete individual packages or clear the catalog.
- Update payment instructions and upload a payment QR image.
- Upload branding image.

### Runtime behavior
- Node.js, Python and PHP projects run in separate Docker containers with memory, CPU, PID, dropped-capability and non-root-user settings.
- Static sites are served from this panel's `/site/<id>/` path.
- Node.js/Python web apps and PHP sites can be reached through `/app/<project-id>/` when they listen on `0.0.0.0:8080` (`PORT=8080` is supplied). Generic bots can run without serving a website. React/Vite is supported as a prebuilt static `dist` folder. Custom-domain DNS and automatic TLS still require an external reverse proxy and are not automated here.

## Run in GitHub Codespaces (development)

1. Open the repository in Codespaces.
2. In the terminal, enter this exact folder:
   `cd "GAMING XBM2K HOSTING WEB 100%"`
3. Create the private environment file:
   `cp .env.example .env`
4. Edit `.env`. Change `JWT_SECRET` to a private random value of at least 32 characters. Change `ADMIN_EMAIL` and `ADMIN_PASSWORD` too. Never commit `.env`.
5. Install dependencies:
   `npm install`
6. Run syntax checks:
   `npm test`
7. Start the panel:
   `npm start`
8. Open port **3000** from the Codespaces Ports tab.

The admin account is created from `ADMIN_EMAIL` and `ADMIN_PASSWORD` the first time that email logs in.

## Docker requirement for bot hosting

Node.js/Python project start and restart require a reachable Docker Engine at `DOCKER_SOCKET`. Check it with `docker info` in the same environment. If Docker is unavailable, the panel and static websites can still run, but bot containers cannot start. GitHub Codespaces is a development environment and may not provide a usable Docker daemon in every configuration.

The compose setup mounts the Docker socket, which is a highly privileged host interface. A panel compromise could compromise the host. Do not expose this development configuration publicly or offer it to untrusted users. For a real hosting service, use a separate runner service with a reviewed authorization boundary, isolated storage, network egress controls, quotas, audit logs, backups, rate limits and malware scanning.

## Important limitations

- `npm test` checks JavaScript syntax only. It does not start Docker containers or perform end-to-end tests.
- No live Docker runtime, public deployment, payment transaction, or multi-user load test has been performed in this environment.
- The data store currently uses local JSON files. It is a small development implementation, not suitable for concurrent production traffic.
- Payment approval is manual. The app does not verify bank transfers automatically.
- Static sites share the panel's origin; production hosting should serve user sites from isolated domains/origins.
- No automated custom-domain/TLS provisioning, database provisioning, resource billing, automated backups or production-grade runner isolation are included.

Do not store real credentials or payment secrets in uploaded project ZIPs. Put bot tokens in each project's Environment Variables panel and restrict access to the panel.

## Branch and folder

Branch: `gaming-xbm2k-hosting-web-100`

Folder: `GAMING XBM2K HOSTING WEB 100%/`
