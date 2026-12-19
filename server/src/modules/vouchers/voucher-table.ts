import type { Logger } from 'pino';
import type { Db } from '../../lib/db.js';

/**
 * Creates the payment_vouchers table when it is missing.
 *
 * Production on shared hosting has no migration step in its deploy, and its pending migrations
 * include one that drops tables (20261216120000_remove_unused_modules), which must stay an explicit
 * operator decision. So this one additive table is created here instead. Nothing runs when the
 * table exists, so a rows-only database user (VPS setup) is never asked for CREATE.
 *
 * The statement is the same as prisma/migrations/20261219100000_payment_vouchers; keep them in step.
 */
export async function ensureVoucherTable(db: Db, logger: Logger): Promise<void> {
  try {
    const rows = await db.$queryRaw<{ n: bigint | number }[]>`
      SELECT COUNT(*) AS n FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name = 'payment_vouchers'`;
    if (Number(rows[0]?.n ?? 0) > 0) return;
    await db.$executeRaw`CREATE TABLE IF NOT EXISTS \`payment_vouchers\` (
    \`id\` CHAR(36) NOT NULL,
    \`voucher_number\` VARCHAR(32) NOT NULL,
    \`voucher_date\` DATE NOT NULL,
    \`amount\` DECIMAL(15, 2) NOT NULL,
    \`amount_in_words\` VARCHAR(400) NOT NULL,
    \`paid_to\` VARCHAR(160) NOT NULL,
    \`client_id\` CHAR(36) NULL,
    \`whatsapp_number\` VARCHAR(20) NULL,
    \`on_account_of\` VARCHAR(500) NOT NULL,
    \`prepared_by\` VARCHAR(120) NOT NULL,
    \`received_by\` VARCHAR(120) NULL,
    \`share_token\` CHAR(32) NOT NULL,
    \`created_by_id\` CHAR(36) NOT NULL,
    \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    \`updated_at\` DATETIME(3) NOT NULL,

    UNIQUE INDEX \`payment_vouchers_voucher_number_key\`(\`voucher_number\`),
    UNIQUE INDEX \`payment_vouchers_share_token_key\`(\`share_token\`),
    INDEX \`payment_vouchers_voucher_date_idx\`(\`voucher_date\`),
    INDEX \`payment_vouchers_paid_to_idx\`(\`paid_to\`),
    PRIMARY KEY (\`id\`),
    CONSTRAINT \`payment_vouchers_client_id_fkey\` FOREIGN KEY (\`client_id\`) REFERENCES \`clients\`(\`id\`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT \`payment_vouchers_created_by_id_fkey\` FOREIGN KEY (\`created_by_id\`) REFERENCES \`users\`(\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`;
    logger.info('Created the payment_vouchers table');
  } catch (err) {
    logger.error({ err }, 'Could not create the payment_vouchers table; vouchers will not work');
  }
}
