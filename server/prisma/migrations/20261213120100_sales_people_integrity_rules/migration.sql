-- Sales pipeline, purchasing, payroll and software integrity rules (Phase 7).

ALTER TABLE `leads`
  ADD CONSTRAINT `leads_value_chk` CHECK (`estimated_value` IS NULL OR `estimated_value` >= 0);

ALTER TABLE `quotation_revisions`
  ADD CONSTRAINT `quotation_revisions_chk` CHECK (`revision_no` > 0 AND `total` > 0 AND `valid_until` >= `issue_date`);

ALTER TABLE `sales_orders`
  ADD CONSTRAINT `sales_orders_total_chk` CHECK (`total` > 0);

ALTER TABLE `purchase_orders`
  ADD CONSTRAINT `purchase_orders_chk` CHECK (`total` > 0 AND (`expected_date` IS NULL OR `expected_date` >= `order_date`));

ALTER TABLE `salary_structures`
  ADD CONSTRAINT `salary_structures_chk` CHECK (`basic` >= 0 AND `allowances` >= 0);

ALTER TABLE `salary_records`
  ADD CONSTRAINT `salary_records_amounts_chk` CHECK (`gross` >= 0 AND `incentives` >= 0 AND `unpaid_leave` >= 0 AND `tds` >= 0 AND `advance_recovery` >= 0),
  ADD CONSTRAINT `salary_records_net_chk` CHECK (`expense` >= 0 AND `net` >= 0 AND `paid` >= 0 AND `paid` <= `net`),
  ADD CONSTRAINT `salary_records_active_chk` CHECK ((`status` = 'VOID' AND `active_month` IS NULL) OR (`status` <> 'VOID' AND `active_month` = `month`));

ALTER TABLE `salary_payments`
  ADD CONSTRAINT `salary_payments_amount_chk` CHECK (`amount` > 0);

ALTER TABLE `employee_advances`
  ADD CONSTRAINT `employee_advances_amount_chk` CHECK (`amount` > 0);

ALTER TABLE `software_subscriptions`
  ADD CONSTRAINT `software_subscriptions_chk` CHECK (`amount` > 0 AND `amount_inr` > 0 AND `renewal_date` >= `start_date`);

-- An accrued salary record's amounts are posted: only the paid amount and void fields may change.
CREATE TRIGGER `salary_records_before_update` BEFORE UPDATE ON `salary_records`
FOR EACH ROW
BEGIN
  IF OLD.`status` = 'VOID' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: a void salary record cannot be changed';
  END IF;
  IF OLD.`status` = 'ACCRUED' AND NOT (NEW.`gross` <=> OLD.`gross` AND NEW.`incentives` <=> OLD.`incentives`
      AND NEW.`unpaid_leave` <=> OLD.`unpaid_leave` AND NEW.`tds` <=> OLD.`tds`
      AND NEW.`advance_recovery` <=> OLD.`advance_recovery` AND NEW.`expense` <=> OLD.`expense`
      AND NEW.`net` <=> OLD.`net` AND NEW.`employee_id` <=> OLD.`employee_id` AND NEW.`month` <=> OLD.`month`
      AND NEW.`journal_entry_id` <=> OLD.`journal_entry_id`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: an accrued salary cannot be edited; void and re-accrue it';
  END IF;
END;

CREATE TRIGGER `salary_records_before_delete` BEFORE DELETE ON `salary_records`
FOR EACH ROW
BEGIN
  IF OLD.`status` <> 'DRAFT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: only draft salary records can be deleted';
  END IF;
END;

-- Posted salary payments and advances change only by voiding (once).
CREATE TRIGGER `salary_payments_before_update` BEFORE UPDATE ON `salary_payments`
FOR EACH ROW
BEGIN
  IF OLD.`status` = 'VOID' OR NOT (NEW.`amount` <=> OLD.`amount` AND NEW.`salary_record_id` <=> OLD.`salary_record_id`
      AND NEW.`payment_date` <=> OLD.`payment_date` AND NEW.`bank_account_id` <=> OLD.`bank_account_id`
      AND NEW.`journal_entry_id` <=> OLD.`journal_entry_id`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: a salary payment can only be voided';
  END IF;
END;

CREATE TRIGGER `salary_payments_before_delete` BEFORE DELETE ON `salary_payments`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: salary payments cannot be deleted; void them instead';
END;

CREATE TRIGGER `employee_advances_before_update` BEFORE UPDATE ON `employee_advances`
FOR EACH ROW
BEGIN
  IF OLD.`status` = 'VOID' OR NOT (NEW.`amount` <=> OLD.`amount` AND NEW.`employee_id` <=> OLD.`employee_id`
      AND NEW.`advance_date` <=> OLD.`advance_date` AND NEW.`bank_account_id` <=> OLD.`bank_account_id`
      AND NEW.`journal_entry_id` <=> OLD.`journal_entry_id`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: an advance can only be voided';
  END IF;
END;

CREATE TRIGGER `employee_advances_before_delete` BEFORE DELETE ON `employee_advances`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: advances cannot be deleted; void them instead';
END;
