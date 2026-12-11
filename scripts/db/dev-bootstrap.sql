-- BusinessOS: local development database bootstrap (MySQL 8.0+)
--
-- Run ONCE as a MySQL administrative user (e.g. root).
-- 1. Copy this file to  scripts/db/dev-bootstrap.local.sql  (git-ignored).
-- 2. In the copy, replace CHANGE_ME_DEV_PASSWORD with a strong password.
-- 3. Run:  "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -u root -p < scripts/db/dev-bootstrap.local.sql
-- 4. Put the same password in apps/api/.env (DATABASE_URL, SHADOW_DATABASE_URL, TEST_DATABASE_URL).
--
-- Never commit the copy that contains the real password.
-- This script is for DEVELOPMENT ONLY. Production users and grants are defined in docs/DEPLOYMENT.md (Phase 9).

CREATE DATABASE IF NOT EXISTS businessos_dev    CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE IF NOT EXISTS businessos_test   CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE IF NOT EXISTS businessos_shadow CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE USER IF NOT EXISTS 'businessos'@'localhost' IDENTIFIED BY 'CHANGE_ME_DEV_PASSWORD';
CREATE USER IF NOT EXISTS 'businessos'@'127.0.0.1' IDENTIFIED BY 'CHANGE_ME_DEV_PASSWORD';

-- Full rights on the three BusinessOS databases only (needed for Prisma migrations,
-- the explicit shadow database, and resetting the test database).
GRANT ALL PRIVILEGES ON businessos_dev.*    TO 'businessos'@'localhost', 'businessos'@'127.0.0.1';
GRANT ALL PRIVILEGES ON businessos_test.*   TO 'businessos'@'localhost', 'businessos'@'127.0.0.1';
GRANT ALL PRIVILEGES ON businessos_shadow.* TO 'businessos'@'localhost', 'businessos'@'127.0.0.1';

-- Ledger immutability is enforced with BEFORE UPDATE/DELETE triggers (ARCHITECTURE ADR-008).
-- With binary logging enabled (the MySQL 8 default), a non-SUPER user can only create
-- triggers if log_bin_trust_function_creators = 1. This is a server-wide DEV setting.
-- Comment it out if you prefer to create triggers as root instead.
SET PERSIST log_bin_trust_function_creators = 1;

FLUSH PRIVILEGES;
