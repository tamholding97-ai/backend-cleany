#!/usr/bin/env bash
# PostgreSQL settings for this VPS, run as root (setup-server.sh runs it; run it again after a plan
# upgrade, it's safe to repeat):
#   bash deploy/hostinger/tune-postgres.sh
# Out of the box PostgreSQL uses 128 MB of memory whatever the server has. This sizes it from the
# server's RAM, leaving room for the three apps (PM2 restarts each at 700 MB) and nginx, turns on
# pg_stat_statements (which queries take the most time; see README "Database load") and logs slow
# queries. PostgreSQL restarts at the end: a few seconds in which requests fail, so run it at a quiet time.
set -euo pipefail

CONF_DIR=$(ls -d /etc/postgresql/*/main | sort -V | tail -1)/conf.d
[ -d "$(dirname "$CONF_DIR")" ] || { echo "PostgreSQL isn't installed (no /etc/postgresql/*/main)"; exit 1; }
mkdir -p "$CONF_DIR"

RAM_MB=$(awk '/MemTotal/ { print int($2 / 1024) }' /proc/meminfo)
SHARED_MB=$((RAM_MB * 15 / 100))   # 8 GB server: about 1.2 GB
CACHE_MB=$((RAM_MB * 50 / 100))    # what the OS file cache can hold for it
MAINT_MB=$((RAM_MB * 5 / 100))     # index builds, VACUUM
[ "$MAINT_MB" -gt 1024 ] && MAINT_MB=1024

cat > "$CONF_DIR/cleany.conf" <<CONF
# Written by deploy/hostinger/tune-postgres.sh for a ${RAM_MB} MB server. Re-run the script rather than editing.

# Memory
shared_buffers = ${SHARED_MB}MB
effective_cache_size = ${CACHE_MB}MB
maintenance_work_mem = ${MAINT_MB}MB
# Per sort / hash in a query; the apps use at most about 20 connections
work_mem = 16MB

# NVMe disk: random reads cost about the same as sequential ones
random_page_cost = 1.1
effective_io_concurrency = 200

# Which queries take the most time in total (see README "Database load")
shared_preload_libraries = 'pg_stat_statements'
pg_stat_statements.track = top
pg_stat_statements.max = 5000

# Log queries slower than half a second (in /var/log/postgresql), without their values: those can
# hold members' emails, phone numbers or codes
log_min_duration_statement = 500ms
log_parameter_max_length = 0
CONF
echo "Wrote $CONF_DIR/cleany.conf (shared_buffers ${SHARED_MB}MB, effective_cache_size ${CACHE_MB}MB)"

systemctl restart postgresql
# In the "postgres" database, not the app's: it sees every database's queries from there, and the app's
# backups (pg_dump) then don't include an extension the app's user can't restore
sudo -u postgres psql -d postgres -v ON_ERROR_STOP=1 -c "CREATE EXTENSION IF NOT EXISTS pg_stat_statements"
sudo -u postgres psql -d postgres -tAc "SHOW shared_buffers"
echo "PostgreSQL restarted with the new settings."
