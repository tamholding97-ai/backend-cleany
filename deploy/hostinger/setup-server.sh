#!/usr/bin/env bash
# One-time setup of a fresh Hostinger VPS (Ubuntu 24.04 template), run as root:
#   bash setup-server.sh
# Installs Node.js 22, PostgreSQL 16, nginx, certbot, PM2, a firewall, and creates the database.
# Prints the database password once: put it in the apps' .env.production files (see README).
set -euo pipefail

DB_NAME=cleany
DB_USER=cleany
APP_USER=cleany

apt-get update
apt-get -y upgrade
apt-get install -y curl git ufw nginx postgresql postgresql-contrib certbot python3-certbot-nginx unattended-upgrades
# Chromium prints the signed partner agreements as PDF (the Dashboard API and the Companies API: PDF_BROWSER), with
# fonts for Arabic. Ubuntu's chromium package is a snap, which hangs when the server can't reach the snap store, so
# Google Chrome's own package instead: /usr/bin/google-chrome is found without setting PDF_BROWSER.
apt-get install -y fonts-noto-core fonts-noto-ui-core
if ! command -v google-chrome >/dev/null; then
  curl -fsSL -o /tmp/google-chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
  apt-get install -y /tmp/google-chrome.deb
  rm -f /tmp/google-chrome.deb
fi

# Node.js 22 LTS + PM2
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs
npm install -g pm2

# The apps run as their own user, not root
id "$APP_USER" >/dev/null 2>&1 || adduser --disabled-password --gecos "" "$APP_USER"

# Firewall: SSH and web only. PostgreSQL stays on localhost.
ufw allow OpenSSH
ufw allow "Nginx Full"
ufw --force enable

# Database and its owner (password: 32 random characters)
DB_PASS=$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 32)
sudo -u postgres psql -v ON_ERROR_STOP=1 <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '$DB_USER') THEN
    CREATE ROLE $DB_USER LOGIN PASSWORD '$DB_PASS';
  ELSE
    ALTER ROLE $DB_USER PASSWORD '$DB_PASS';
  END IF;
END \$\$;
SQL
sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname = '$DB_NAME'" | grep -q 1 \
  || sudo -u postgres createdb -O "$DB_USER" "$DB_NAME"

# PostgreSQL sized for this server, with pg_stat_statements and the slow query log
bash "$(dirname "$0")/tune-postgres.sh"

# Compression for the sites (included by deploy/hostinger/nginx.conf)
cat > /etc/nginx/snippets/cleany-gzip.conf <<'GZIP'
gzip on;
gzip_proxied any;
gzip_comp_level 5;
gzip_min_length 1024;
gzip_vary on;
gzip_types application/json application/javascript text/css text/plain image/svg+xml application/wasm;
GZIP

# Automatic security updates
dpkg-reconfigure -f noninteractive unattended-upgrades

# Folder for the Firebase key and backups, outside the code
install -d -o "$APP_USER" -g "$APP_USER" -m 700 /home/$APP_USER/secrets /home/$APP_USER/backups

echo
echo "Done. Use this in every app's .env.production (shown once, keep it safe):"
echo "  DATABASE_URL=postgresql://$DB_USER:$DB_PASS@127.0.0.1:5432/$DB_NAME"
echo
echo "Next: follow deploy/hostinger/README.md from step 3 as the '$APP_USER' user."
