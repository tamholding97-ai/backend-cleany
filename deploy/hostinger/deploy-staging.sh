#!/usr/bin/env bash
# Deploys the staging copy (the test server), run as the app user from the staging checkout's root:
#   bash deploy/hostinger/deploy-staging.sh            (defaults to dev)
#   bash deploy/hostinger/deploy-staging.sh my-branch
# Pulls, installs, migrates the staging database, builds, and restarts the staging apps. The live copy (~/cleany,
# deploy.sh) is never touched: this one has its own folder (~/cleany-staging), database (cleany_staging), PM2 names
# (cleany-staging-*), ports (the live ones + 10000) and addresses (staging-*.cleany.qa). README.md: Staging.
set -euo pipefail

BRANCH=${1:-dev}
cd "$(dirname "$0")/../.."

APPS=()
for app in website dashboard dashboard-api mobile-api partner-api; do [ -f "$app/package.json" ] && APPS+=("$app"); done

for app in "${APPS[@]}"; do
  [ -f "$app/.env.production" ] || { echo "Missing $app/.env.production (see deploy/hostinger/README.md: Staging)"; exit 1; }
  [ ! -f "$app/.env.local" ] || { echo "Remove $app/.env.local: the server uses .env.production only"; exit 1; }
done

# Only ever against the staging database: a checkout whose settings name another one is the live copy
for f in dashboard-api/.env.production mobile-api/.env.production partner-api/.env.production realtime/.env.production; do
  [ -f "$f" ] || continue
  grep -Eq '^DATABASE_URL=.*/cleany_staging([?"]|$)' "$f" || { echo "$f: DATABASE_URL isn't the staging database (.../cleany_staging). Is this the staging checkout?"; exit 1; }
done

# Never the live addresses: the test server's requests, emails' links and sign-ins stay on staging-*.cleany.qa
for f in */.env.production; do
  if grep -Ev '^[[:space:]]*#' "$f" | grep -Eq 'https://((api|app-api|partner-api|admin|www)\.)?cleany\.qa([^-a-z0-9.]|$)'; then
    echo "$f names a live address (https://...cleany.qa): use the staging-* ones (README.md: Staging)"
    exit 1
  fi
done
# The website's API addresses are baked in when it's built: empty would mean the live ones
if [ -f website/.env.production ]; then
  for k in NEXT_PUBLIC_APP_API_URL NEXT_PUBLIC_COMPANY_API_URL NEXT_PUBLIC_DASHBOARD_URL; do
    grep -Eq "^$k=.+" website/.env.production || { echo "website/.env.production: set $k (empty means the live address)"; exit 1; }
  done
fi

git fetch origin
git checkout "$BRANCH"
git pull --ff-only origin "$BRANCH"

npm ci

# Test data: no backup before migrating (db:seed and db:seed:demo fill it again; README.md: Staging)
NODE_ENV=production npm run db:migrate

for app in "${APPS[@]}"; do npm run build -w "$app"; done

pm2 startOrReload deploy/hostinger/ecosystem.staging.config.cjs --update-env
pm2 save

echo "Staging deployed $(git rev-parse --short HEAD) ($BRANCH). Check: pm2 status / pm2 logs cleany-staging-dashboard-api"
