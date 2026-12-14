/**
 * Deterministic, idempotent seed (safe to run repeatedly).
 * - Upserts the permission catalogue and the SUPER_ADMIN role (granted every permission).
 * - Ensures the single company_settings row exists.
 * - Creates the bootstrap Super Admin ONLY when no users exist, from BOOTSTRAP_ADMIN_* env vars.
 *   The account must change its password at first sign-in.
 */
import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import {
  ALL_PERMISSIONS,
  PERMISSION_DESCRIPTIONS,
  SUPER_ADMIN_ROLE,
  checkPasswordPolicy,
  emailSchema,
} from '@businessos/shared';
import { createDb, type Tx } from '../src/lib/db.js';
import {
  CHART_OF_ACCOUNTS,
  VERTICALS,
  proposedNote,
} from '../src/modules/ledger/chart-of-accounts.js';
import { hashPassword } from '../src/lib/password.js';

export async function seedReferenceData(tx: Tx): Promise<void> {
  for (const key of ALL_PERMISSIONS) {
    await tx.permission.upsert({
      where: { key },
      create: { key, description: PERMISSION_DESCRIPTIONS[key] },
      update: { description: PERMISSION_DESCRIPTIONS[key] },
    });
  }

  const role = await tx.role.upsert({
    where: { key: SUPER_ADMIN_ROLE },
    create: {
      key: SUPER_ADMIN_ROLE,
      name: 'Super Admin',
      description: 'Full access to BusinessOS',
      isSystem: true,
    },
    update: { name: 'Super Admin', isSystem: true },
  });
  await tx.rolePermission.createMany({
    data: ALL_PERMISSIONS.map((permissionKey) => ({ roleId: role.id, permissionKey })),
    skipDuplicates: true,
  });

  await tx.companySettings.upsert({
    where: { id: 1 },
    create: { id: 1, legalName: 'SHM Technologies', displayName: 'SHM Technologies' },
    update: {},
  });

  await seedChartOfAccounts(tx);
  // Configurable project types (Spec Part D §5); existing ones are never renamed or removed.
  for (const name of PROJECT_TYPES) {
    await tx.projectType.upsert({ where: { name }, create: { name }, update: {} });
  }
}

const PROJECT_TYPES = [
  'AI CCTV / video analytics',
  'CCTV installation',
  'Access control',
  'Network and server infrastructure',
  'Fire / security systems',
  'Custom software / automation',
  'Other industrial work',
];

/**
 * Creates missing starter accounts, role mappings and business verticals. Existing rows are
 * never modified, so renames and renumbering done in the app are preserved.
 */
export async function seedChartOfAccounts(tx: Tx): Promise<void> {
  const idByCode = new Map<string, string>();
  for (const a of CHART_OF_ACCOUNTS) {
    const existing = await tx.account.findUnique({ where: { code: a.code }, select: { id: true } });
    if (existing) {
      idByCode.set(a.code, existing.id);
      continue;
    }
    const parentId = a.parent ? idByCode.get(a.parent) : undefined;
    if (a.parent && !parentId)
      throw new Error(`Seed order: parent ${a.parent} must precede ${a.code}`);
    const created = await tx.account.create({
      data: {
        code: a.code,
        name: a.name,
        accountType: a.type,
        parentId: parentId ?? null,
        isGroup: a.group ?? false,
        isSystem: true,
        isCashAccount: a.cash ?? false,
        cashFlowCategory: a.cashFlow ?? (a.cash ? 'CASH' : 'OPERATING'),
        description: a.proposed ? proposedNote : null,
      },
      select: { id: true },
    });
    idByCode.set(a.code, created.id);
  }

  for (const a of CHART_OF_ACCOUNTS) {
    for (const role of a.roles ?? []) {
      const accountId = idByCode.get(a.code);
      if (!accountId) continue;
      const mapped = await tx.accountRoleLink.findUnique({ where: { role } });
      if (!mapped) await tx.accountRoleLink.create({ data: { role, accountId } });
    }
  }

  // Seeded cash-type accounts (1000 Cash, 1010 Bank) get banking records so payments can use them.
  for (const a of CHART_OF_ACCOUNTS.filter((x) => x.cash)) {
    const accountId = idByCode.get(a.code);
    if (!accountId) continue;
    const exists = await tx.bankAccount.findUnique({ where: { accountId } });
    if (!exists)
      await tx.bankAccount.create({
        data: { accountId, kind: a.code === '1000' ? 'CASH' : 'BANK' },
      });
  }

  for (const v of VERTICALS) {
    const revenueAccountId = idByCode.get(v.revenueCode);
    if (!revenueAccountId) continue;
    const exists = await tx.businessVertical.findUnique({ where: { key: v.key } });
    if (!exists)
      await tx.businessVertical.create({ data: { key: v.key, name: v.name, revenueAccountId } });
  }
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const db = createDb(url, 2);

  try {
    await db.$transaction(async (tx) => seedReferenceData(tx), {
      timeout: 120_000,
      maxWait: 30_000,
    });
    console.log(
      `Seeded ${ALL_PERMISSIONS.length} permissions, ${SUPER_ADMIN_ROLE} role, company settings and ${CHART_OF_ACCOUNTS.length} starter accounts.`,
    );

    if ((await db.user.count()) > 0) {
      console.log('Users already exist; bootstrap admin not created.');
      return;
    }

    const email = emailSchema.safeParse(process.env.BOOTSTRAP_ADMIN_EMAIL ?? '');
    const name = (process.env.BOOTSTRAP_ADMIN_NAME ?? '').trim();
    const password = process.env.BOOTSTRAP_ADMIN_PASSWORD ?? '';
    if (!email.success || !name || !password) {
      throw new Error(
        'No users exist. Set BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_NAME and BOOTSTRAP_ADMIN_PASSWORD to create the Super Admin.',
      );
    }
    const problems = checkPasswordPolicy(password, { email: email.data });
    if (problems.length > 0) throw new Error(`BOOTSTRAP_ADMIN_PASSWORD: ${problems.join(' ')}`);

    const passwordHash = await hashPassword(password);
    await db.$transaction(async (tx) => {
      const role = await tx.role.findUniqueOrThrow({ where: { key: SUPER_ADMIN_ROLE } });
      const user = await tx.user.create({
        data: { email: email.data, name, passwordHash, mustChangePassword: true },
      });
      await tx.userRole.create({ data: { userId: user.id, roleId: role.id } });
      await tx.auditLog.create({
        data: {
          action: 'user.bootstrap_admin_created',
          entityType: 'user',
          entityId: user.id,
          actorUserId: null,
        },
      });
    });
    console.log(
      `Created Super Admin ${email.data}. A password change is required at first sign-in.`,
    );
    console.log('Remove BOOTSTRAP_ADMIN_PASSWORD from .env now.');
  } finally {
    await db.$disconnect();
  }
}

// Run only when executed directly (the test suite imports seedReferenceData).
const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
