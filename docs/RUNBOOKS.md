# BusinessOS runbooks

Each runbook states the symptom, the first safe step, and how to confirm the fix. Commands assume the layout in [DEPLOYMENT.md](DEPLOYMENT.md). **Never edit ledger rows by hand**: posted entries are immutable by design (database triggers) and corrections are always reversing entries made in the app.

| #   | Runbook                                    |
| --- | ------------------------------------------ |
| R1  | Site down or slow                          |
| R2  | Razorpay webhooks failing or dead events   |
| R3  | Financial integrity check failed           |
| R4  | Restore from backup                        |
| R5  | Quarterly restore drill                    |
| R6  | Release and rollback                       |
| R7  | Suspected account compromise / secret leak |
| R8  | Locked-out administrator                   |
| R9  | Email alerts not arriving                  |
| R10 | Background job failing                     |

## R1. Site down or slow

1. `curl -s https://<domain>/api/v1/health` — if this fails, the API process is down: `systemctl status businessos-api`, `journalctl -u businessos-api -n 200`.
2. `curl -s https://<domain>/api/v1/ready` returns 503 → database unreachable: `systemctl status mysql`, disk space (`df -h`), `journalctl -u mysql`.
3. 502 from Nginx with a healthy API → `nginx -t`, check the upstream port (4000).
4. Slow: `SHOW FULL PROCESSLIST;` for long queries; check `free -m` (MySQL buffer pool vs. RAM).
5. Confirm: both health URLs OK and a sign-in works.

## R2. Razorpay webhooks failing or dead events

Symptoms: a "dead webhook event" notification, or Razorpay dashboard shows failed deliveries.

1. Finance → Razorpay, webhook events: read the error on the failed/dead event.
2. Signature failures (401 in Nginx logs) → `RAZORPAY_WEBHOOK_SECRET` doesn't match the dashboard; fix the env file, restart the API. Razorpay retries deliveries itself.
3. Processing failures (event stored, processing error) → fix the cause, then **Retry** the event there. Processing is idempotent: a receipt is created once per captured payment no matter how often it is retried.
4. Never create a manual receipt for a payment that has a pending/dead event; retry the event instead, or the payment would be counted twice (the unique payment-id guard will reject the event later).
5. Confirm: event shows PROCESSED; the "Razorpay Clearing" integrity check is OK (Background jobs page).

## R3. Financial integrity check failed

Symptom: critical notification "Integrity check failed: …" (daily `system.integrity` job), or `npm run integrity -w @businessos/server` exits 1.

1. Do **not** change data. Open Background jobs → Financial integrity (or run `npm run integrity -w @businessos/server` on the server) and note the failing check and IDs.
2. Look up recent changes for those IDs in the audit log (Audit Logs).
3. Typical causes: a manual database edit, a restore of a partial backup, or a code defect. Freeze posting for affected modules (remove the posting permission from roles) until understood.
4. Fix via the app with a reversing entry approved by the accountant; if a defect, fix the code with a regression test first.
5. Confirm: all integrity checks OK.

## R4. Restore from backup

Use for data loss, corruption, or undoing a bad migration.

1. Announce downtime. `sudo systemctl stop businessos-worker businessos-api`.
2. Take a backup of the current (damaged) state first: `sudo systemctl start businessos-backup.service`.
3. Pick the backup folder (local `/var/lib/businessos/backups/…` or download from off-site) and verify: `cd <folder> && sha256sum -c SHA256SUMS`.
4. Restore into a **new** database and check it before touching production:
   ```bash
   # as root: CREATE DATABASE businessos_restore …; GRANT ALL ON businessos_restore.* TO 'businessos_migrate'@'127.0.0.1';
   sudo bash -c 'set -a; . /etc/businessos/admin.env; DATABASE_URL=$MIGRATE_DATABASE_URL      bash scripts/backup/restore.sh <folder> businessos_restore /var/lib/businessos/attachments_restore'
   DATABASE_URL=mysql://…/businessos_restore npm run integrity -w @businessos/server
   ```
5. When satisfied, either point `DATABASE_URL` at `businessos_restore` and swap the attachments directory, or restore over production the same way with target `businessos` and `PROTECTED_DB=businessos ALLOW_PROTECTED=yes`.
6. `npx prisma migrate status` must report up to date; if the backup predates a release, deploy the matching release (R6).
7. Start services, run section 7 of DEPLOYMENT.md, and re-enter any transactions made after the backup time (from bank statements / Razorpay dashboard). Razorpay events after the backup are re-fetched by the settlement job; webhook events can be re-sent from the Razorpay dashboard.

**On Hostinger shared hosting** (DEPLOYMENT.md §10):

1. In hPanel, stop the Node.js app.
2. Create a new, empty database.
3. Download the backup folder from `~/businessos-backups` with hPanel's File Manager.
4. Allow your IP under Remote MySQL. From your computer, with `DATABASE_URL` pointing at the new database's remote host, run:
   ```bash
   RESTORE_EXISTING=yes bash scripts/backup/restore.sh <folder> <new-database-name> <attachments-folder>
   ```
5. Run `npm run integrity -w @businessos/server` against the new database.
6. Change `DATABASE_URL` in the Node.js environment variables to the new database.
7. Upload the attachments to `~/businessos-data/attachments`.
8. Remove the Remote MySQL rule and start the app.

Hostinger's own account backups (hPanel → Backups) can also restore the whole database in one step.

**Point-in-time** (VPS only; shared hosting keeps no binary logs): with binary logs kept 7 days, replay to just before an incident with `mysqlbinlog --stop-datetime=… binlog.* | mysql …` after step 4. Do this only with a DBA or the developer.

## R5. Quarterly restore drill

Proves backups are usable. Record the date and results in IMPLEMENTATION_STATUS.md.

1. Restore the latest nightly backup into `businessos_drill` (R4 step 4).
2. Compare per-table row counts with production taken at the same time, and run `npm run integrity -w @businessos/server` against the drill database — all checks must be OK.
3. Open one attachment from the restored attachments directory.
4. Time the whole drill (target: under 30 minutes) and drop `businessos_drill`.

Last drill: 2026-12-13 (development): 81/81 tables, 7,488 rows identical, journal-line checksum identical, 36 triggers, migrations up to date, 13/13 integrity checks OK.

## R6. Release and rollback

Release: DEPLOYMENT.md §4 (backup → migrate → switch symlink → restart → verify).

Rollback (application only): `sudo ln -sfn /opt/businessos/releases/<previous> /opt/businessos/current && sudo systemctl restart businessos-api businessos-worker`. Migrations are additive, so the previous release runs against the newer schema. If the schema itself must go back, use R4 with the pre-release backup.

## R7. Suspected account compromise or secret leak

1. End all access at once from the server: run the recovery command (R8) with a new temporary password and `RECOVERY_RESET_2FA=yes`. Every session ends; the owner signs in, sets a new password and new two-factor. Then review the audit log (Audit Logs).
2. Rotate what may be exposed:
   - Database password: `ALTER USER`, update env, restart.
   - `CSRF_SECRET`: replace and restart (all users sign in again).
   - Razorpay keys / webhook secret: regenerate in the dashboard, update env, restart.
   - SMTP password: change at the provider.
   - `DATA_ENCRYPTION_KEY`: **do not simply replace** — encrypted fields need re-encryption with a new key version; involve the developer.
3. If the leak was through git, treat the secret as public even after removing it from history.
4. Confirm with the audit log that no unexpected postings, user or role changes occurred; run integrity checks.

## R8. Locked-out administrator

BusinessOS has one Super Admin by design (decision A12), so there is no other admin to reset the account. Recovery is done on the server.

- **Too many failed sign-ins:** the lockout clears by itself after `LOGIN_LOCKOUT_MINUTES` (default 15). Nothing to do.
- **Lost two-factor device:** sign in with a recovery code, then set up two-factor again in Settings → Security.
- **Lost device and all recovery codes, or forgotten password:** on the server, as the app user:

  ```bash
  cd /opt/businessos/current/server
  read -rs RECOVERY_TEMP_PASSWORD && export RECOVERY_TEMP_PASSWORD   # typed, not echoed or stored in history
  RECOVERY_EMAIL=owner@example.com RECOVERY_RESET_2FA=yes npm run recover-account -w @businessos/server
  unset RECOVERY_TEMP_PASSWORD
  ```

  Leave out `RECOVERY_TEMP_PASSWORD` to reset only two-factor, or `RECOVERY_RESET_2FA` to reset only the password. The command ends every session, forces a password change (and two-factor setup) at the next sign-in, and writes an `auth.account_recovered` audit record. It is never reachable over the web.

## R9. Email alerts not arriving

1. Settings → Email: is sending enabled and are recipients set? Use **Send test email**.
2. Failed digests show their error and can be retried there. Common causes: wrong SMTP credentials, port/TLS mismatch (587 + STARTTLS vs 465 + TLS), sender not verified with the provider (SPF/DKIM).
3. Each alert is emailed at most once; a failed digest marks its alerts FAILED, and retry sends them again.

## R10. Background job failing

1. Background jobs page shows the last error per job; "Run now" re-runs it safely (all jobs are idempotent).
2. Worker not running → `systemctl status businessos-worker`, `journalctl -u businessos-worker`.
3. A job failing repeatedly raises a notification; fix the cause (often an external API: Razorpay keys, SMTP) and run it again.
