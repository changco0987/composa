#!/bin/sh
# Daily database backups for the Homedroid deploy; started in the background by start.sh.
#   backup.sh        dump now, then every BACKUP_INTERVAL seconds (default one day)
#   backup.sh once   dump once and exit (exit status 1 if the dump failed)
# Keeps the newest BACKUP_KEEP dumps (default 14) in $DATA/backups. If BACKUP_REMOTE is set (an rclone
# destination such as r2:composa-backups) and rclone is installed, each new dump is also copied there.
set -u
DATA=${COMPOSA_DATA:-/var/lib/composa}
DIR=$DATA/backups
KEEP=${BACKUP_KEEP:-14}
: "${MYSQL_PASSWORD:?set MYSQL_PASSWORD}"
mkdir -p "$DIR" && chmod 700 "$DIR"

# The password goes in through a private options file, not argv, so it doesn't show in the process list.
CNF=$DIR/.client.cnf
umask 077
printf '[client]\nhost=%s\nport=%s\nuser=%s\npassword=%s\n' "${BACKUP_DB_HOST:-127.0.0.1}" "${BACKUP_DB_PORT:-3306}" "${BACKUP_DB_USER:-composa}" "$MYSQL_PASSWORD" > "$CNF"

backup() {
  name=composa-$(date +%Y-%m-%d-%H%M).sql.gz
  # Dump to a temporary file first: a failed dump must not leave a valid-looking empty archive.
  if ! mariadb-dump --defaults-extra-file="$CNF" --single-transaction --quick "${BACKUP_DB:-composa}" > "$DIR/.dump.sql"; then
    rm -f "$DIR/.dump.sql"; echo "backup: mariadb-dump failed" >&2; return 1
  fi
  gzip -c "$DIR/.dump.sql" > "$DIR/.$name" && mv "$DIR/.$name" "$DIR/$name" && rm -f "$DIR/.dump.sql" \
    || { rm -f "$DIR/.dump.sql" "$DIR/.$name"; echo "backup: writing $name failed" >&2; return 1; }
  ls -1t "$DIR"/composa-*.sql.gz | tail -n +$((KEEP + 1)) | xargs -r rm -f
  echo "backup: wrote $DIR/$name ($(wc -c < "$DIR/$name") bytes)"
  if [ -n "${BACKUP_REMOTE:-}" ]; then
    if command -v rclone >/dev/null; then
      # The dump holds password and API-key hashes: say so loudly if the remote doesn't encrypt (an rclone "crypt" remote).
      rclone listremotes --long 2>/dev/null | grep -q "^${BACKUP_REMOTE%%:*}:[[:space:]]*crypt" \
        || echo "backup: WARNING: $BACKUP_REMOTE is not an rclone crypt remote, so the copy off the phone is unencrypted" >&2
      rclone copyto "$DIR/$name" "${BACKUP_REMOTE%/}/$name" || echo "backup: upload to $BACKUP_REMOTE failed" >&2
    else
      echo "backup: BACKUP_REMOTE is set but rclone is missing (redeploy to install it)" >&2
    fi
  fi
}

[ "${1:-}" = once ] && { backup; exit; }
sleep "${BACKUP_FIRST_DELAY:-60}" # let MariaDB and the API finish starting
while :; do backup; sleep "${BACKUP_INTERVAL:-86400}"; done
