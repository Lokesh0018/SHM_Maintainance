-- CreateTable
CREATE TABLE `cost_allocations` (
    `id` CHAR(36) NOT NULL,
    `target_type` VARCHAR(20) NOT NULL,
    `target_id` CHAR(36) NOT NULL,
    `vendor_bill_line_id` CHAR(36) NOT NULL,
    `category` VARCHAR(20) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `notes` VARCHAR(300) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `cost_allocations_target_type_target_id_idx`(`target_type`, `target_id`),
    INDEX `cost_allocations_vendor_bill_line_id_idx`(`vendor_bill_line_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_types` (
    `id` CHAR(36) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `project_types_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `projects` (
    `id` CHAR(36) NOT NULL,
    `project_number` VARCHAR(20) NOT NULL,
    `client_id` CHAR(36) NOT NULL,
    `type_id` CHAR(36) NOT NULL,
    `name` VARCHAR(160) NOT NULL,
    `scope` TEXT NULL,
    `location` VARCHAR(300) NULL,
    `contract_value` DECIMAL(15, 2) NOT NULL,
    `estimated_cost` DECIMAL(15, 2) NULL,
    `tax_type` ENUM('NONE', 'IGST', 'CGST_SGST') NOT NULL DEFAULT 'NONE',
    `tax_rate` DECIMAL(7, 4) NOT NULL DEFAULT 0,
    `start_date` DATE NULL,
    `end_date` DATE NULL,
    `status` ENUM('PLANNED', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'PLANNED',
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `projects_project_number_key`(`project_number`),
    INDEX `projects_client_id_idx`(`client_id`),
    INDEX `projects_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_milestones` (
    `id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `seq` INTEGER NOT NULL,
    `name` VARCHAR(200) NOT NULL,
    `due_date` DATE NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `completed_on` DATE NULL,
    `invoice_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `project_milestones_invoice_id_key`(`invoice_id`),
    UNIQUE INDEX `project_milestones_project_id_seq_key`(`project_id`, `seq`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_team` (
    `id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `member_name` VARCHAR(120) NOT NULL,
    `role` VARCHAR(80) NOT NULL,
    `allocation_percent` TINYINT NOT NULL,
    `from_date` DATE NULL,
    `to_date` DATE NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `project_team_project_id_idx`(`project_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_revenue_adjustments` (
    `id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `type` VARCHAR(10) NOT NULL,
    `adjustment_date` DATE NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `reason` VARCHAR(500) NOT NULL,
    `journal_entry_id` CHAR(36) NOT NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `project_revenue_adjustments_journal_entry_id_key`(`journal_entry_id`),
    INDEX `project_revenue_adjustments_project_id_idx`(`project_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `marketing_contracts` (
    `id` CHAR(36) NOT NULL,
    `contract_number` VARCHAR(20) NOT NULL,
    `client_id` CHAR(36) NOT NULL,
    `package_name` VARCHAR(120) NOT NULL,
    `services` JSON NOT NULL,
    `service_fee` DECIMAL(15, 2) NOT NULL,
    `fee_interval` VARCHAR(10) NOT NULL,
    `tax_type` ENUM('NONE', 'IGST', 'CGST_SGST') NOT NULL DEFAULT 'NONE',
    `tax_rate` DECIMAL(7, 4) NOT NULL DEFAULT 0,
    `ad_budget` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `start_date` DATE NOT NULL,
    `end_date` DATE NULL,
    `renewal_date` DATE NULL,
    `status` ENUM('ACTIVE', 'PAUSED', 'ENDED') NOT NULL DEFAULT 'ACTIVE',
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `marketing_contracts_contract_number_key`(`contract_number`),
    INDEX `marketing_contracts_client_id_idx`(`client_id`),
    INDEX `marketing_contracts_status_renewal_date_idx`(`status`, `renewal_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `marketing_campaigns` (
    `id` CHAR(36) NOT NULL,
    `contract_id` CHAR(36) NOT NULL,
    `name` VARCHAR(160) NOT NULL,
    `platform` VARCHAR(12) NOT NULL,
    `start_date` DATE NULL,
    `end_date` DATE NULL,
    `budget` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `status` VARCHAR(10) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `marketing_campaigns_contract_id_idx`(`contract_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `client_fund_transactions` (
    `id` CHAR(36) NOT NULL,
    `txn_number` VARCHAR(20) NOT NULL,
    `contract_id` CHAR(36) NOT NULL,
    `campaign_id` CHAR(36) NULL,
    `type` VARCHAR(10) NOT NULL,
    `txn_date` DATE NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `bank_account_id` CHAR(36) NOT NULL,
    `reference` VARCHAR(100) NULL,
    `notes` VARCHAR(500) NULL,
    `status` ENUM('POSTED', 'VOID') NOT NULL DEFAULT 'POSTED',
    `journal_entry_id` CHAR(36) NOT NULL,
    `void_journal_entry_id` CHAR(36) NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `voided_at` DATETIME(3) NULL,

    UNIQUE INDEX `client_fund_transactions_txn_number_key`(`txn_number`),
    UNIQUE INDEX `client_fund_transactions_journal_entry_id_key`(`journal_entry_id`),
    INDEX `client_fund_transactions_contract_id_txn_date_idx`(`contract_id`, `txn_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `training_institutions` (
    `id` CHAR(36) NOT NULL,
    `name` VARCHAR(160) NOT NULL,
    `contact_name` VARCHAR(120) NULL,
    `phone` VARCHAR(30) NULL,
    `email` VARCHAR(254) NULL,
    `city` VARCHAR(100) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `training_institutions_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `courses` (
    `id` CHAR(36) NOT NULL,
    `institution_id` CHAR(36) NOT NULL,
    `name` VARCHAR(160) NOT NULL,
    `code` VARCHAR(30) NULL,
    `duration_hours` INTEGER NULL,
    `fee` DECIMAL(15, 2) NOT NULL,
    `tax_type` ENUM('NONE', 'IGST', 'CGST_SGST') NOT NULL DEFAULT 'NONE',
    `tax_rate` DECIMAL(7, 4) NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `courses_institution_id_name_key`(`institution_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `training_batches` (
    `id` CHAR(36) NOT NULL,
    `course_id` CHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `start_date` DATE NULL,
    `end_date` DATE NULL,
    `trainer_name` VARCHAR(120) NULL,
    `capacity` INTEGER NULL,
    `status` ENUM('PLANNED', 'RUNNING', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'PLANNED',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `training_batches_course_id_name_key`(`course_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `students` (
    `id` CHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `email` VARCHAR(254) NULL,
    `phone` VARCHAR(30) NULL,
    `client_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `students_client_id_key`(`client_id`),
    INDEX `students_name_idx`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `enrollments` (
    `id` CHAR(36) NOT NULL,
    `batch_id` CHAR(36) NOT NULL,
    `student_id` CHAR(36) NOT NULL,
    `enrolled_on` DATE NOT NULL,
    `fee` DECIMAL(15, 2) NOT NULL,
    `tax_type` ENUM('NONE', 'IGST', 'CGST_SGST') NOT NULL DEFAULT 'NONE',
    `tax_rate` DECIMAL(7, 4) NOT NULL DEFAULT 0,
    `status` ENUM('ACTIVE', 'COMPLETED', 'DROPPED') NOT NULL DEFAULT 'ACTIVE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `enrollments_batch_id_student_id_key`(`batch_id`, `student_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `enrollment_installments` (
    `id` CHAR(36) NOT NULL,
    `enrollment_id` CHAR(36) NOT NULL,
    `seq` INTEGER NOT NULL,
    `due_date` DATE NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `invoice_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `enrollment_installments_invoice_id_key`(`invoice_id`),
    UNIQUE INDEX `enrollment_installments_enrollment_id_seq_key`(`enrollment_id`, `seq`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `invoices_source_type_source_id_idx` ON `invoices`(`source_type`, `source_id`);

-- AddForeignKey
ALTER TABLE `cost_allocations` ADD CONSTRAINT `cost_allocations_vendor_bill_line_id_fkey` FOREIGN KEY (`vendor_bill_line_id`) REFERENCES `vendor_bill_lines`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `projects` ADD CONSTRAINT `projects_client_id_fkey` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `projects` ADD CONSTRAINT `projects_type_id_fkey` FOREIGN KEY (`type_id`) REFERENCES `project_types`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `project_milestones` ADD CONSTRAINT `project_milestones_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `project_milestones` ADD CONSTRAINT `project_milestones_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `project_team` ADD CONSTRAINT `project_team_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `project_revenue_adjustments` ADD CONSTRAINT `project_revenue_adjustments_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `project_revenue_adjustments` ADD CONSTRAINT `project_revenue_adjustments_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `marketing_contracts` ADD CONSTRAINT `marketing_contracts_client_id_fkey` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `marketing_campaigns` ADD CONSTRAINT `marketing_campaigns_contract_id_fkey` FOREIGN KEY (`contract_id`) REFERENCES `marketing_contracts`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `client_fund_transactions` ADD CONSTRAINT `client_fund_transactions_contract_id_fkey` FOREIGN KEY (`contract_id`) REFERENCES `marketing_contracts`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `client_fund_transactions` ADD CONSTRAINT `client_fund_transactions_campaign_id_fkey` FOREIGN KEY (`campaign_id`) REFERENCES `marketing_campaigns`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `client_fund_transactions` ADD CONSTRAINT `client_fund_transactions_bank_account_id_fkey` FOREIGN KEY (`bank_account_id`) REFERENCES `bank_accounts`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `client_fund_transactions` ADD CONSTRAINT `client_fund_transactions_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `courses` ADD CONSTRAINT `courses_institution_id_fkey` FOREIGN KEY (`institution_id`) REFERENCES `training_institutions`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `training_batches` ADD CONSTRAINT `training_batches_course_id_fkey` FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `students` ADD CONSTRAINT `students_client_id_fkey` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `enrollments` ADD CONSTRAINT `enrollments_batch_id_fkey` FOREIGN KEY (`batch_id`) REFERENCES `training_batches`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `enrollments` ADD CONSTRAINT `enrollments_student_id_fkey` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `enrollment_installments` ADD CONSTRAINT `enrollment_installments_enrollment_id_fkey` FOREIGN KEY (`enrollment_id`) REFERENCES `enrollments`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `enrollment_installments` ADD CONSTRAINT `enrollment_installments_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
