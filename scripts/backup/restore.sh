#!/usr/bin/env bash
# BusinessOS restore: verifies checksums, then loads a backup into TARGET_DB (which must be empty or
# disposable) and, optionally, attachments into a directory.
#
# Usage: restore.sh <backup-folder> <target-db> [attachments-target-dir]
# Refuses to restore over the database named in PROTECTED_DB (production) unless ALLOW_PROTECTED=yes.
# Environment: API_ENV_FILE (credentials via DATABASE_URL), MYSQL (mysql binary), PROTECTED_DB,
# RESTORE_EXISTING=yes to load into an existing empty database instead of recreating it.
set -euo pipefail
umask 077
[ $# -ge 2 ] || { echo "Usage: $0 <backup-folder> <target-db> [attachments-dir]" >&2; exit 2; }
SRC=$1; TARGET=$2; ATT_TARGET=${3:-}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
API_ENV_FILE=${API_ENV_FILE:-$ROOT/apps/api/.env}
MYSQL=${MYSQL:-mysql}
if [ -n "${PROTECTED_DB:-}" ] && [ "$TARGET" = "$PROTECTED_DB" ] && [ "${ALLOW_PROTECTED:-}" != "yes" ]; then
  echo "Refusing to restore over $TARGET (PROTECTED_DB). Set ALLOW_PROTECTED=yes after stopping the app." >&2
  exit 3
fi
[[ "$TARGET" =~ ^[A-Za-z0-9_]+$ ]] || { echo "Invalid database name" >&2; exit 2; }

( cd "$SRC" && sha256sum -c SHA256SUMS )

# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"
# A variable, not process substitution: shared-hosting cron has no /dev/fd.
DB_LINES=$(read_db_url)
mapfile -t DB <<<"$DB_LINES"
CNF=$(mktemp); trap 'rm -f "$CNF"' EXIT
chmod 600 "$CNF"
printf '[client]\nuser=%s\npassword=%s\nhost=%s\nport=%s\n' "${DB[2]}" "${DB[3]}" "${DB[0]}" "${DB[1]}" > "$CNF"

if [ "${RESTORE_EXISTING:-}" = "yes" ]; then
  # Shared hosting: the database user cannot create databases, so restore into an existing one
  # (created in hPanel), which must be empty.
  TABLES=$("$MYSQL" --defaults-extra-file="$CNF" -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$TARGET'")
  [ "$TABLES" = "0" ] || { echo "$TARGET is not empty ($TABLES tables). Restore into an empty database." >&2; exit 3; }
else
  echo "Recreating $TARGET ..."
  # The dump carries each table's own character set and collation; this is only the database default.
  "$MYSQL" --defaults-extra-file="$CNF" -e "DROP DATABASE IF EXISTS \`$TARGET\`; CREATE DATABASE \`$TARGET\` CHARACTER SET utf8mb4;"
fi
echo "Loading data ..."
gunzip -c "$SRC/database.sql.gz" | "$MYSQL" --defaults-extra-file="$CNF" --default-character-set=utf8mb4 "$TARGET"

if [ -n "$ATT_TARGET" ] && [ -f "$SRC/attachments.tar.gz" ]; then
  mkdir -p "$ATT_TARGET"
  tar --force-local -xzf "$SRC/attachments.tar.gz" -C "$ATT_TARGET"
  echo "Attachments restored to $ATT_TARGET"
fi
echo "Restored into $TARGET. Next: run 'pnpm --filter @businessos/api integrity' against it."
