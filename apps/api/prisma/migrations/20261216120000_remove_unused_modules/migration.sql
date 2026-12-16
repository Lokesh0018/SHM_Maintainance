-- Owner decision 2026-12-16: BusinessOS no longer has the sales pipeline (CRM), HR / payroll,
-- software subscriptions, industrial projects, fund transfers or bank statement reconciliation.
-- This drops their tables. Journal entries those modules posted stay in the ledger unchanged
-- (journal_entries / journal_lines are append-only and keep every balance correct).
--
-- Dropping a table also drops its own triggers, CHECK constraints, indexes and outgoing foreign keys.
-- Only foreign keys pointing INTO dropped tables from kept tables need removing first.

-- Kept table that referenced software_subscriptions.
ALTER TABLE `vendor_bills` DROP FOREIGN KEY `vendor_bills_software_subscription_id_fkey`;
ALTER TABLE `vendor_bills` DROP INDEX `vendor_bills_software_subscription_id_fkey`;
ALTER TABLE `vendor_bills` DROP COLUMN `software_subscription_id`;

-- Cost allocations remain for training batches and marketing contracts; project ones lose their target.
DELETE FROM `cost_allocations` WHERE `target_type` = 'PROJECT';
ALTER TABLE `cost_allocations` DROP CONSTRAINT `cost_allocations_target_chk`;
ALTER TABLE `cost_allocations`
  ADD CONSTRAINT `cost_allocations_target_chk` CHECK (`target_type` IN ('BATCH', 'MARKETING_CONTRACT'));

-- Attachments of removed record types: soft-delete (the stored files are kept on disk).
UPDATE `attachments` SET `deleted_at` = CURRENT_TIMESTAMP(3)
WHERE `entity_type` IN ('quotation', 'software_subscription', 'employee') AND `deleted_at` IS NULL;

-- Sales pipeline (CRM). Children before parents.
DROP TABLE `lead_activities`;
DROP TABLE `sales_order_lines`;
DROP TABLE `sales_orders`;
DROP TABLE `quotation_lines`;
DROP TABLE `quotation_revisions`;
DROP TABLE `quotations`;
DROP TABLE `leads`;

-- Software subscriptions (references projects, so before them).
DROP TABLE `software_subscriptions`;

-- Industrial projects (project_team references employees, so before them).
DROP TABLE `project_revenue_adjustments`;
DROP TABLE `project_team`;
DROP TABLE `project_milestones`;
DROP TABLE `projects`;
DROP TABLE `project_types`;

-- HR / payroll.
DROP TABLE `salary_payments`;
DROP TABLE `salary_records`;
DROP TABLE `salary_structures`;
DROP TABLE `employee_advances`;
DROP TABLE `employees`;

-- Banking: internal transfers and statement lines / reconciliation.
DROP TABLE `bank_statement_lines`;
DROP TABLE `fund_transfers`;

-- Permissions of the removed modules (RolePermission first: its foreign key restricts deletes).
DELETE FROM `role_permissions` WHERE `permission_key` IN (
  'projects:read', 'projects:write', 'crm:read', 'crm:write',
  'hr:read', 'hr:write', 'hr:payroll:post', 'software:read', 'software:write'
);
DELETE FROM `permissions` WHERE `key` IN (
  'projects:read', 'projects:write', 'crm:read', 'crm:write',
  'hr:read', 'hr:write', 'hr:payroll:post', 'software:read', 'software:write'
);
