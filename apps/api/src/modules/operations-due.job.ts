import { addDays, businessToday } from '@businessos/shared';
import type { Db } from '../lib/db.js';
import { dateFromIso, isoFromDate } from '../lib/dates.js';
import {
  createNotifications,
  type NewNotification,
} from './notifications/notifications.service.js';

export const OPERATIONS_DUE_JOB = 'operations.due_reminders';

/**
 * Idempotent reminders (one notification per record and date): marketing renewals within 30 days,
 * project milestones and training installments due within 7 days that are not yet invoiced.
 * Nothing here posts to the ledger.
 */
export async function runOperationsDueJob(
  db: Db,
  today = businessToday(),
): Promise<Record<string, number>> {
  const notes: NewNotification[] = [];
  const renewals = await db.marketingContract.findMany({
    where: {
      status: 'ACTIVE',
      renewalDate: { gte: dateFromIso(today), lte: dateFromIso(addDays(today, 30)) },
    },
    include: { client: { select: { name: true } } },
  });
  for (const c of renewals) {
    const date = c.renewalDate ? isoFromDate(c.renewalDate) : today;
    notes.push({
      type: 'marketing.renewal_due',
      severity: 'INFO',
      title: `Marketing renewal · ${c.contractNumber} · ${c.client.name}`,
      body: `${c.packageName} renews on ${date}.`,
      linkPath: `/marketing/contracts/${c.id}`,
      entityType: 'marketing_contract',
      entityId: c.id,
      dedupeKey: `marketing:renewal:${c.id}:${date}`,
    });
  }
  const horizon = dateFromIso(addDays(today, 7));
  const milestones = await db.projectMilestone.findMany({
    where: {
      invoiceId: null,
      dueDate: { lte: horizon },
      project: { status: { in: ['PLANNED', 'ACTIVE'] } },
    },
    include: { project: { include: { client: { select: { name: true } } } } },
  });
  for (const ms of milestones) {
    const date = ms.dueDate ? isoFromDate(ms.dueDate) : today;
    notes.push({
      type: 'project.milestone_due',
      severity: date < today ? 'WARNING' : 'INFO',
      title: `Milestone due · ${ms.project.projectNumber} · ${ms.project.client.name}`,
      body: `"${ms.name}" is due on ${date} and not invoiced yet.`,
      linkPath: `/projects/${ms.projectId}`,
      entityType: 'project',
      entityId: ms.projectId,
      dedupeKey: `project:milestone:${ms.id}:${date}`,
    });
  }
  const installments = await db.enrollmentInstallment.findMany({
    where: { invoiceId: null, dueDate: { lte: horizon }, enrollment: { status: 'ACTIVE' } },
    include: { enrollment: { include: { student: true, batch: true } } },
  });
  for (const i of installments) {
    const date = isoFromDate(i.dueDate);
    notes.push({
      type: 'training.installment_due',
      severity: date < today ? 'WARNING' : 'INFO',
      title: `Installment due · ${i.enrollment.student.name} · ${i.enrollment.batch.name}`,
      body: `Installment ${String(i.seq)} is due on ${date} and not invoiced yet.`,
      linkPath: `/training/batches/${i.enrollment.batchId}`,
      entityType: 'training_batch',
      entityId: i.enrollment.batchId,
      dedupeKey: `training:installment:${i.id}:${date}`,
    });
  }
  const software = await db.softwareSubscription.findMany({
    where: { status: 'ACTIVE', renewalDate: { lte: horizon } },
  });
  for (const sw of software) {
    const date = isoFromDate(sw.renewalDate);
    notes.push({
      type: 'software.renewal_due',
      severity: date < today ? 'WARNING' : 'INFO',
      title: `Software renewal · ${sw.provider} ${sw.product}`,
      body: `Renews on ${date}${sw.autoRenew ? ' (auto-renew)' : ''}. Record the renewal and its bill.`,
      linkPath: '/software',
      entityType: 'software_subscription',
      entityId: sw.id,
      dedupeKey: `software:renewal:${sw.id}:${date}`,
    });
  }
  const followUps = await db.lead.findMany({
    where: { nextFollowUp: { lte: dateFromIso(today) }, status: { notIn: ['WON', 'LOST'] } },
  });
  for (const l of followUps) {
    const date = l.nextFollowUp ? isoFromDate(l.nextFollowUp) : today;
    notes.push({
      type: 'crm.follow_up_due',
      severity: date < today ? 'WARNING' : 'INFO',
      title: `Follow up · ${l.companyName}`,
      body: `${l.title} (${l.leadNumber}) — follow-up was due ${date}.`,
      linkPath: `/sales/leads/${l.id}`,
      entityType: 'lead',
      entityId: l.id,
      dedupeKey: `crm:follow-up:${l.id}:${date}`,
    });
  }
  await createNotifications(db, notes);
  return {
    renewals: renewals.length,
    milestones: milestones.length,
    installments: installments.length,
    software: software.length,
    followUps: followUps.length,
  };
}
