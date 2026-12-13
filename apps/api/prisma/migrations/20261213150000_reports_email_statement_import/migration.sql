-- AlterTable
ALTER TABLE `bank_statement_lines` ADD COLUMN `import_hash` CHAR(64) NULL;

-- AlterTable
ALTER TABLE `notifications` ADD COLUMN `email_error` VARCHAR(300) NULL,
    ADD COLUMN `email_status` VARCHAR(10) NULL,
    ADD COLUMN `emailed_at` DATETIME(3) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `statement_lines_import_key` ON `bank_statement_lines`(`bank_account_id`, `import_hash`);

-- CreateIndex
CREATE INDEX `notifications_email_status_created_at_idx` ON `notifications`(`email_status`, `created_at`);

-- Notifications raised before email existed are never emailed retroactively.
UPDATE `notifications` SET `email_status` = 'SKIPPED' WHERE `email_status` IS NULL;

ALTER TABLE `notifications`
  ADD CONSTRAINT `notifications_email_status_chk` CHECK (`email_status` IS NULL OR `email_status` IN ('SKIPPED', 'SENDING', 'SENT', 'FAILED'));
