-- Infrastructure integrity rules (Phase 4).

ALTER TABLE `domains`
  ADD CONSTRAINT `domains_dates_chk` CHECK (`registered_on` IS NULL OR `registered_on` <= `expires_on`),
  ADD CONSTRAINT `domains_cost_chk` CHECK (`renewal_cost` IS NULL OR `renewal_cost` >= 0);

ALTER TABLE `hosting_services`
  ADD CONSTRAINT `hosting_services_dates_chk` CHECK (`start_date` IS NULL OR `start_date` <= `expires_on`),
  ADD CONSTRAINT `hosting_services_cost_chk` CHECK (`cost` IS NULL OR `cost` >= 0);

ALTER TABLE `ssl_certificates`
  ADD CONSTRAINT `ssl_certificates_dates_chk` CHECK (`valid_from` IS NULL OR `valid_from` <= `expires_on`);

ALTER TABLE `servers`
  ADD CONSTRAINT `servers_cost_chk` CHECK (`cost` IS NULL OR `cost` >= 0);

ALTER TABLE `credential_refs`
  ADD CONSTRAINT `credential_refs_reference_chk` CHECK (`vault_reference` IS NOT NULL OR `secret_encrypted` IS NOT NULL);

ALTER TABLE `maintenance_logs`
  ADD CONSTRAINT `maintenance_logs_duration_chk` CHECK (`duration_minutes` IS NULL OR `duration_minutes` >= 0);

ALTER TABLE `renewal_events`
  ADD CONSTRAINT `renewal_events_dates_chk` CHECK (`new_expiry` >= `renewed_on`),
  ADD CONSTRAINT `renewal_events_cost_chk` CHECK (`cost` IS NULL OR `cost` >= 0);

ALTER TABLE `attachments`
  ADD CONSTRAINT `attachments_size_chk` CHECK (`size_bytes` > 0);

-- Renewal history is append-only.
CREATE TRIGGER `renewal_events_before_update` BEFORE UPDATE ON `renewal_events`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: renewal history cannot be changed';
END;

CREATE TRIGGER `renewal_events_before_delete` BEFORE DELETE ON `renewal_events`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: renewal history cannot be deleted';
END;

-- Notifications: only the read marker may change after creation.
CREATE TRIGGER `notifications_before_update` BEFORE UPDATE ON `notifications`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`type` <=> OLD.`type` AND NEW.`severity` <=> OLD.`severity` AND NEW.`title` <=> OLD.`title`
      AND NEW.`body` <=> OLD.`body` AND NEW.`dedupe_key` <=> OLD.`dedupe_key` AND NEW.`created_at` <=> OLD.`created_at`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEDGER_IMMUTABLE: only the read state of a notification can change';
  END IF;
END;
