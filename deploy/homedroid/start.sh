#!/bin/sh
# Homedroid "Alpine" runtime start: MariaDB + API on localhost, nginx on $PORT (serves the web app, proxies /api).
set -eu
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
DATA=${COMPOSA_DATA:-/var/lib/composa}
PORT=${PORT:-3000}
# Only this phone (the tunnel) reaches nginx; set LISTEN=0.0.0.0 to also serve the LAN over plain http.
LISTEN=${LISTEN:-127.0.0.1}
# Keep the tunnel token out of the environment of everything started below (API, MariaDB, nginx).
TUNNEL=${CLOUDFLARE_TUNNEL_TOKEN:-}; unset CLOUDFLARE_TUNNEL_TOKEN
: "${MYSQL_PASSWORD:?set MYSQL_PASSWORD in the environment variables}"
case $MYSQL_PASSWORD in *[!A-Za-z0-9]*) echo "MYSQL_PASSWORD: use letters and numbers only" >&2; exit 1 ;; esac

mkdir -p "$DATA/keys" /run/mysqld
chmod 700 "$DATA/keys" # Data Protection keys: they decrypt sign-in cookies and authenticator secrets
pids=""; bpid=""
trap 'kill $pids $bpid 2>/dev/null' EXIT INT TERM

# Database (kept in $DATA, outside the deployment folder, so redeploys keep it).
# Alpine's my.cnf sets skip-networking; the API connects over TCP, so turn it back on.
[ -d "$DATA/mysql/mysql" ] || mariadb-install-db --user=root --datadir="$DATA/mysql" --skip-test-db >/dev/null
mariadbd --user=root --datadir="$DATA/mysql" --skip-networking=0 --bind-address=127.0.0.1 --port=3306 \
  --socket=/run/mysqld/mysqld.sock --innodb-use-native-aio=0 &
pids="$pids $!"
i=0; until mariadb-admin --socket=/run/mysqld/mysqld.sock ping >/dev/null 2>&1; do
  i=$((i+1)); [ $i -lt 60 ] || { echo "MariaDB did not start" >&2; exit 1; }; sleep 1
done
mariadb --socket=/run/mysqld/mysqld.sock <<SQL
CREATE DATABASE IF NOT EXISTS composa CHARACTER SET utf8mb4;
CREATE USER IF NOT EXISTS 'composa'@'127.0.0.1' IDENTIFIED BY '$MYSQL_PASSWORD';
ALTER USER 'composa'@'127.0.0.1' IDENTIFIED BY '$MYSQL_PASSWORD';
GRANT ALL PRIVILEGES ON composa.* TO 'composa'@'127.0.0.1';
SQL

# Daily database dumps (backup.sh). Not in $pids: a failed backup must not restart the app.
COMPOSA_DATA=$DATA sh "$ROOT/deploy/homedroid/backup.sh" &
bpid=$!

# API (creates/updates the tables on start)
DOTNET_GCHeapHardLimit=0x40000000 DOTNET_CLI_TELEMETRY_OPTOUT=1 \
ASPNETCORE_URLS=http://127.0.0.1:5180 \
ConnectionStrings__Default="Server=127.0.0.1;Port=3306;Database=composa;User=composa;Password=$MYSQL_PASSWORD" \
Database__MigrateOnStartup=true ForwardedHeaders__Enabled=true DataProtection__KeysPath="$DATA/keys" \
  dotnet "$ROOT/.out/api/Composa.Api.dll" &
pids="$pids $!"

# Web: the container's nginx.conf, pointed at this port, the built files and the local API
case $LISTEN in *:*) BIND="[$LISTEN]" ;; *) BIND=$LISTEN ;; esac # IPv6 addresses go in brackets
sed -e "s#listen 8080;#listen $BIND:$PORT;#" -e "s#root /usr/share/nginx/html;#root $ROOT/apps/web/dist;#" \
    -e "s#http://api:8080#http://127.0.0.1:5180#" "$ROOT/apps/web/nginx.conf" > "$DATA/site.conf"
cat > "$DATA/nginx.conf" <<CONF
user root;
worker_processes 1;
pid $DATA/nginx.pid;
error_log stderr;
events {}
# cloudflared reaches nginx from 127.0.0.1: take the client IP from Cloudflare, or every visitor shares one rate-limit bucket.
http { include /etc/nginx/mime.types; access_log off; set_real_ip_from 127.0.0.1; set_real_ip_from ::1; real_ip_header CF-Connecting-IP; include $DATA/site.conf; }
CONF
nginx -c "$DATA/nginx.conf" -g 'daemon off;' &
pids="$pids $!"

# Public access through a Cloudflare Tunnel (its public hostname should point at http://localhost:$PORT).
# The token goes in through the environment, not argv, so it doesn't show in the process list.
if [ -n "$TUNNEL" ] && ! command -v cloudflared >/dev/null; then
  echo "warning: CLOUDFLARE_TUNNEL_TOKEN is set but cloudflared is missing (redeploy to install it); running without the tunnel" >&2
elif [ -n "$TUNNEL" ]; then
  TUNNEL_TOKEN=$TUNNEL cloudflared tunnel --no-autoupdate run &
  pids="$pids $!"
fi

echo "Composa is starting on port $PORT"
# Exit (so Homedroid restarts the app) as soon as any of the three stops.
while for p in $pids; do kill -0 "$p" 2>/dev/null || exit 1; done; do sleep 5; done
