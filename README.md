# GAMING XBM2K PANEL

## Requirements
- Ubuntu 22.04/24.04 (or another Linux server)
- Node.js 22 or newer
- npm

## Install on your VPS

Clone this repository and enter its folder:

```bash
git clone https://github.com/GAMING-XBM2K-WhatsApp/GAMING-XBM2K-HOSTING-HOSTING-WEBSITE.git
cd GAMING-XBM2K-HOSTING-HOSTING-WEBSITE
```

Install Node.js 22 if it is not already installed, then install dependencies:

```bash
sudo apt update
sudo apt install -y curl ca-certificates
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
npm install
```

Create the production environment file and a private JWT secret:

```bash
cp .env.example .env
node -e "const fs=require('fs');const c=require('crypto');let p='.env';let s=fs.readFileSync(p,'utf8');s=s.replace(/your-secure-random-jwt-secret-here/g,c.randomBytes(48).toString('hex'));fs.writeFileSync(p,s);"
```

Build, create your admin login, and start the panel:

```bash
npm run build
npm run createuser
npm install -g pm2
pm run start
```

The panel listens on port **6767** by default. Open `http://YOUR_SERVER_IP:6767` after allowing TCP port 6767 in your VPS firewall/security group.

## Keep it running with PM2

Instead of `npm run start`, use:

```bash
pm install -g pm2
pm run build
pm run createuser
pm run start:pm2
pm run save:pm2
```

Check logs with `pm2 logs gaming-xbm2k-panel`; restart with `pm2 restart gaming-xbm2k-panel`.

## Useful commands
- `npm run dev` — development server (uses port 3000 unless `PORT` is set).
- `npm run build` — production build.
- `npm run start` — run the production server in the foreground.
- `npm run createuser` — create or reset an admin user.

## Separate Admin Login

- Open `/admin-login` to use the dedicated administrator sign-in page.
- Create or update the administrator account on the server with `npm run createuser` and enter the admin username and password when prompted.
- The dedicated admin page accepts only accounts with the `admin` or `owner` role. Regular users must use `/login`.
- Keep the admin password private and use a strong password.

### GAMING XBM2K administrator login

The admin sign-in page is available at `/admin-login` and is intentionally not linked from the public user login page. It supports:
- Username + password
- Administrator Gmail address + the same password
- Google sign-in (Firebase), when Google Authentication is enabled and the Firebase authorized domain is configured

On first deployment, run `npm run createuser`. The setup prompts default to username `GAMING_XBM2K` and email `gamingxbm2k89766@gmail.com`; press Enter to accept them, then enter the admin password when prompted. The password is bcrypt-hashed into `.data/users.json`; it is not stored in the source code or shipped ZIP. Google sign-in will match the administrator account by this email address.

Do not share the admin password. Since it was pasted into a chat while configuring the panel, change it to a new unique password during setup.
