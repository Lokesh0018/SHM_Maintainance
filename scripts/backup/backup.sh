#!/usr/bin/env bash
# BusinessOS backup: consistent MySQL dump (InnoDB snapshot, triggers included) + private attachments,
# with SHA-256 checksums and retention. Credentials go through a 0600 options file, never argv/logs.
#
# Environment (defaults suit the API's .env):
#   API_ENV_FILE     path to the API .env holding DATABASE_URL       (default apps/api/.env)
#   BACKUP_DATABASE_URL optional read-only backup user; else DATABASE_URL is used
#   BACKUP_DIR       where backups are written                       (default ./backups)
#   ATTACHMENTS_DIR  private attachment storage to archive           (default apps/api/storage/attachments)
#   RETENTION_DAYS   delete local backups older than this            (default 14)
#   MYSQLDUMP        mysqldump binary                                (default: on PATH)
#   BACKUP_UPLOAD_CMD optional command run with the backup folder as $1 (off-site copy, D14)
set -euo pipefail
umask 077
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
API_ENV_FILE=${API_ENV_FILE:-$ROOT/apps/api/.env}
BACKUP_DIR=${BACKUP_DIR:-$ROOT/backups}
ATTACHMENTS_DIR=${ATTACHMENTS_DIR:-$ROOT/apps/api/storage/attachments}
RETENTION_DAYS=${RETENTION_DAYS:-14}
MYSQLDUMP=${MYSQLDUMP:-mysqldump}

# Parse DATABASE_URL without printing it.
read_url() {
  node --env-file="$API_ENV_FILE" -e '
    const u = new URL(process.env.BACKUP_DATABASE_URL || process.env.DATABASE_URL);
    const out = [u.hostname, u.port || "3306", decodeURIComponent(u.username),
                 decodeURIComponent(u.password), u.pathname.slice(1)];
    process.stdout.write(out.join("\n"));'
}
mapfile -t DB < <(read_url)
DB_HOST=${DB[0]}; DB_PORT=${DB[1]}; DB_USER=${DB[2]}; DB_PASS=${DB[3]}; DB_NAME=${DB[4]}

STAMP=$(date -u +%Y%m%dT%H%M%SZ)
OUT="$BACKUP_DIR/$DB_NAME-$STAMP"
mkdir -p "$OUT"
CNF=$(mktemp); trap 'rm -f "$CNF"' EXIT
chmod 600 "$CNF"
printf '[client]\nuser=%s\npassword=%s\nhost=%s\nport=%s\n' "$DB_USER" "$DB_PASS" "$DB_HOST" "$DB_PORT" > "$CNF"

echo "Dumping $DB_NAME ..."
"$MYSQLDUMP" --defaults-extra-file="$CNF" --single-transaction --quick --routines --triggers --events \
  --set-gtid-purged=OFF --no-tablespaces --default-character-set=utf8mb4 "$DB_NAME" | gzip -9 > "$OUT/database.sql.gz"

if [ -d "$ATTACHMENTS_DIR" ]; then
  echo "Archiving attachments ..."
  tar --force-local -czf "$OUT/attachments.tar.gz" -C "$ATTACHMENTS_DIR" .
fi

( cd "$OUT" && sha256sum ./*.gz > SHA256SUMS )
printf 'database=%s\ncreated_utc=%s\n' "$DB_NAME" "$STAMP" > "$OUT/MANIFEST"
echo "Backup written to $OUT"

if [ -n "${BACKUP_UPLOAD_CMD:-}" ]; then
  echo "Uploading off-site ..."
  $BACKUP_UPLOAD_CMD "$OUT"
fi

# Retention: remove local backup folders older than RETENTION_DAYS.
find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name "$DB_NAME-*" -mtime "+$RETENTION_DAYS" -exec rm -rf {} +
