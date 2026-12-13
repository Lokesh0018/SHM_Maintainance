# BusinessOS deployment guide

Target: a single Ubuntu 24.04 VPS (D13) running MySQL 8.0, Node.js 24, Nginx and systemd. Templates are in [`deploy/`](../deploy). Replace `businessos.example.com` with the real domain.

> **Before live payments:** the owner signs off the Razorpay test-mode run (Phase 5) and sets `RAZORPAY_LIVE_APPROVED=true` with live keys. Until then `RAZORPAY_MODE=test`.

## 1. Server preparation

```bash
sudo apt update && sudo apt install -y nginx mysql-server certbot python3-certbot-nginx git
# Node.js 24 (NodeSource) and pnpm
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash - && sudo apt install -y nodejs
sudo corepack enable
sudo useradd --system --home /opt/businessos --shell /usr/sbin/nologin businessos
sudo mkdir -p /opt/businessos /var/lib/businessos/{attachments,backups} /etc/businessos
sudo chown -R businessos:businessos /opt/businessos /var/lib/businessos
sudo chmod 750 /var/lib/businessos /var/lib/businessos/*
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable   # MySQL stays on localhost
```

Set the server time zone to UTC (`timedatectl set-timezone UTC`); the app converts to IST itself.

## 2. Database

Three MySQL users, each with only what it needs (SECURITY.md §3.10). Generate each password with `openssl rand -base64 24`.

```sql
-- as MySQL root
CREATE DATABASE businessos CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
-- Runtime (API, worker, integrity and recovery commands): rows only
CREATE USER 'businessos_app'@'127.0.0.1' IDENTIFIED BY '<generated-1>';
GRANT SELECT, INSERT, UPDATE, DELETE ON businessos.* TO 'businessos_app'@'127.0.0.1';
-- Migrations (used only during a release)
CREATE USER 'businessos_migrate'@'127.0.0.1' IDENTIFIED BY '<generated-2>';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX, REFERENCES, TRIGGER,
      CREATE VIEW, SHOW VIEW ON businessos.* TO 'businessos_migrate'@'127.0.0.1';
-- Backups (read-only, consistent snapshot)
CREATE USER 'businessos_backup'@'127.0.0.1' IDENTIFIED BY '<generated-3>';
GRANT SELECT, SHOW VIEW, TRIGGER, EVENT, LOCK TABLES ON businessos.* TO 'businessos_backup'@'127.0.0.1';
```

These grants were verified on MySQL 8.0.43 (2026-12-13): migrations and seed as the migrate user; the full integration suite (108 tests), integrity checks and recovery as the rows-only app user; a complete backup (with all triggers) as the backup user; and the app user is refused any schema change, including dropping a trigger.

The database triggers that protect posted entries are owned by `businessos_migrate`; never drop that user, or the triggers stop working. Restores (RUNBOOKS R4) run with the migrate user.

Recommended `/etc/mysql/mysql.conf.d/businessos.cnf`:

```ini
[mysqld]
bind-address = 127.0.0.1
transaction_isolation = READ-COMMITTED
innodb_buffer_pool_size = 1G        # ~50–60% of RAM on a dedicated 2 GB VPS
binlog_expire_logs_seconds = 604800 # 7 days of binary logs for point-in-time recovery
log_bin_trust_function_creators = 1 # migrations create triggers without SUPER (else error 1419)
sql_mode = STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION
```

## 3. Configuration

```bash
sudo cp deploy/api.env.example /etc/businessos/api.env
sudo chown root:businessos /etc/businessos/api.env && sudo chmod 640 /etc/businessos/api.env
sudoedit /etc/businessos/api.env
```

`DATABASE_URL` uses `businessos_app`. The other two URLs go in separate root-only files (mode 0600), so neither the app nor the backup job can see the migration password:

```bash
# /etc/businessos/admin.env — used only by an operator during releases and restores
MIGRATE_DATABASE_URL=mysql://businessos_migrate:<generated-2>@127.0.0.1:3306/businessos
PROTECTED_DB=businessos   # restore.sh refuses to overwrite it without ALLOW_PROTECTED=yes
# /etc/businessos/backup.env — read by the backup service
BACKUP_DATABASE_URL=mysql://businessos_backup:<generated-3>@127.0.0.1:3306/businessos
BACKUP_UPLOAD_CMD=
```

Generate `CSRF_SECRET` (`openssl rand -base64 48`) and `DATA_ENCRYPTION_KEY` (`openssl rand -base64 32`). **Store the encryption key in the password manager as well**: encrypted fields (credential references, TOTP secrets) cannot be read without it, and it is deliberately not in the backups.

The API refuses to start in production without HTTPS `APP_ORIGIN`, the secrets, and Razorpay live sign-off when `RAZORPAY_MODE=live`.

## 4. Release

Releases live in `/opt/businessos/releases/<timestamp>`, with `/opt/businessos/current` a symlink, so a rollback is a symlink switch.

```bash
sudo -u businessos bash -c '
  set -e
  R=/opt/businessos/releases/$(date -u +%Y%m%dT%H%M%SZ)
  git clone --depth 1 https://github.com/Lokesh0018/SHM_Maintainance.git "$R"
  cd "$R"
  pnpm install --frozen-lockfile
  pnpm build
  ln -sfn /etc/businessos/api.env apps/api/.env
'
```

Then, in order:

1. **Back up** (`sudo systemctl start businessos-backup.service`) — always before migrating.
2. **Migrate** with the migrate user: `cd $R/apps/api && sudo bash -c 'set -a; . /etc/businessos/admin.env; DATABASE_URL=$MIGRATE_DATABASE_URL npx prisma migrate deploy'`.
3. **First install only — seed** (as the migrate user, same way as step 2): set `BOOTSTRAP_ADMIN_EMAIL/NAME/PASSWORD` temporarily, run `npx prisma db seed`, then delete `BOOTSTRAP_ADMIN_PASSWORD` from the env file. The admin must change the password and set up two-factor at first sign-in.
4. **Switch:** `sudo ln -sfn $R /opt/businessos/current && sudo systemctl restart businessos-api businessos-worker`.
5. **Verify:** section 7.

Migrations are forward-only and additive by design; a rollback to the previous release works against the migrated schema. If a migration itself must be undone, restore the pre-migration backup (runbook R4).

## 5. Services

```bash
sudo cp deploy/systemd/*.service deploy/systemd/*.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now businessos-api businessos-worker businessos-backup.timer
```

Run exactly **one** worker. Job claims are database-locked, so a second worker is safe but pointless.

## 6. Nginx and TLS

```bash
sudo cp deploy/nginx/businessos.conf /etc/nginx/sites-available/businessos
sudo ln -s /etc/nginx/sites-available/businessos /etc/nginx/sites-enabled/
sudo certbot certonly --webroot -w /var/www/certbot -d businessos.example.com   # or certbot --nginx
sudo nginx -t && sudo systemctl reload nginx
```

`TRUST_PROXY_HOPS=1` matches this single Nginx hop; Nginx overwrites `X-Forwarded-For` so clients cannot spoof their address (rate limits and lockouts depend on it). Certbot's timer renews certificates automatically.

**Razorpay webhook URL:** `https://businessos.example.com/api/v1/webhooks/razorpay`, events `subscription.*`, `payment.*`, `invoice.*`; secret = `RAZORPAY_WEBHOOK_SECRET`.

## 7. Post-deploy verification

| Check                                                                                                       | Expected                                                      |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `curl -s https://<domain>/api/v1/health`                                                                    | `{"data":{"status":"ok"}}`                                    |
| `curl -s https://<domain>/api/v1/ready`                                                                     | 200 (database reachable)                                      |
| `curl -sI https://<domain>/`                                                                                | 200, `strict-transport-security`, no `x-powered-by`           |
| `systemctl status businessos-api businessos-worker`                                                         | active (running)                                              |
| Sign in → Background jobs                                                                                   | each scheduled job has a recent successful run (worker cycle) |
| `cd apps/api && npx tsx --conditions=@businessos/source src/scripts/integrity-cli.ts` (or `pnpm integrity`) | all checks OK                                                 |
| `systemctl list-timers businessos-backup.timer`                                                             | next run scheduled                                            |

## 8. Monitoring and alerting

- **Uptime:** an external monitor (e.g. UptimeRobot / Better Stack free tier) on `/api/v1/ready` every 1–5 minutes, alerting the owner by email/SMS.
- **Process health:** systemd restarts crashed processes (`Restart=always`); `journalctl -u businessos-api -u businessos-worker --since today`.
- **Logs:** structured JSON (pino) with request IDs; passwords, cookies, tokens and secrets are redacted. journald retention: set `SystemMaxUse=1G` in `/etc/systemd/journald.conf`.
- **Business alerts:** in-app notifications plus email digest (Settings → Email) for renewals, failed Razorpay charges, dead webhook events, failed jobs and **financial integrity failures** (daily `system.integrity` job).
- **Backups:** `journalctl -u businessos-backup` — a failed backup exits non-zero and shows as a failed unit (`systemctl --failed`). Point the uptime monitor's heartbeat, if available, at the end of `BACKUP_UPLOAD_CMD`.
- **Disk:** alert above 80% (`/var/lib/businessos`, `/var/lib/mysql`).

## 9. Backups (D14)

`scripts/backup/backup.sh` runs nightly: a consistent `mysqldump --single-transaction` (with triggers), an attachments archive, SHA-256 checksums and a manifest; local copies older than `RETENTION_DAYS` are removed. Set `BACKUP_UPLOAD_CMD` in `/etc/businessos/backup.env` (next to `BACKUP_DATABASE_URL`) to copy each backup off the server, for example:

```bash
BACKUP_UPLOAD_CMD="rclone copy --immutable"   # receives the backup folder as $1; add the remote, e.g. a wrapper script
```

Off-site retention suggestion: 30 daily, 12 monthly, 7 yearly (books of account are kept for 8 years under the Companies Act). Confirm with the accountant.

Restore and the quarterly restore drill: [RUNBOOKS.md](RUNBOOKS.md) R4–R5.
