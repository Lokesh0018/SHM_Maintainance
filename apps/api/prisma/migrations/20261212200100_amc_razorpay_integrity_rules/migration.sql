-- AMC and Razorpay integrity rules (Phase 5).

ALTER TABLE `maintenance_plans`
  ADD CONSTRAINT `maintenance_plans_price_chk` CHECK (`price` > 0),
  ADD CONSTRAINT `maintenance_plans_tax_rate_chk` CHECK (`tax_rate` >= 0 AND `tax_rate` <= 100);

ALTER TABLE `maintenance_contracts`
  ADD CONSTRAINT `maintenance_contracts_price_chk` CHECK (`agreed_price` > 0),
  ADD CONSTRAINT `maintenance_contracts_tax_rate_chk` CHECK (`tax_rate` >= 0 AND `tax_rate` <= 100),
  ADD CONSTRAINT `maintenance_contracts_dates_chk` CHECK (`end_date` IS NULL OR `end_date` >= `start_date`);

ALTER TABLE `subscriptions`
  ADD CONSTRAINT `subscriptions_mode_chk` CHECK (`mode` IN ('test', 'live')),
  ADD CONSTRAINT `subscriptions_counts_chk` CHECK (`total_count` > 0 AND `paid_count` >= 0 AND `failed_payment_count` >= 0),
  ADD CONSTRAINT `subscriptions_amount_chk` CHECK (`cycle_amount` > 0);

ALTER TABLE `razorpay_plans`
  ADD CONSTRAINT `razorpay_plans_mode_chk` CHECK (`mode` IN ('test', 'live')),
  ADD CONSTRAINT `razorpay_plans_amount_chk` CHECK (`amount_paise` >= 100);

ALTER TABLE `subscription_billing_cycles`
  ADD CONSTRAINT `billing_cycles_period_chk` CHECK (`period_end` >= `period_start`),
  ADD CONSTRAINT `billing_cycles_source_chk` CHECK (`source` IN ('MANUAL', 'RAZORPAY')),
  ADD CONSTRAINT `billing_cycles_no_chk` CHECK (`cycle_no` > 0);

ALTER TABLE `razorpay_events`
  ADD CONSTRAINT `razorpay_events_mode_chk` CHECK (`mode` IN ('test', 'live')),
  ADD CONSTRAINT `razorpay_events_attempts_chk` CHECK (`attempts` >= 0);

ALTER TABLE `razorpay_payments`
  ADD CONSTRAINT `razorpay_payments_amount_chk` CHECK (`amount` > 0);

ALTER TABLE `razorpay_settlements`
  ADD CONSTRAINT `razorpay_settlements_posted_chk` CHECK (`status` <> 'POSTED' OR (`journal_entry_id` IS NOT NULL AND `bank_account_id` IS NOT NULL));

-- Contract history is append-only.
CREATE TRIGGER `contract_events_before_update` BEFORE UPDATE ON `contract_events`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: contract history cannot be changed';
END;

CREATE TRIGGER `contract_events_before_delete` BEFORE DELETE ON `contract_events`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: contract history cannot be deleted';
END;

-- A verified webhook payload is evidence: it can never be altered or deleted.
CREATE TRIGGER `razorpay_events_before_update` BEFORE UPDATE ON `razorpay_events`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`event_id` <=> OLD.`event_id` AND NEW.`event_type` <=> OLD.`event_type`
      AND NEW.`payload` <=> OLD.`payload` AND NEW.`payload_sha256` <=> OLD.`payload_sha256`
      AND NEW.`provider_created_at` <=> OLD.`provider_created_at` AND NEW.`received_at` <=> OLD.`received_at`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: a received webhook payload cannot be changed';
  END IF;
END;

CREATE TRIGGER `razorpay_events_before_delete` BEFORE DELETE ON `razorpay_events`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: received webhook events cannot be deleted';
END;

-- The provider payment of a recorded receipt never changes; a posted settlement is final.
CREATE TRIGGER `razorpay_payments_before_update` BEFORE UPDATE ON `razorpay_payments`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`provider_payment_id` <=> OLD.`provider_payment_id` AND NEW.`payment_id` <=> OLD.`payment_id`
      AND NEW.`amount` <=> OLD.`amount`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: a recorded gateway payment cannot be changed';
  END IF;
  IF OLD.`settlement_id` IS NOT NULL AND NOT (NEW.`settlement_id` <=> OLD.`settlement_id`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: a settled payment cannot be moved to another settlement';
  END IF;
END;

CREATE TRIGGER `razorpay_settlements_before_update` BEFORE UPDATE ON `razorpay_settlements`
FOR EACH ROW
BEGIN
  IF OLD.`status` = 'POSTED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: a posted settlement cannot be changed';
  END IF;
END;
