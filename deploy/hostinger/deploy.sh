#!/usr/bin/env bash
# Deploys the current branch on the VPS, run as the app user from the repo root:
#   bash deploy/hostinger/deploy.sh            (defaults to main)
#   bash deploy/hostinger/deploy.sh my-branch
# Pulls, installs, backs up and migrates the database, builds, and restarts the apps.
set -euo pipefail

BRANCH=${1:-main}
cd "$(dirname "$0")/../.."

# The apps this project has
APPS=()
for app in website dashboard dashboard-api mobile-api partner-api; do [ -f "$app/package.json" ] && APPS+=("$app"); done

for app in "${APPS[@]}"; do
  [ -f "$app/.env.production" ] || { echo "Missing $app/.env.production (see deploy/hostinger/README.md)"; exit 1; }
  # Next.js lets .env.local override .env.production, so a leftover one would silently win
  [ ! -f "$app/.env.local" ] || { echo "Remove $app/.env.local: the server uses .env.production only"; exit 1; }
done

# Never the staging copy: its settings name the staging database (it has deploy-staging.sh)
if grep -Eqs '^DATABASE_URL=.*/cleany_staging([?"]|$)' dashboard-api/.env.production mobile-api/.env.production partner-api/.env.production; then
  echo "This checkout's settings name the staging database: use deploy/hostinger/deploy-staging.sh"
  exit 1
fi

# The live service (Cleany Mart step 4) runs once it has its settings; without them the apps ask every few seconds
if [ -f realtime/package.json ] && [ ! -f realtime/.env.production ]; then
  echo "Note: realtime/.env.production is missing, so the live service won't start (see deploy/hostinger/README.md)"
fi

git fetch origin
git checkout "$BRANCH"
git pull --ff-only origin "$BRANCH"

npm ci

# With an API (and so a database): a database backup before every migration (kept 14 days)
API_APP=$(for app in dashboard-api mobile-api partner-api; do [ -f "$app/.env.production" ] && echo "$app" && break; done)
if [ -n "$API_APP" ]; then
  DB_URL=$(grep '^DATABASE_URL=' "$API_APP/.env.production" | cut -d= -f2-)
  mkdir -p ~/backups
  pg_dump "$DB_URL" -Fc -f ~/backups/cleany-$(date +%Y%m%d-%H%M%S).dump
  find ~/backups -name 'cleany-*.dump' -mtime +14 -delete
  NODE_ENV=production npm run db:migrate
fi

for app in "${APPS[@]}"; do npm run build -w "$app"; done

pm2 startOrReload deploy/hostinger/ecosystem.config.cjs --update-env
pm2 save

echo "Deployed $(git rev-parse --short HEAD). Check: pm2 status / pm2 logs"
