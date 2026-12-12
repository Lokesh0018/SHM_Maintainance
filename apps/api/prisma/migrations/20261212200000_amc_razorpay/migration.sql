-- AlterTable
ALTER TABLE `bank_accounts` MODIFY `kind` ENUM('BANK', 'CASH', 'GATEWAY') NOT NULL;

-- CreateTable
CREATE TABLE `maintenance_plans` (
    `id` CHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `description` TEXT NULL,
    `interval` ENUM('MONTHLY', 'QUARTERLY', 'ANNUAL') NOT NULL,
    `price` DECIMAL(15, 2) NOT NULL,
    `tax_type` ENUM('NONE', 'IGST', 'CGST_SGST') NOT NULL DEFAULT 'NONE',
    `tax_rate` DECIMAL(7, 4) NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `maintenance_plans_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `maintenance_contracts` (
    `id` CHAR(36) NOT NULL,
    `contract_number` VARCHAR(20) NOT NULL,
    `client_id` CHAR(36) NOT NULL,
    `website_id` CHAR(36) NULL,
    `plan_id` CHAR(36) NOT NULL,
    `description` VARCHAR(300) NOT NULL,
    `interval` ENUM('MONTHLY', 'QUARTERLY', 'ANNUAL') NOT NULL,
    `agreed_price` DECIMAL(15, 2) NOT NULL,
    `tax_type` ENUM('NONE', 'IGST', 'CGST_SGST') NOT NULL DEFAULT 'NONE',
    `tax_rate` DECIMAL(7, 4) NOT NULL DEFAULT 0,
    `start_date` DATE NOT NULL,
    `end_date` DATE NULL,
    `auto_renew` BOOLEAN NOT NULL DEFAULT false,
    `billing_method` ENUM('MANUAL', 'RAZORPAY') NOT NULL DEFAULT 'MANUAL',
    `status` ENUM('ACTIVE', 'PAUSED', 'CANCELLED', 'EXPIRED') NOT NULL DEFAULT 'ACTIVE',
    `next_billing_date` DATE NULL,
    `notes` TEXT NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `maintenance_contracts_contract_number_key`(`contract_number`),
    INDEX `maintenance_contracts_client_id_idx`(`client_id`),
    INDEX `maintenance_contracts_status_next_billing_date_idx`(`status`, `next_billing_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `contract_events` (
    `id` CHAR(36) NOT NULL,
    `contract_id` CHAR(36) NOT NULL,
    `type` VARCHAR(60) NOT NULL,
    `detail` VARCHAR(500) NOT NULL,
    `source` VARCHAR(12) NOT NULL,
    `actor_user_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `contract_events_contract_id_created_at_idx`(`contract_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `subscriptions` (
    `id` CHAR(36) NOT NULL,
    `contract_id` CHAR(36) NOT NULL,
    `mode` VARCHAR(4) NOT NULL,
    `provider_subscription_id` VARCHAR(40) NOT NULL,
    `provider_plan_id` VARCHAR(40) NOT NULL,
    `provider_customer_id` VARCHAR(40) NULL,
    `status` ENUM('CREATED', 'AUTHENTICATED', 'ACTIVE', 'PENDING', 'HALTED', 'PAUSED', 'CANCELLED', 'COMPLETED', 'EXPIRED') NOT NULL DEFAULT 'CREATED',
    `status_at` DATETIME(3) NOT NULL,
    `cycle_amount` DECIMAL(15, 2) NOT NULL,
    `total_count` INTEGER NOT NULL,
    `paid_count` INTEGER NOT NULL DEFAULT 0,
    `remaining_count` INTEGER NULL,
    `current_start` DATETIME(3) NULL,
    `current_end` DATETIME(3) NULL,
    `charge_at` DATETIME(3) NULL,
    `auth_link` VARCHAR(255) NULL,
    `failed_payment_count` INTEGER NOT NULL DEFAULT 0,
    `last_failure_reason` VARCHAR(500) NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `subscriptions_provider_subscription_id_key`(`provider_subscription_id`),
    INDEX `subscriptions_contract_id_idx`(`contract_id`),
    INDEX `subscriptions_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `razorpay_plans` (
    `id` CHAR(36) NOT NULL,
    `mode` VARCHAR(4) NOT NULL,
    `provider_plan_id` VARCHAR(40) NOT NULL,
    `period` VARCHAR(12) NOT NULL,
    `period_interval` INTEGER NOT NULL,
    `amount_paise` INTEGER NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `item_name` VARCHAR(120) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `razorpay_plans_provider_plan_id_key`(`provider_plan_id`),
    UNIQUE INDEX `razorpay_plans_reuse_key`(`mode`, `period`, `period_interval`, `amount_paise`, `currency`, `item_name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `subscription_billing_cycles` (
    `id` CHAR(36) NOT NULL,
    `contract_id` CHAR(36) NOT NULL,
    `subscription_id` CHAR(36) NULL,
    `cycle_no` INTEGER NOT NULL,
    `period_start` DATE NOT NULL,
    `period_end` DATE NOT NULL,
    `source` VARCHAR(10) NOT NULL,
    `invoice_id` CHAR(36) NOT NULL,
    `provider_payment_id` VARCHAR(40) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `subscription_billing_cycles_invoice_id_key`(`invoice_id`),
    UNIQUE INDEX `subscription_billing_cycles_provider_payment_id_key`(`provider_payment_id`),
    UNIQUE INDEX `billing_cycles_contract_period_key`(`contract_id`, `period_start`),
    UNIQUE INDEX `billing_cycles_contract_no_key`(`contract_id`, `cycle_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `razorpay_events` (
    `id` CHAR(36) NOT NULL,
    `event_id` VARCHAR(64) NOT NULL,
    `event_type` VARCHAR(64) NOT NULL,
    `account_id` VARCHAR(40) NULL,
    `mode` VARCHAR(4) NOT NULL,
    `payload` LONGTEXT NOT NULL,
    `payload_sha256` CHAR(64) NOT NULL,
    `provider_created_at` DATETIME(3) NOT NULL,
    `status` ENUM('PENDING', 'PROCESSED', 'IGNORED', 'FAILED', 'DEAD') NOT NULL DEFAULT 'PENDING',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `next_attempt_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `locked_until` DATETIME(3) NULL,
    `result` VARCHAR(500) NULL,
    `last_error` VARCHAR(1000) NULL,
    `processed_at` DATETIME(3) NULL,
    `received_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `razorpay_events_event_id_key`(`event_id`),
    INDEX `razorpay_events_status_next_attempt_at_idx`(`status`, `next_attempt_at`),
    INDEX `razorpay_events_event_type_provider_created_at_idx`(`event_type`, `provider_created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `razorpay_payments` (
    `id` CHAR(36) NOT NULL,
    `provider_payment_id` VARCHAR(40) NOT NULL,
    `subscription_id` CHAR(36) NULL,
    `payment_id` CHAR(36) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `fee` DECIMAL(15, 2) NULL,
    `tax` DECIMAL(15, 2) NULL,
    `method` VARCHAR(20) NULL,
    `captured_at` DATETIME(3) NOT NULL,
    `settlement_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `razorpay_payments_provider_payment_id_key`(`provider_payment_id`),
    UNIQUE INDEX `razorpay_payments_payment_id_key`(`payment_id`),
    INDEX `razorpay_payments_settlement_id_idx`(`settlement_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `razorpay_settlements` (
    `id` CHAR(36) NOT NULL,
    `provider_settlement_id` VARCHAR(40) NOT NULL,
    `utr` VARCHAR(64) NULL,
    `settled_on` DATE NOT NULL,
    `gross` DECIMAL(15, 2) NOT NULL,
    `fees` DECIMAL(15, 2) NOT NULL,
    `tax` DECIMAL(15, 2) NOT NULL,
    `debits` DECIMAL(15, 2) NOT NULL,
    `net` DECIMAL(15, 2) NOT NULL,
    `status` ENUM('POSTED', 'NEEDS_REVIEW') NOT NULL DEFAULT 'NEEDS_REVIEW',
    `problems` JSON NOT NULL,
    `bank_account_id` CHAR(36) NULL,
    `journal_entry_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `razorpay_settlements_provider_settlement_id_key`(`provider_settlement_id`),
    UNIQUE INDEX `razorpay_settlements_journal_entry_id_key`(`journal_entry_id`),
    INDEX `razorpay_settlements_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `razorpay_settlement_items` (
    `id` CHAR(36) NOT NULL,
    `settlement_id` CHAR(36) NOT NULL,
    `entity_id` VARCHAR(40) NOT NULL,
    `type` VARCHAR(20) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `fee` DECIMAL(15, 2) NOT NULL,
    `tax` DECIMAL(15, 2) NOT NULL,
    `credit` DECIMAL(15, 2) NOT NULL,
    `debit` DECIMAL(15, 2) NOT NULL,
    `settled_at` DATETIME(3) NULL,
    `match_status` VARCHAR(20) NOT NULL,
    `match_note` VARCHAR(300) NULL,

    UNIQUE INDEX `settlement_items_entity_key`(`settlement_id`, `entity_id`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `maintenance_contracts` ADD CONSTRAINT `maintenance_contracts_client_id_fkey` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `maintenance_contracts` ADD CONSTRAINT `maintenance_contracts_website_id_fkey` FOREIGN KEY (`website_id`) REFERENCES `websites`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `maintenance_contracts` ADD CONSTRAINT `maintenance_contracts_plan_id_fkey` FOREIGN KEY (`plan_id`) REFERENCES `maintenance_plans`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `maintenance_contracts` ADD CONSTRAINT `maintenance_contracts_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `contract_events` ADD CONSTRAINT `contract_events_contract_id_fkey` FOREIGN KEY (`contract_id`) REFERENCES `maintenance_contracts`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `contract_events` ADD CONSTRAINT `contract_events_actor_user_id_fkey` FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_contract_id_fkey` FOREIGN KEY (`contract_id`) REFERENCES `maintenance_contracts`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `subscription_billing_cycles` ADD CONSTRAINT `subscription_billing_cycles_contract_id_fkey` FOREIGN KEY (`contract_id`) REFERENCES `maintenance_contracts`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `subscription_billing_cycles` ADD CONSTRAINT `subscription_billing_cycles_subscription_id_fkey` FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `subscription_billing_cycles` ADD CONSTRAINT `subscription_billing_cycles_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `razorpay_payments` ADD CONSTRAINT `razorpay_payments_subscription_id_fkey` FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `razorpay_payments` ADD CONSTRAINT `razorpay_payments_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `razorpay_payments` ADD CONSTRAINT `razorpay_payments_settlement_id_fkey` FOREIGN KEY (`settlement_id`) REFERENCES `razorpay_settlements`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `razorpay_settlement_items` ADD CONSTRAINT `razorpay_settlement_items_settlement_id_fkey` FOREIGN KEY (`settlement_id`) REFERENCES `razorpay_settlements`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;
