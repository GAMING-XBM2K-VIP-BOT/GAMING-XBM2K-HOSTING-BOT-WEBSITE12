#!/usr/bin/env bash
set -euo pipefail

if [ ! -f package.json ] || [ ! -f server.ts ]; then
  echo "Run this script from the repository root (the folder containing package.json)." >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'Number(process.versions.node.split(".")[0])')" -lt 22 ]; then
  echo "Installing Node.js 22..."
  sudo apt-get update
  sudo apt-get install -y curl ca-certificates
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

echo "Installing npm dependencies..."
npm install

if [ ! -f .env ]; then
  cp .env.example .env
  SECRET=$(node -e 'process.stdout.write(require("crypto").randomBytes(48).toString("hex"))')
  sed -i "s/your-secure-random-jwt-secret-here/$SECRET/" .env
fi

echo "Building production app..."
npm run build

echo "Creating or updating admin account..."
npm run createuser

echo "Installing PM2..."
sudo npm install -g pm2
pm run start:pm2
pm run save:pm2

echo "Installation complete. Panel URL: http://YOUR_SERVER_IP:$(grep -E '^PORT=' .env | tail -1 | cut -d= -f2)"
echo "Check status: pm2 status"
echo "View logs: pm2 logs gaming-xbm2k-panel"
