# Shared helpers for backup.sh and restore.sh. Sourced, not run.
# Requires API_ENV_FILE. Reads the database URL without ever printing it.

# Parse DATABASE_URL without printing it. Node is used when available; shared hosting runs cron jobs
# without Node on PATH, so a plain-shell parser (which also percent-decodes) is the fallback.
url_from_env_file() {
  local key line
  for key in BACKUP_DATABASE_URL DATABASE_URL; do
    line=$(grep -E "^${key}=" "$API_ENV_FILE" | tail -n 1 || true)
    if [ -n "$line" ]; then
      line=${line#*=}; line=${line%\"}; line=${line#\"}; line=${line%\'}; line=${line#\'}
      printf '%s' "$line"; return
    fi
  done
}
pct_decode() { local s=${1//+/ } hex='\x'; printf '%b' "${s//%/$hex}"; }
read_db_url() {
  if command -v node >/dev/null 2>&1; then
    node --env-file="$API_ENV_FILE" -e '
      const u = new URL(process.env.BACKUP_DATABASE_URL || process.env.DATABASE_URL);
      const out = [u.hostname, u.port || "3306", decodeURIComponent(u.username),
                   decodeURIComponent(u.password), u.pathname.slice(1)];
      process.stdout.write(out.join("\n"));'
    return
  fi
  local url rest auth hostport
  url=${BACKUP_DATABASE_URL:-${DATABASE_URL:-$(url_from_env_file)}}
  [ -n "$url" ] || { echo "No DATABASE_URL in $API_ENV_FILE" >&2; exit 1; }
  rest=${url#mysql://}; auth=${rest%%@*}; rest=${rest#*@}
  hostport=${rest%%/*}; rest=${rest#*/}; rest=${rest%%\?*}
  local host=${hostport%%:*} port=3306
  [ "$hostport" = "$host" ] || port=${hostport#*:}
  printf '%s\n%s\n%s\n%s\n%s' "$host" "$port" \
    "$(pct_decode "${auth%%:*}")" "$(pct_decode "${auth#*:}")" "$(pct_decode "$rest")"
}
