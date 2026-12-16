-- CreateTable
CREATE TABLE `websites` (
    `id` CHAR(36) NOT NULL,
    `client_id` CHAR(36) NULL,
    `name` VARCHAR(160) NOT NULL,
    `primary_url` VARCHAR(500) NULL,
    `tech_stack` VARCHAR(200) NULL,
    `environment` ENUM('PRODUCTION', 'STAGING', 'DEVELOPMENT') NOT NULL DEFAULT 'PRODUCTION',
    `status` ENUM('ACTIVE', 'MAINTENANCE', 'PAUSED', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `websites_client_id_idx`(`client_id`),
    INDEX `websites_status_name_idx`(`status`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `domains` (
    `id` CHAR(36) NOT NULL,
    `website_id` CHAR(36) NOT NULL,
    `name` VARCHAR(253) NOT NULL,
    `registrar` VARCHAR(120) NULL,
    `dns_provider` VARCHAR(120) NULL,
    `registered_on` DATE NULL,
    `expires_on` DATE NOT NULL,
    `auto_renew` BOOLEAN NOT NULL DEFAULT false,
    `renewal_cost` DECIMAL(15, 2) NULL,
    `status` ENUM('ACTIVE', 'CANCELLED') NOT NULL DEFAULT 'ACTIVE',
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `domains_name_key`(`name`),
    INDEX `domains_website_id_idx`(`website_id`),
    INDEX `domains_status_expires_on_idx`(`status`, `expires_on`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `hosting_services` (
    `id` CHAR(36) NOT NULL,
    `website_id` CHAR(36) NOT NULL,
    `provider` VARCHAR(120) NOT NULL,
    `plan` VARCHAR(120) NULL,
    `start_date` DATE NULL,
    `expires_on` DATE NOT NULL,
    `auto_renew` BOOLEAN NOT NULL DEFAULT false,
    `cost` DECIMAL(15, 2) NULL,
    `billing_cycle` ENUM('MONTHLY', 'QUARTERLY', 'ANNUAL', 'BIENNIAL', 'ONE_TIME', 'OTHER') NOT NULL DEFAULT 'ANNUAL',
    `status` ENUM('ACTIVE', 'CANCELLED') NOT NULL DEFAULT 'ACTIVE',
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `hosting_services_website_id_idx`(`website_id`),
    INDEX `hosting_services_status_expires_on_idx`(`status`, `expires_on`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ssl_certificates` (
    `id` CHAR(36) NOT NULL,
    `website_id` CHAR(36) NOT NULL,
    `domain_id` CHAR(36) NULL,
    `common_name` VARCHAR(253) NOT NULL,
    `issuer` VARCHAR(120) NULL,
    `valid_from` DATE NULL,
    `expires_on` DATE NOT NULL,
    `auto_renew` BOOLEAN NOT NULL DEFAULT false,
    `status` ENUM('ACTIVE', 'CANCELLED') NOT NULL DEFAULT 'ACTIVE',
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `ssl_certificates_website_id_idx`(`website_id`),
    INDEX `ssl_certificates_status_expires_on_idx`(`status`, `expires_on`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `servers` (
    `id` CHAR(36) NOT NULL,
    `website_id` CHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `provider` VARCHAR(120) NOT NULL,
    `environment` ENUM('PRODUCTION', 'STAGING', 'DEVELOPMENT') NOT NULL DEFAULT 'PRODUCTION',
    `host_identifier` VARCHAR(253) NULL,
    `region` VARCHAR(80) NULL,
    `plan` VARCHAR(120) NULL,
    `expires_on` DATE NULL,
    `auto_renew` BOOLEAN NOT NULL DEFAULT false,
    `cost` DECIMAL(15, 2) NULL,
    `billing_cycle` ENUM('MONTHLY', 'QUARTERLY', 'ANNUAL', 'BIENNIAL', 'ONE_TIME', 'OTHER') NOT NULL DEFAULT 'MONTHLY',
    `status` ENUM('ACTIVE', 'CANCELLED') NOT NULL DEFAULT 'ACTIVE',
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `servers_website_id_idx`(`website_id`),
    INDEX `servers_status_expires_on_idx`(`status`, `expires_on`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `credential_refs` (
    `id` CHAR(36) NOT NULL,
    `server_id` CHAR(36) NOT NULL,
    `label` VARCHAR(120) NOT NULL,
    `username` VARCHAR(120) NULL,
    `vault_reference` VARCHAR(300) NULL,
    `secret_encrypted` TEXT NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `credential_refs_server_id_idx`(`server_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `maintenance_logs` (
    `id` CHAR(36) NOT NULL,
    `website_id` CHAR(36) NOT NULL,
    `performed_on` DATE NOT NULL,
    `category` ENUM('UPDATE', 'BACKUP', 'SECURITY', 'CONTENT', 'PERFORMANCE', 'INCIDENT', 'OTHER') NOT NULL,
    `summary` VARCHAR(200) NOT NULL,
    `details` TEXT NULL,
    `duration_minutes` INTEGER NULL,
    `performed_by` VARCHAR(120) NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `maintenance_logs_website_id_performed_on_idx`(`website_id`, `performed_on`),
    INDEX `maintenance_logs_performed_on_idx`(`performed_on`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `renewal_events` (
    `id` CHAR(36) NOT NULL,
    `asset_type` ENUM('DOMAIN', 'HOSTING', 'SSL', 'SERVER') NOT NULL,
    `asset_id` CHAR(36) NOT NULL,
    `website_id` CHAR(36) NULL,
    `asset_name` VARCHAR(253) NOT NULL,
    `previous_expiry` DATE NULL,
    `new_expiry` DATE NOT NULL,
    `renewed_on` DATE NOT NULL,
    `cost` DECIMAL(15, 2) NULL,
    `notes` VARCHAR(500) NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `renewal_events_asset_type_asset_id_idx`(`asset_type`, `asset_id`),
    INDEX `renewal_events_website_id_idx`(`website_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notifications` (
    `id` CHAR(36) NOT NULL,
    `type` VARCHAR(60) NOT NULL,
    `severity` ENUM('INFO', 'WARNING', 'CRITICAL') NOT NULL DEFAULT 'INFO',
    `title` VARCHAR(200) NOT NULL,
    `body` VARCHAR(1000) NULL,
    `link_path` VARCHAR(300) NULL,
    `entity_type` VARCHAR(60) NULL,
    `entity_id` VARCHAR(64) NULL,
    `dedupe_key` VARCHAR(200) NOT NULL,
    `read_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `notifications_dedupe_key_key`(`dedupe_key`),
    INDEX `notifications_read_at_created_at_idx`(`read_at`, `created_at`),
    INDEX `notifications_entity_type_entity_id_idx`(`entity_type`, `entity_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `attachments` (
    `id` CHAR(36) NOT NULL,
    `entity_type` VARCHAR(40) NOT NULL,
    `entity_id` CHAR(36) NOT NULL,
    `file_name` VARCHAR(255) NOT NULL,
    `mime_type` VARCHAR(120) NOT NULL,
    `size_bytes` INTEGER NOT NULL,
    `sha256` CHAR(64) NOT NULL,
    `storage_key` VARCHAR(200) NOT NULL,
    `uploaded_by_id` CHAR(36) NULL,
    `deleted_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `attachments_storage_key_key`(`storage_key`),
    INDEX `attachments_entity_type_entity_id_idx`(`entity_type`, `entity_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `background_job_runs` (
    `id` CHAR(36) NOT NULL,
    `job_name` VARCHAR(80) NOT NULL,
    `status` ENUM('RUNNING', 'SUCCEEDED', 'FAILED') NOT NULL DEFAULT 'RUNNING',
    `trigger` VARCHAR(40) NOT NULL,
    `started_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finished_at` DATETIME(3) NULL,
    `summary` JSON NULL,
    `error` TEXT NULL,

    INDEX `background_job_runs_job_name_started_at_idx`(`job_name`, `started_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `websites` ADD CONSTRAINT `websites_client_id_fkey` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `domains` ADD CONSTRAINT `domains_website_id_fkey` FOREIGN KEY (`website_id`) REFERENCES `websites`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `hosting_services` ADD CONSTRAINT `hosting_services_website_id_fkey` FOREIGN KEY (`website_id`) REFERENCES `websites`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ssl_certificates` ADD CONSTRAINT `ssl_certificates_website_id_fkey` FOREIGN KEY (`website_id`) REFERENCES `websites`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ssl_certificates` ADD CONSTRAINT `ssl_certificates_domain_id_fkey` FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `servers` ADD CONSTRAINT `servers_website_id_fkey` FOREIGN KEY (`website_id`) REFERENCES `websites`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `credential_refs` ADD CONSTRAINT `credential_refs_server_id_fkey` FOREIGN KEY (`server_id`) REFERENCES `servers`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `credential_refs` ADD CONSTRAINT `credential_refs_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `maintenance_logs` ADD CONSTRAINT `maintenance_logs_website_id_fkey` FOREIGN KEY (`website_id`) REFERENCES `websites`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `maintenance_logs` ADD CONSTRAINT `maintenance_logs_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `renewal_events` ADD CONSTRAINT `renewal_events_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `attachments` ADD CONSTRAINT `attachments_uploaded_by_id_fkey` FOREIGN KEY (`uploaded_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

