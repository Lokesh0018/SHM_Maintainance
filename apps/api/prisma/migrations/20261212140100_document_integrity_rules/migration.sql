-- ═══════════════════════════════════════════════════════════════════════════
-- Sub-ledger integrity for invoices, bills, payments, transfers (ACCOUNTING_RULES.md §5).
-- The services enforce these rules; the database guarantees them.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE `invoices`
  ADD CONSTRAINT `invoices_amounts_chk` CHECK (`total` >= 0 AND `amount_paid` >= 0 AND `amount_paid` <= `total`),
  ADD CONSTRAINT `invoices_dates_chk` CHECK (`due_date` >= `issue_date`),
  ADD CONSTRAINT `invoices_issued_number_chk` CHECK (`status` = 'DRAFT' OR (`invoice_number` IS NOT NULL AND `journal_entry_id` IS NOT NULL));

ALTER TABLE `vendor_bills`
  ADD CONSTRAINT `vendor_bills_amounts_chk` CHECK (`total` >= 0 AND `amount_paid` >= 0 AND `amount_paid` <= `total`),
  ADD CONSTRAINT `vendor_bills_dates_chk` CHECK (`due_date` >= `bill_date`),
  ADD CONSTRAINT `vendor_bills_posted_number_chk` CHECK (`status` = 'DRAFT' OR (`bill_number` IS NOT NULL AND `journal_entry_id` IS NOT NULL));

ALTER TABLE `invoice_lines`
  ADD CONSTRAINT `invoice_lines_amounts_chk` CHECK (`quantity` > 0 AND `unit_price` >= 0 AND `discount` >= 0 AND `discount` <= `gross` AND `tax` >= 0 AND `total` = `taxable` + `tax`),
  ADD CONSTRAINT `invoice_lines_tax_rate_chk` CHECK (`tax_rate` >= 0 AND `tax_rate` <= 100);

ALTER TABLE `vendor_bill_lines`
  ADD CONSTRAINT `vendor_bill_lines_amounts_chk` CHECK (`quantity` > 0 AND `unit_price` >= 0 AND `discount` >= 0 AND `discount` <= `gross` AND `tax` >= 0 AND `total` = `taxable` + `tax`),
  ADD CONSTRAINT `vendor_bill_lines_tax_rate_chk` CHECK (`tax_rate` >= 0 AND `tax_rate` <= 100);

-- A receipt belongs to a client, a disbursement to a vendor.
ALTER TABLE `payments`
  ADD CONSTRAINT `payments_amount_chk` CHECK (`amount` > 0),
  ADD CONSTRAINT `payments_party_chk` CHECK (
    (`direction` = 'RECEIPT' AND `client_id` IS NOT NULL AND `vendor_id` IS NULL)
    OR (`direction` = 'DISBURSEMENT' AND `vendor_id` IS NOT NULL AND `client_id` IS NULL)
  );

-- Exactly one target document, positive amount.
ALTER TABLE `payment_allocations`
  ADD CONSTRAINT `payment_allocations_amount_chk` CHECK (`amount` > 0),
  ADD CONSTRAINT `payment_allocations_target_chk` CHECK ((`invoice_id` IS NULL) <> (`vendor_bill_id` IS NULL));

ALTER TABLE `fund_transfers`
  ADD CONSTRAINT `fund_transfers_amount_chk` CHECK (`amount` > 0),
  ADD CONSTRAINT `fund_transfers_accounts_chk` CHECK (`from_bank_account_id` <> `to_bank_account_id`);

ALTER TABLE `bank_statement_lines`
  ADD CONSTRAINT `bank_statement_lines_amount_chk` CHECK (`amount` <> 0);

-- Issued invoices / recorded bills: lines are frozen and the document cannot be deleted.
CREATE TRIGGER `invoices_before_delete` BEFORE DELETE ON `invoices`
FOR EACH ROW
BEGIN
  IF OLD.`status` <> 'DRAFT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: only draft invoices can be deleted';
  END IF;
END;

CREATE TRIGGER `invoice_lines_before_insert` BEFORE INSERT ON `invoice_lines`
FOR EACH ROW
BEGIN
  IF (SELECT `status` FROM `invoices` WHERE `id` = NEW.`invoice_id`) <> 'DRAFT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: lines of issued invoices cannot change';
  END IF;
END;

CREATE TRIGGER `invoice_lines_before_update` BEFORE UPDATE ON `invoice_lines`
FOR EACH ROW
BEGIN
  IF (SELECT `status` FROM `invoices` WHERE `id` = OLD.`invoice_id`) <> 'DRAFT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: lines of issued invoices cannot change';
  END IF;
END;

CREATE TRIGGER `invoice_lines_before_delete` BEFORE DELETE ON `invoice_lines`
FOR EACH ROW
BEGIN
  IF (SELECT `status` FROM `invoices` WHERE `id` = OLD.`invoice_id`) <> 'DRAFT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: lines of issued invoices cannot change';
  END IF;
END;

CREATE TRIGGER `vendor_bills_before_delete` BEFORE DELETE ON `vendor_bills`
FOR EACH ROW
BEGIN
  IF OLD.`status` <> 'DRAFT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: only draft bills can be deleted';
  END IF;
END;

CREATE TRIGGER `vendor_bill_lines_before_insert` BEFORE INSERT ON `vendor_bill_lines`
FOR EACH ROW
BEGIN
  IF (SELECT `status` FROM `vendor_bills` WHERE `id` = NEW.`bill_id`) <> 'DRAFT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: lines of recorded bills cannot change';
  END IF;
END;

CREATE TRIGGER `vendor_bill_lines_before_update` BEFORE UPDATE ON `vendor_bill_lines`
FOR EACH ROW
BEGIN
  IF (SELECT `status` FROM `vendor_bills` WHERE `id` = OLD.`bill_id`) <> 'DRAFT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: lines of recorded bills cannot change';
  END IF;
END;

CREATE TRIGGER `vendor_bill_lines_before_delete` BEFORE DELETE ON `vendor_bill_lines`
FOR EACH ROW
BEGIN
  IF (SELECT `status` FROM `vendor_bills` WHERE `id` = OLD.`bill_id`) <> 'DRAFT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: lines of recorded bills cannot change';
  END IF;
END;

-- Payments, allocations and transfers are never deleted (void instead).
CREATE TRIGGER `payments_before_delete` BEFORE DELETE ON `payments`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: payments cannot be deleted; void them instead';
END;

CREATE TRIGGER `payment_allocations_before_delete` BEFORE DELETE ON `payment_allocations`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: allocations cannot be deleted; void the payment instead';
END;

CREATE TRIGGER `fund_transfers_before_delete` BEFORE DELETE ON `fund_transfers`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: transfers cannot be deleted; void them instead';
END;
