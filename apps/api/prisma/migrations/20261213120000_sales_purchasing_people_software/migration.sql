-- AlterTable
ALTER TABLE `project_team` ADD COLUMN `employee_id` CHAR(36) NULL;

-- AlterTable
ALTER TABLE `vendor_bills` ADD COLUMN `purchase_order_id` CHAR(36) NULL,
    ADD COLUMN `software_subscription_id` CHAR(36) NULL;

-- CreateTable
CREATE TABLE `leads` (
    `id` CHAR(36) NOT NULL,
    `lead_number` VARCHAR(20) NOT NULL,
    `title` VARCHAR(160) NOT NULL,
    `company_name` VARCHAR(160) NOT NULL,
    `contact_name` VARCHAR(120) NULL,
    `email` VARCHAR(254) NULL,
    `phone` VARCHAR(30) NULL,
    `source` VARCHAR(20) NOT NULL,
    `status` ENUM('NEW', 'CONTACTED', 'QUALIFIED', 'QUOTATION', 'NEGOTIATION', 'WON', 'LOST') NOT NULL DEFAULT 'NEW',
    `vertical_id` CHAR(36) NULL,
    `estimated_value` DECIMAL(15, 2) NULL,
    `expected_close_date` DATE NULL,
    `next_follow_up` DATE NULL,
    `client_id` CHAR(36) NULL,
    `lost_reason` VARCHAR(300) NULL,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `leads_lead_number_key`(`lead_number`),
    INDEX `leads_status_next_follow_up_idx`(`status`, `next_follow_up`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `lead_activities` (
    `id` CHAR(36) NOT NULL,
    `lead_id` CHAR(36) NOT NULL,
    `type` VARCHAR(12) NOT NULL,
    `occurred_on` DATE NOT NULL,
    `summary` VARCHAR(1000) NOT NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `lead_activities_lead_id_occurred_on_idx`(`lead_id`, `occurred_on`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quotations` (
    `id` CHAR(36) NOT NULL,
    `quotation_number` VARCHAR(20) NOT NULL,
    `lead_id` CHAR(36) NULL,
    `client_id` CHAR(36) NULL,
    `status` ENUM('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED') NOT NULL DEFAULT 'DRAFT',
    `current_revision` INTEGER NOT NULL DEFAULT 1,
    `decision_note` VARCHAR(500) NULL,
    `decided_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `quotations_quotation_number_key`(`quotation_number`),
    INDEX `quotations_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quotation_revisions` (
    `id` CHAR(36) NOT NULL,
    `quotation_id` CHAR(36) NOT NULL,
    `revision_no` INTEGER NOT NULL,
    `issue_date` DATE NOT NULL,
    `valid_until` DATE NOT NULL,
    `subtotal` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `discount_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `taxable_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `cgst_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `sgst_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `igst_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `tax_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `notes` TEXT NULL,
    `terms` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `quotation_revisions_quotation_id_revision_no_key`(`quotation_id`, `revision_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quotation_lines` (
    `id` CHAR(36) NOT NULL,
    `revision_id` CHAR(36) NOT NULL,
    `vertical_id` CHAR(36) NOT NULL,
    `line_no` SMALLINT NOT NULL,
    `description` VARCHAR(500) NOT NULL,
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

    UNIQUE INDEX `quotation_lines_revision_id_line_no_key`(`revision_id`, `line_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sales_orders` (
    `id` CHAR(36) NOT NULL,
    `order_number` VARCHAR(20) NOT NULL,
    `client_id` CHAR(36) NOT NULL,
    `quotation_id` CHAR(36) NULL,
    `order_date` DATE NOT NULL,
    `status` ENUM('OPEN', 'CLOSED', 'CANCELLED') NOT NULL DEFAULT 'OPEN',
    `customer_reference` VARCHAR(80) NULL,
    `notes` TEXT NULL,
    `subtotal` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `discount_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `taxable_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `cgst_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `sgst_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `igst_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `tax_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `sales_orders_order_number_key`(`order_number`),
    UNIQUE INDEX `sales_orders_quotation_id_key`(`quotation_id`),
    INDEX `sales_orders_client_id_status_idx`(`client_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sales_order_lines` (
    `id` CHAR(36) NOT NULL,
    `order_id` CHAR(36) NOT NULL,
    `vertical_id` CHAR(36) NOT NULL,
    `line_no` SMALLINT NOT NULL,
    `description` VARCHAR(500) NOT NULL,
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

    UNIQUE INDEX `sales_order_lines_order_id_line_no_key`(`order_id`, `line_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchase_orders` (
    `id` CHAR(36) NOT NULL,
    `order_number` VARCHAR(20) NOT NULL,
    `vendor_id` CHAR(36) NOT NULL,
    `order_date` DATE NOT NULL,
    `expected_date` DATE NULL,
    `status` ENUM('DRAFT', 'ISSUED', 'CLOSED', 'CANCELLED') NOT NULL DEFAULT 'DRAFT',
    `notes` TEXT NULL,
    `subtotal` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `discount_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `taxable_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `cgst_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `sgst_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `igst_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `tax_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `purchase_orders_order_number_key`(`order_number`),
    INDEX `purchase_orders_vendor_id_status_idx`(`vendor_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchase_order_lines` (
    `id` CHAR(36) NOT NULL,
    `order_id` CHAR(36) NOT NULL,
    `account_id` CHAR(36) NOT NULL,
    `line_no` SMALLINT NOT NULL,
    `description` VARCHAR(500) NOT NULL,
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

    UNIQUE INDEX `purchase_order_lines_order_id_line_no_key`(`order_id`, `line_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employees` (
    `id` CHAR(36) NOT NULL,
    `employee_code` VARCHAR(12) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `designation` VARCHAR(80) NOT NULL,
    `department` VARCHAR(80) NULL,
    `email` VARCHAR(254) NULL,
    `phone` VARCHAR(30) NULL,
    `joining_date` DATE NOT NULL,
    `exit_date` DATE NULL,
    `status` ENUM('ACTIVE', 'EXITED') NOT NULL DEFAULT 'ACTIVE',
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `employees_employee_code_key`(`employee_code`),
    INDEX `employees_status_name_idx`(`status`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `salary_structures` (
    `id` CHAR(36) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `effective_from` DATE NOT NULL,
    `basic` DECIMAL(15, 2) NOT NULL,
    `allowances` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `notes` VARCHAR(300) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `salary_structures_employee_id_effective_from_key`(`employee_id`, `effective_from`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `salary_records` (
    `id` CHAR(36) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `month` CHAR(7) NOT NULL,
    `active_month` CHAR(7) NULL,
    `status` ENUM('DRAFT', 'ACCRUED', 'VOID') NOT NULL DEFAULT 'DRAFT',
    `gross` DECIMAL(15, 2) NOT NULL,
    `incentives` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `unpaid_leave` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `tds` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `advance_recovery` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `expense` DECIMAL(15, 2) NOT NULL,
    `net` DECIMAL(15, 2) NOT NULL,
    `paid` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `notes` VARCHAR(500) NULL,
    `journal_entry_id` CHAR(36) NULL,
    `void_journal_entry_id` CHAR(36) NULL,
    `accrued_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `salary_records_journal_entry_id_key`(`journal_entry_id`),
    INDEX `salary_records_month_idx`(`month`),
    UNIQUE INDEX `salary_records_employee_id_active_month_key`(`employee_id`, `active_month`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `salary_payments` (
    `id` CHAR(36) NOT NULL,
    `payment_number` VARCHAR(20) NOT NULL,
    `salary_record_id` CHAR(36) NOT NULL,
    `payment_date` DATE NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `bank_account_id` CHAR(36) NOT NULL,
    `reference` VARCHAR(100) NULL,
    `status` ENUM('POSTED', 'VOID') NOT NULL DEFAULT 'POSTED',
    `journal_entry_id` CHAR(36) NOT NULL,
    `void_journal_entry_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `voided_at` DATETIME(3) NULL,

    UNIQUE INDEX `salary_payments_payment_number_key`(`payment_number`),
    UNIQUE INDEX `salary_payments_journal_entry_id_key`(`journal_entry_id`),
    INDEX `salary_payments_salary_record_id_idx`(`salary_record_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_advances` (
    `id` CHAR(36) NOT NULL,
    `advance_number` VARCHAR(20) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `advance_date` DATE NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `bank_account_id` CHAR(36) NOT NULL,
    `notes` VARCHAR(300) NULL,
    `status` ENUM('POSTED', 'VOID') NOT NULL DEFAULT 'POSTED',
    `journal_entry_id` CHAR(36) NOT NULL,
    `void_journal_entry_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `voided_at` DATETIME(3) NULL,

    UNIQUE INDEX `employee_advances_advance_number_key`(`advance_number`),
    UNIQUE INDEX `employee_advances_journal_entry_id_key`(`journal_entry_id`),
    INDEX `employee_advances_employee_id_idx`(`employee_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `software_subscriptions` (
    `id` CHAR(36) NOT NULL,
    `provider` VARCHAR(80) NOT NULL,
    `product` VARCHAR(120) NOT NULL,
    `plan` VARCHAR(80) NULL,
    `account_owner` VARCHAR(120) NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `amount_inr` DECIMAL(15, 2) NOT NULL,
    `billing_interval` VARCHAR(10) NOT NULL,
    `start_date` DATE NOT NULL,
    `renewal_date` DATE NOT NULL,
    `payment_method` VARCHAR(15) NOT NULL,
    `vendor_id` CHAR(36) NULL,
    `vertical_id` CHAR(36) NULL,
    `project_id` CHAR(36) NULL,
    `auto_renew` BOOLEAN NOT NULL DEFAULT true,
    `status` ENUM('ACTIVE', 'PAUSED', 'CANCELLED') NOT NULL DEFAULT 'ACTIVE',
    `cancelled_on` DATE NULL,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `software_subscriptions_status_renewal_date_idx`(`status`, `renewal_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `vendor_bills` ADD CONSTRAINT `vendor_bills_purchase_order_id_fkey` FOREIGN KEY (`purchase_order_id`) REFERENCES `purchase_orders`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `vendor_bills` ADD CONSTRAINT `vendor_bills_software_subscription_id_fkey` FOREIGN KEY (`software_subscription_id`) REFERENCES `software_subscriptions`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `project_team` ADD CONSTRAINT `project_team_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `leads` ADD CONSTRAINT `leads_vertical_id_fkey` FOREIGN KEY (`vertical_id`) REFERENCES `business_verticals`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `leads` ADD CONSTRAINT `leads_client_id_fkey` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `lead_activities` ADD CONSTRAINT `lead_activities_lead_id_fkey` FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `lead_activities` ADD CONSTRAINT `lead_activities_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `quotations` ADD CONSTRAINT `quotations_lead_id_fkey` FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `quotations` ADD CONSTRAINT `quotations_client_id_fkey` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `quotation_revisions` ADD CONSTRAINT `quotation_revisions_quotation_id_fkey` FOREIGN KEY (`quotation_id`) REFERENCES `quotations`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `quotation_lines` ADD CONSTRAINT `quotation_lines_revision_id_fkey` FOREIGN KEY (`revision_id`) REFERENCES `quotation_revisions`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `quotation_lines` ADD CONSTRAINT `quotation_lines_vertical_id_fkey` FOREIGN KEY (`vertical_id`) REFERENCES `business_verticals`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `sales_orders` ADD CONSTRAINT `sales_orders_client_id_fkey` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `sales_orders` ADD CONSTRAINT `sales_orders_quotation_id_fkey` FOREIGN KEY (`quotation_id`) REFERENCES `quotations`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `sales_order_lines` ADD CONSTRAINT `sales_order_lines_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `sales_orders`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `sales_order_lines` ADD CONSTRAINT `sales_order_lines_vertical_id_fkey` FOREIGN KEY (`vertical_id`) REFERENCES `business_verticals`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `purchase_orders` ADD CONSTRAINT `purchase_orders_vendor_id_fkey` FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `purchase_order_lines` ADD CONSTRAINT `purchase_order_lines_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `purchase_orders`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `purchase_order_lines` ADD CONSTRAINT `purchase_order_lines_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `salary_structures` ADD CONSTRAINT `salary_structures_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `salary_records` ADD CONSTRAINT `salary_records_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `salary_payments` ADD CONSTRAINT `salary_payments_salary_record_id_fkey` FOREIGN KEY (`salary_record_id`) REFERENCES `salary_records`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `salary_payments` ADD CONSTRAINT `salary_payments_bank_account_id_fkey` FOREIGN KEY (`bank_account_id`) REFERENCES `bank_accounts`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `employee_advances` ADD CONSTRAINT `employee_advances_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `employee_advances` ADD CONSTRAINT `employee_advances_bank_account_id_fkey` FOREIGN KEY (`bank_account_id`) REFERENCES `bank_accounts`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `software_subscriptions` ADD CONSTRAINT `software_subscriptions_vendor_id_fkey` FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `software_subscriptions` ADD CONSTRAINT `software_subscriptions_vertical_id_fkey` FOREIGN KEY (`vertical_id`) REFERENCES `business_verticals`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `software_subscriptions` ADD CONSTRAINT `software_subscriptions_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
