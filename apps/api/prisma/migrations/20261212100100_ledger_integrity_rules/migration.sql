-- ═══════════════════════════════════════════════════════════════════════════
-- Ledger integrity (docs/ACCOUNTING_RULES.md §5, ADR-008). Defence in depth: the posting
-- service enforces the same rules; these make them hold even for direct SQL access.
-- ═══════════════════════════════════════════════════════════════════════════

-- I3: each line has non-negative amounts and exactly one positive side.
ALTER TABLE `journal_lines`
  ADD CONSTRAINT `journal_lines_debit_nonneg_chk` CHECK (`debit` >= 0),
  ADD CONSTRAINT `journal_lines_credit_nonneg_chk` CHECK (`credit` >= 0),
  ADD CONSTRAINT `journal_lines_one_side_chk` CHECK ((`debit` > 0 AND `credit` = 0) OR (`credit` > 0 AND `debit` = 0));

ALTER TABLE `journal_entries`
  ADD CONSTRAINT `journal_entries_total_nonneg_chk` CHECK (`total_debit` >= 0),
  ADD CONSTRAINT `journal_entries_posted_number_chk` CHECK (`status` = 'DRAFT' OR (`entry_number` IS NOT NULL AND `posted_at` IS NOT NULL));

ALTER TABLE `number_sequences`
  ADD CONSTRAINT `number_sequences_positive_chk` CHECK (`next_value` >= 1);

ALTER TABLE `accounting_periods`
  ADD CONSTRAINT `accounting_periods_range_chk` CHECK (`end_date` >= `start_date`);

-- Entries are always created as DRAFT; posting is an explicit DRAFT -> POSTED transition.
CREATE TRIGGER `journal_entries_before_insert` BEFORE INSERT ON `journal_entries`
FOR EACH ROW
BEGIN
  IF NEW.`status` <> 'DRAFT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_INTEGRITY: journal entries must be created as DRAFT';
  END IF;
END;

-- I2/I4: posting requires a balanced entry with at least two lines and a period; posted entries
-- are frozen, except the single POSTED -> REVERSED transition that links the reversal.
CREATE TRIGGER `journal_entries_before_update` BEFORE UPDATE ON `journal_entries`
FOR EACH ROW
BEGIN
  DECLARE line_count INT DEFAULT 0;
  DECLARE sum_debit DECIMAL(17, 2) DEFAULT 0;
  DECLARE sum_credit DECIMAL(17, 2) DEFAULT 0;

  IF OLD.`status` = 'REVERSED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: reversed journal entries cannot be changed';
  ELSEIF OLD.`status` = 'POSTED' THEN
    IF NOT (
      NEW.`status` = 'REVERSED'
      AND OLD.`reversed_by_id` IS NULL
      AND NEW.`reversed_by_id` IS NOT NULL
      AND NEW.`entry_number` <=> OLD.`entry_number`
      AND NEW.`entry_date` <=> OLD.`entry_date`
      AND NEW.`description` <=> OLD.`description`
      AND NEW.`source_type` <=> OLD.`source_type`
      AND NEW.`source_id` <=> OLD.`source_id`
      AND NEW.`posting_event` <=> OLD.`posting_event`
      AND NEW.`total_debit` <=> OLD.`total_debit`
      AND NEW.`period_id` <=> OLD.`period_id`
      AND NEW.`reversal_of_id` <=> OLD.`reversal_of_id`
      AND NEW.`posted_at` <=> OLD.`posted_at`
      AND NEW.`posted_by_id` <=> OLD.`posted_by_id`
      AND NEW.`created_by_id` <=> OLD.`created_by_id`
    ) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: posted journal entries cannot be changed; reverse them instead';
    END IF;
  ELSEIF NEW.`status` = 'REVERSED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_INTEGRITY: only posted entries can be reversed';
  ELSEIF NEW.`status` = 'POSTED' THEN
    IF NEW.`period_id` IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_INTEGRITY: posted entries must belong to an accounting period';
    END IF;
    SELECT COUNT(*), COALESCE(SUM(`debit`), 0), COALESCE(SUM(`credit`), 0)
      INTO line_count, sum_debit, sum_credit
      FROM `journal_lines` WHERE `journal_entry_id` = OLD.`id`;
    IF line_count < 2 OR sum_debit <> sum_credit OR sum_debit = 0 OR sum_debit <> NEW.`total_debit` THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_INTEGRITY: entry must have at least two lines and equal, non-zero debits and credits';
    END IF;
  END IF;
END;

CREATE TRIGGER `journal_entries_before_delete` BEFORE DELETE ON `journal_entries`
FOR EACH ROW
BEGIN
  IF OLD.`status` <> 'DRAFT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: posted journal entries cannot be deleted';
  END IF;
END;

-- Lines can only be added, changed or removed while their entry is a DRAFT.
CREATE TRIGGER `journal_lines_before_insert` BEFORE INSERT ON `journal_lines`
FOR EACH ROW
BEGIN
  IF (SELECT `status` FROM `journal_entries` WHERE `id` = NEW.`journal_entry_id`) <> 'DRAFT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: lines can only be added to draft entries';
  END IF;
END;

CREATE TRIGGER `journal_lines_before_update` BEFORE UPDATE ON `journal_lines`
FOR EACH ROW
BEGIN
  IF (SELECT `status` FROM `journal_entries` WHERE `id` = OLD.`journal_entry_id`) <> 'DRAFT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: lines of posted entries cannot be changed';
  END IF;
END;

CREATE TRIGGER `journal_lines_before_delete` BEFORE DELETE ON `journal_lines`
FOR EACH ROW
BEGIN
  IF (SELECT `status` FROM `journal_entries` WHERE `id` = OLD.`journal_entry_id`) <> 'DRAFT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: lines of posted entries cannot be deleted';
  END IF;
END;
