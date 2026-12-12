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
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const db = createDb(url, 2);

  try {
    await db.$transaction(async (tx) => seedReferenceData(tx));
    console.log(
      `Seeded ${ALL_PERMISSIONS.length} permissions, ${SUPER_ADMIN_ROLE} role and company settings.`,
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
