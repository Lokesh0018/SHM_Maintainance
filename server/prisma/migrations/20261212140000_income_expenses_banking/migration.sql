-- CreateTable
CREATE TABLE `clients` (
    `id` CHAR(36) NOT NULL,
    `name` VARCHAR(160) NOT NULL,
    `client_type` ENUM('BUSINESS', 'INDIVIDUAL', 'INSTITUTION', 'GOVERNMENT') NOT NULL DEFAULT 'BUSINESS',
    `contact_name` VARCHAR(120) NULL,
    `email` VARCHAR(254) NULL,
    `phone` VARCHAR(30) NULL,
    `gstin` CHAR(15) NULL,
    `pan` CHAR(10) NULL,
    `address_line1` VARCHAR(200) NULL,
    `address_line2` VARCHAR(200) NULL,
    `city` VARCHAR(100) NULL,
    `state` VARCHAR(100) NULL,
    `state_code` CHAR(2) NULL,
    `postal_code` CHAR(6) NULL,
    `notes` TEXT NULL,
    `status` ENUM('ACTIVE', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
    `archived_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `clients_name_idx`(`name`),
    INDEX `clients_status_name_idx`(`status`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `vendors` (
    `id` CHAR(36) NOT NULL,
    `name` VARCHAR(160) NOT NULL,
    `contact_name` VARCHAR(120) NULL,
    `email` VARCHAR(254) NULL,
    `phone` VARCHAR(30) NULL,
    `gstin` CHAR(15) NULL,
    `pan` CHAR(10) NULL,
    `address_line1` VARCHAR(200) NULL,
    `address_line2` VARCHAR(200) NULL,
    `city` VARCHAR(100) NULL,
    `state` VARCHAR(100) NULL,
    `state_code` CHAR(2) NULL,
    `postal_code` CHAR(6) NULL,
    `notes` TEXT NULL,
    `status` ENUM('ACTIVE', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
    `archived_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `vendors_name_idx`(`name`),
    INDEX `vendors_status_name_idx`(`status`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bank_accounts` (
    `id` CHAR(36) NOT NULL,
    `account_id` CHAR(36) NOT NULL,
    `kind` ENUM('BANK', 'CASH') NOT NULL,
    `bank_name` VARCHAR(120) NULL,
    `account_number_last4` CHAR(4) NULL,
    `ifsc` CHAR(11) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `bank_accounts_account_id_key`(`account_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fund_transfers` (
    `id` CHAR(36) NOT NULL,
    `transfer_number` VARCHAR(20) NOT NULL,
    `transfer_date` DATE NOT NULL,
    `from_bank_account_id` CHAR(36) NOT NULL,
    `to_bank_account_id` CHAR(36) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `reference` VARCHAR(100) NULL,
    `notes` VARCHAR(500) NULL,
    `status` ENUM('POSTED', 'VOID') NOT NULL DEFAULT 'POSTED',
    `journal_entry_id` CHAR(36) NOT NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `fund_transfers_transfer_number_key`(`transfer_number`),
    INDEX `fund_transfers_transfer_date_idx`(`transfer_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bank_statement_lines` (
    `id` CHAR(36) NOT NULL,
    `bank_account_id` CHAR(36) NOT NULL,
    `txn_date` DATE NOT NULL,
    `description` VARCHAR(255) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `reference` VARCHAR(100) NULL,
    `matched_line_id` CHAR(36) NULL,
    `matched_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `bank_statement_lines_matched_line_id_key`(`matched_line_id`),
    INDEX `bank_statement_lines_bank_account_id_txn_date_idx`(`bank_account_id`, `txn_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invoices` (
    `id` CHAR(36) NOT NULL,
    `invoice_number` VARCHAR(20) NULL,
    `client_id` CHAR(36) NOT NULL,
    `issue_date` DATE NOT NULL,
    `due_date` DATE NOT NULL,
    `status` ENUM('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID') NOT NULL DEFAULT 'DRAFT',
    `subtotal` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `discount_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `taxable_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `cgst_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `sgst_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `igst_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `tax_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `amount_paid` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `notes` TEXT NULL,
    `terms` TEXT NULL,
    `source_type` VARCHAR(50) NULL,
    `source_id` VARCHAR(64) NULL,
    `journal_entry_id` CHAR(36) NULL,
    `void_journal_entry_id` CHAR(36) NULL,
    `created_by_id` CHAR(36) NULL,
    `issued_at` DATETIME(3) NULL,
    `voided_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `invoices_invoice_number_key`(`invoice_number`),
    INDEX `invoices_client_id_status_idx`(`client_id`, `status`),
    INDEX `invoices_status_due_date_idx`(`status`, `due_date`),
    INDEX `invoices_issue_date_idx`(`issue_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invoice_lines` (
    `id` CHAR(36) NOT NULL,
    `invoice_id` CHAR(36) NOT NULL,
    `line_no` SMALLINT NOT NULL,
    `description` VARCHAR(500) NOT NULL,
    `vertical_id` CHAR(36) NOT NULL,
    `quantity` DECIMAL(12, 3) NOT NULL,
    `unit_price` DECIMAL(15, 2) NOT NULL,
    `gross` DECIMAL(15, 2) NOT NULL,
    `discount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `taxable` DECIMAL(15, 2) NOT NULL,
    `tax_type` ENUM('NONE', 'IGST', 'CGST_SGST') NOT NULL DEFAULT 'NONE',
    `tax_rate` DECIMAL(7, 4) NOT NULL DEFAULT 0,
    `cgst` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `sgst` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `igst` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `tax` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `total` DECIMAL(15, 2) NOT NULL,

    INDEX `invoice_lines_vertical_id_idx`(`vertical_id`),
    UNIQUE INDEX `invoice_lines_invoice_id_line_no_key`(`invoice_id`, `line_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `vendor_bills` (
    `id` CHAR(36) NOT NULL,
    `bill_number` VARCHAR(20) NULL,
    `vendor_id` CHAR(36) NOT NULL,
    `vendor_bill_number` VARCHAR(50) NOT NULL,
    `bill_date` DATE NOT NULL,
    `due_date` DATE NOT NULL,
    `status` ENUM('DRAFT', 'OPEN', 'PARTIALLY_PAID', 'PAID', 'VOID') NOT NULL DEFAULT 'DRAFT',
    `subtotal` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `discount_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `taxable_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `cgst_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `sgst_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `igst_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `tax_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `amount_paid` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `notes` TEXT NULL,
    `journal_entry_id` CHAR(36) NULL,
    `void_journal_entry_id` CHAR(36) NULL,
    `created_by_id` CHAR(36) NULL,
    `posted_at` DATETIME(3) NULL,
    `voided_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `vendor_bills_bill_number_key`(`bill_number`),
    INDEX `vendor_bills_status_due_date_idx`(`status`, `due_date`),
    INDEX `vendor_bills_bill_date_idx`(`bill_date`),
    UNIQUE INDEX `vendor_bills_vendor_number_key`(`vendor_id`, `vendor_bill_number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `vendor_bill_lines` (
    `id` CHAR(36) NOT NULL,
    `bill_id` CHAR(36) NOT NULL,
    `line_no` SMALLINT NOT NULL,
    `description` VARCHAR(500) NOT NULL,
    `account_id` CHAR(36) NOT NULL,
    `quantity` DECIMAL(12, 3) NOT NULL,
    `unit_price` DECIMAL(15, 2) NOT NULL,
    `gross` DECIMAL(15, 2) NOT NULL,
    `discount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `taxable` DECIMAL(15, 2) NOT NULL,
    `tax_type` ENUM('NONE', 'IGST', 'CGST_SGST') NOT NULL DEFAULT 'NONE',
    `tax_rate` DECIMAL(7, 4) NOT NULL DEFAULT 0,
    `cgst` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `sgst` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `igst` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `tax` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `total` DECIMAL(15, 2) NOT NULL,

    INDEX `vendor_bill_lines_account_id_idx`(`account_id`),
    UNIQUE INDEX `vendor_bill_lines_bill_id_line_no_key`(`bill_id`, `line_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payments` (
    `id` CHAR(36) NOT NULL,
    `payment_number` VARCHAR(20) NOT NULL,
    `direction` ENUM('RECEIPT', 'DISBURSEMENT') NOT NULL,
    `client_id` CHAR(36) NULL,
    `vendor_id` CHAR(36) NULL,
    `payment_date` DATE NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `bank_account_id` CHAR(36) NOT NULL,
    `method` ENUM('BANK_TRANSFER', 'UPI', 'CASH', 'CHEQUE', 'CARD', 'OTHER') NOT NULL,
    `reference` VARCHAR(100) NULL,
    `notes` TEXT NULL,
    `status` ENUM('POSTED', 'VOID') NOT NULL DEFAULT 'POSTED',
    `journal_entry_id` CHAR(36) NOT NULL,
    `voided_at` DATETIME(3) NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `payments_payment_number_key`(`payment_number`),
    INDEX `payments_direction_payment_date_idx`(`direction`, `payment_date`),
    INDEX `payments_client_id_idx`(`client_id`),
    INDEX `payments_vendor_id_idx`(`vendor_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payment_allocations` (
    `id` CHAR(36) NOT NULL,
    `payment_id` CHAR(36) NOT NULL,
    `invoice_id` CHAR(36) NULL,
    `vendor_bill_id` CHAR(36) NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `allocation_date` DATE NOT NULL,
    `journal_entry_id` CHAR(36) NULL,
    `voided_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `payment_allocations_payment_id_idx`(`payment_id`),
    INDEX `payment_allocations_invoice_id_idx`(`invoice_id`),
    INDEX `payment_allocations_vendor_bill_id_idx`(`vendor_bill_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `bank_accounts` ADD CONSTRAINT `bank_accounts_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `fund_transfers` ADD CONSTRAINT `fund_transfers_from_bank_account_id_fkey` FOREIGN KEY (`from_bank_account_id`) REFERENCES `bank_accounts`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `fund_transfers` ADD CONSTRAINT `fund_transfers_to_bank_account_id_fkey` FOREIGN KEY (`to_bank_account_id`) REFERENCES `bank_accounts`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `fund_transfers` ADD CONSTRAINT `fund_transfers_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `bank_statement_lines` ADD CONSTRAINT `bank_statement_lines_bank_account_id_fkey` FOREIGN KEY (`bank_account_id`) REFERENCES `bank_accounts`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `bank_statement_lines` ADD CONSTRAINT `bank_statement_lines_matched_line_id_fkey` FOREIGN KEY (`matched_line_id`) REFERENCES `journal_lines`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_client_id_fkey` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `invoice_lines` ADD CONSTRAINT `invoice_lines_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `invoice_lines` ADD CONSTRAINT `invoice_lines_vertical_id_fkey` FOREIGN KEY (`vertical_id`) REFERENCES `business_verticals`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `vendor_bills` ADD CONSTRAINT `vendor_bills_vendor_id_fkey` FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `vendor_bills` ADD CONSTRAINT `vendor_bills_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `vendor_bill_lines` ADD CONSTRAINT `vendor_bill_lines_bill_id_fkey` FOREIGN KEY (`bill_id`) REFERENCES `vendor_bills`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `vendor_bill_lines` ADD CONSTRAINT `vendor_bill_lines_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_client_id_fkey` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_vendor_id_fkey` FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_bank_account_id_fkey` FOREIGN KEY (`bank_account_id`) REFERENCES `bank_accounts`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `payment_allocations` ADD CONSTRAINT `payment_allocations_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `payment_allocations` ADD CONSTRAINT `payment_allocations_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `payment_allocations` ADD CONSTRAINT `payment_allocations_vendor_bill_id_fkey` FOREIGN KEY (`vendor_bill_id`) REFERENCES `vendor_bills`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

