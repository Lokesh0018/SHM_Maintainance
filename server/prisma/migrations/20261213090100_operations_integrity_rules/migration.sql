-- Projects, marketing and training integrity rules (Phase 6).

ALTER TABLE `cost_allocations`
  ADD CONSTRAINT `cost_allocations_amount_chk` CHECK (`amount` > 0),
  ADD CONSTRAINT `cost_allocations_target_chk` CHECK (`target_type` IN ('PROJECT', 'BATCH', 'MARKETING_CONTRACT'));

ALTER TABLE `projects`
  ADD CONSTRAINT `projects_values_chk` CHECK (`contract_value` >= 0 AND (`estimated_cost` IS NULL OR `estimated_cost` >= 0)),
  ADD CONSTRAINT `projects_tax_rate_chk` CHECK (`tax_rate` >= 0 AND `tax_rate` <= 100),
  ADD CONSTRAINT `projects_dates_chk` CHECK (`start_date` IS NULL OR `end_date` IS NULL OR `end_date` >= `start_date`);

ALTER TABLE `project_milestones`
  ADD CONSTRAINT `project_milestones_amount_chk` CHECK (`amount` > 0),
  ADD CONSTRAINT `project_milestones_seq_chk` CHECK (`seq` > 0);

ALTER TABLE `project_team`
  ADD CONSTRAINT `project_team_allocation_chk` CHECK (`allocation_percent` BETWEEN 1 AND 100),
  ADD CONSTRAINT `project_team_dates_chk` CHECK (`from_date` IS NULL OR `to_date` IS NULL OR `to_date` >= `from_date`);

ALTER TABLE `project_revenue_adjustments`
  ADD CONSTRAINT `project_revenue_adjustments_chk` CHECK (`amount` > 0 AND `type` IN ('DEFER', 'RELEASE'));

ALTER TABLE `marketing_contracts`
  ADD CONSTRAINT `marketing_contracts_amounts_chk` CHECK (`service_fee` >= 0 AND `ad_budget` >= 0),
  ADD CONSTRAINT `marketing_contracts_tax_rate_chk` CHECK (`tax_rate` >= 0 AND `tax_rate` <= 100),
  ADD CONSTRAINT `marketing_contracts_dates_chk` CHECK (`end_date` IS NULL OR `end_date` >= `start_date`);

ALTER TABLE `marketing_campaigns`
  ADD CONSTRAINT `marketing_campaigns_budget_chk` CHECK (`budget` >= 0);

ALTER TABLE `client_fund_transactions`
  ADD CONSTRAINT `client_fund_transactions_chk` CHECK (`amount` > 0 AND `type` IN ('DEPOSIT', 'SPEND', 'REFUND'));

ALTER TABLE `courses`
  ADD CONSTRAINT `courses_fee_chk` CHECK (`fee` >= 0 AND `tax_rate` >= 0 AND `tax_rate` <= 100);

ALTER TABLE `training_batches`
  ADD CONSTRAINT `training_batches_chk` CHECK ((`capacity` IS NULL OR `capacity` > 0) AND (`start_date` IS NULL OR `end_date` IS NULL OR `end_date` >= `start_date`));

ALTER TABLE `enrollments`
  ADD CONSTRAINT `enrollments_fee_chk` CHECK (`fee` > 0 AND `tax_rate` >= 0 AND `tax_rate` <= 100);

ALTER TABLE `enrollment_installments`
  ADD CONSTRAINT `enrollment_installments_chk` CHECK (`amount` > 0 AND `seq` > 0);

-- Recognition adjustments are ledger evidence: append-only.
CREATE TRIGGER `project_revenue_adjustments_before_update` BEFORE UPDATE ON `project_revenue_adjustments`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: revenue adjustments cannot be changed; post the opposite adjustment';
END;

CREATE TRIGGER `project_revenue_adjustments_before_delete` BEFORE DELETE ON `project_revenue_adjustments`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: revenue adjustments cannot be deleted';
END;

-- Client fund transactions are posted: only the void marker may change, once.
CREATE TRIGGER `client_fund_transactions_before_update` BEFORE UPDATE ON `client_fund_transactions`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`txn_number` <=> OLD.`txn_number` AND NEW.`contract_id` <=> OLD.`contract_id`
      AND NEW.`type` <=> OLD.`type` AND NEW.`txn_date` <=> OLD.`txn_date` AND NEW.`amount` <=> OLD.`amount`
      AND NEW.`bank_account_id` <=> OLD.`bank_account_id` AND NEW.`journal_entry_id` <=> OLD.`journal_entry_id`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: a posted client fund transaction cannot be changed; void it instead';
  END IF;
  IF OLD.`status` = 'VOID' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: a void client fund transaction cannot be changed';
  END IF;
END;

CREATE TRIGGER `client_fund_transactions_before_delete` BEFORE DELETE ON `client_fund_transactions`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: client fund transactions cannot be deleted; void them instead';
END;
