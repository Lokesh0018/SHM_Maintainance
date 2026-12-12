import { addDays, businessToday, FINAL_SUBSCRIPTION_STATUSES } from '@businessos/shared';
import type { Db } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import {
  createNotifications,
  type NewNotification,
} from '../notifications/notifications.service.js';
import { addContractEvent } from './amc.service.js';

export const AMC_DUE_JOB = 'amc.due_and_expiry';

/**
 * Daily-safe AMC housekeeping (idempotent: notifications are keyed by contract and date):
 * manual cycles due within 7 days, contracts ending within 30 days, and contracts past their end
 * date with no live mandate are marked EXPIRED. Nothing here posts to the ledger.
 */
export async function runAmcDueJob(
  db: Db,
  today = businessToday(),
): Promise<{ due: number; ending: number; expired: number }> {
  const notes: NewNotification[] = [];
  const due = await db.maintenanceContract.findMany({
    where: {
      status: 'ACTIVE',
      billingMethod: 'MANUAL',
      nextBillingDate: { lte: dateFromIso(addDays(today, 7)) },
    },
    include: { client: { select: { name: true } } },
  });
  for (const c of due) {
    const date = c.nextBillingDate ? isoFromDate(c.nextBillingDate) : today;
    notes.push({
      type: 'amc.cycle_due',
      severity: date < today ? 'WARNING' : 'INFO',
      title: `Invoice due · ${c.contractNumber} · ${c.client.name}`,
      body: `The cycle starting ${date} has not been invoiced yet.`,
      linkPath: `/amc/contracts/${c.id}`,
      entityType: 'maintenance_contract',
      entityId: c.id,
      dedupeKey: `amc:due:${c.id}:${date}`,
    });
  }

  const ending = await db.maintenanceContract.findMany({
    where: {
      status: 'ACTIVE',
      endDate: { gte: dateFromIso(today), lte: dateFromIso(addDays(today, 30)) },
    },
    include: { client: { select: { name: true } } },
  });
  for (const c of ending) {
    const end = c.endDate ? isoFromDate(c.endDate) : today;
    notes.push({
      type: 'amc.contract_ending',
      severity: 'INFO',
      title: `Contract ending · ${c.contractNumber} · ${c.client.name}`,
      body: `Ends on ${end}.${c.autoRenew ? ' Marked for auto-renewal: extend the end date to continue.' : ' Renew it or let it expire.'}`,
      linkPath: `/amc/contracts/${c.id}`,
      entityType: 'maintenance_contract',
      entityId: c.id,
      dedupeKey: `amc:ending:${c.id}:${end}`,
    });
  }

  const ended = await db.maintenanceContract.findMany({
    where: { status: { in: ['ACTIVE', 'PAUSED'] }, endDate: { lt: dateFromIso(today) } },
    include: { subscriptions: true },
  });
  let expired = 0;
  for (const c of ended) {
    if (c.subscriptions.some((s) => !FINAL_SUBSCRIPTION_STATUSES.includes(s.status))) continue;
    await db.$transaction(async (tx) => {
      const updated = await tx.maintenanceContract.updateMany({
        where: { id: c.id, status: { in: ['ACTIVE', 'PAUSED'] } },
        data: { status: 'EXPIRED', nextBillingDate: null },
      });
      if (updated.count === 1) {
        expired++;
        await addContractEvent(
          tx,
          c.id,
          'STATUS_EXPIRED',
          'The end date has passed.',
          'SYSTEM',
          null,
        );
      }
    });
  }
  await createNotifications(db, notes);
  return { due: due.length, ending: ending.length, expired };
}
