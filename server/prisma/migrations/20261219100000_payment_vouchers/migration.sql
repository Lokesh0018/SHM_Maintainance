-- Payment vouchers (PV): printable records of money paid out, shared with the payee as a PDF.
-- IF NOT EXISTS with inline foreign keys: on shared hosting the API creates this same table at
-- start-up (src/modules/vouchers/voucher-table.ts), so this migration must be a no-op there.
CREATE TABLE IF NOT EXISTS `payment_vouchers` (
    `id` CHAR(36) NOT NULL,
    `voucher_number` VARCHAR(32) NOT NULL,
    `voucher_date` DATE NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `amount_in_words` VARCHAR(400) NOT NULL,
    `paid_to` VARCHAR(160) NOT NULL,
    `client_id` CHAR(36) NULL,
    `whatsapp_number` VARCHAR(20) NULL,
    `on_account_of` VARCHAR(500) NOT NULL,
    `prepared_by` VARCHAR(120) NOT NULL,
    `received_by` VARCHAR(120) NULL,
    `share_token` CHAR(32) NOT NULL,
    `created_by_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `payment_vouchers_voucher_number_key`(`voucher_number`),
    UNIQUE INDEX `payment_vouchers_share_token_key`(`share_token`),
    INDEX `payment_vouchers_voucher_date_idx`(`voucher_date`),
    INDEX `payment_vouchers_paid_to_idx`(`paid_to`),
    PRIMARY KEY (`id`),
    CONSTRAINT `payment_vouchers_client_id_fkey` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `payment_vouchers_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
