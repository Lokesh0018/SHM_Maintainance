import {
  Decimal,
  addMonths,
  businessToday,
  daysBetween,
  intervalMonths,
  normaliseCost,
  toMoneyString,
  type SoftwareDto,
  type SoftwareRegisterDto,
  type softwareInputSchema,
  type softwareRenewSchema,
} from '@businessos/shared';
import type { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Db, Tx } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { Errors } from '../../lib/errors.js';
import { recordAudit, toAuditJson } from '../audit/audit.service.js';
import { m } from '../documents/document-lines.js';
import type { PostingActor } from '../ledger/posting.service.js';
import { createBillDraft } from '../purchasing/bills.service.js';

type Input = z.output<typeof softwareInputSchema>;
const POSTED = ['OPEN', 'PARTIALLY_PAID', 'PAID'] as const;

async function assertRefs(tx: Tx, input: Input) {
  if (input.vendorId && !(await tx.vendor.findUnique({ where: { id: input.vendorId } })))
    throw Errors.validation([{ path: 'vendorId', message: 'Vendor not found.' }]);
  if (input.projectId && !(await tx.project.findUnique({ where: { id: input.projectId } })))
    throw Errors.validation([{ path: 'projectId', message: 'Project not found.' }]);
  if (
    input.verticalId &&
    !(await tx.businessVertical.findUnique({ where: { id: input.verticalId } }))
  )
    throw Errors.validation([{ path: 'verticalId', message: 'Business line not found.' }]);
}

export async function saveSoftware(
  tx: Tx,
  id: string | null,
  input: Input,
  actor: PostingActor,
): Promise<string> {
  await assertRefs(tx, input);
  const data = {
    provider: input.provider,
    product: input.product,
    plan: input.plan,
    accountOwner: input.accountOwner,
    amount: input.amount,
    currency: input.currency,
    amountInr: input.currency === 'INR' ? input.amount : (input.amountInr ?? input.amount),
    billingInterval: input.billingInterval,
    startDate: dateFromIso(input.startDate),
    renewalDate: dateFromIso(input.renewalDate),
    paymentMethod: input.paymentMethod,
    vendorId: input.vendorId,
    verticalId: input.verticalId,
    projectId: input.projectId,
    autoRenew: input.autoRenew,
    status: input.status,
    cancelledOn: input.status === 'CANCELLED' ? dateFromIso(businessToday()) : null,
    notes: input.notes,
  };
  if (id) {
    const before = await tx.softwareSubscription.findUnique({ where: { id } });
    if (!before) throw Errors.notFound('Subscription');
    await tx.softwareSubscription.update({
      where: { id },
      data: {
        ...data,
        cancelledOn: input.status === 'CANCELLED' ? (before.cancelledOn ?? data.cancelledOn) : null,
      },
    });
  } else id = (await tx.softwareSubscription.create({ data })).id;
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'software.saved',
      entityType: 'software_subscription',
      entityId: id,
      after: toAuditJson(input),
    },
    actor.meta,
  );
  return id;
}

/**
 * Records a renewal: moves the renewal date one interval forward and, optionally, creates a DRAFT
 * vendor bill for the user to check and record (the bill posts the expense, not this action).
 */
export async function renewSoftware(
  tx: Tx,
  id: string,
  input: z.output<typeof softwareRenewSchema>,
  actor: PostingActor,
): Promise<{ billId: string | null }> {
  await tx.$queryRaw`SELECT id FROM software_subscriptions WHERE id = ${id} FOR UPDATE`;
  const s = await tx.softwareSubscription.findUnique({ where: { id } });
  if (!s) throw Errors.notFound('Subscription');
  if (s.status === 'CANCELLED') throw Errors.businessRule('This subscription is cancelled.');
  const interval = s.billingInterval as SoftwareDto['billingInterval'];
  const next = addMonths(isoFromDate(s.renewalDate), intervalMonths(interval));
  let billId: string | null = null;
  if (input.createBill) {
    if (!s.vendorId)
      throw Errors.validation([
        { path: 'vendorBillNumber', message: 'Set the vendor on the subscription first.' },
      ]);
    billId = await createBillDraft(
      tx,
      {
        vendorId: s.vendorId,
        vendorBillNumber: input.vendorBillNumber ?? '',
        billDate: input.renewedOn,
        dueDate: input.renewedOn,
        notes: `${s.provider} ${s.product} renewal (${isoFromDate(s.renewalDate)} → ${next})`,
        lines: [
          {
            description: `${s.provider} ${s.product}${s.plan ? ` · ${s.plan}` : ''} · ${interval.toLowerCase()}`,
            quantity: '1',
            unitPrice: m(s.amountInr),
            discount: '0',
            taxType: 'NONE',
            taxRate: '0',
            accountId: input.expenseAccountId ?? '',
          },
        ],
      },
      actor,
    );
    await tx.vendorBill.update({ where: { id: billId }, data: { softwareSubscriptionId: id } });
  }
  await tx.softwareSubscription.update({
    where: { id },
    data: { renewalDate: dateFromIso(next), status: 'ACTIVE' },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'software.renewed',
      entityType: 'software_subscription',
      entityId: id,
      metadata: { from: isoFromDate(s.renewalDate), to: next, renewedOn: input.renewedOn, billId },
    },
    actor.meta,
  );
  return { billId };
}

/** Register with monthly and annual INR equivalents; actual spend comes from linked bills. */
export async function softwareRegister(db: Db): Promise<SoftwareRegisterDto> {
  const rows = await db.softwareSubscription.findMany({
    include: {
      vendor: { select: { id: true, name: true } },
      project: { select: { id: true, name: true } },
      bills: true,
    },
    orderBy: [{ status: 'asc' }, { renewalDate: 'asc' }],
  });
  const today = businessToday();
  const yearAgo = addMonths(today, -12);
  const items: SoftwareDto[] = rows.map(
    (
      s: Prisma.SoftwareSubscriptionGetPayload<{
        include: {
          vendor: { select: { id: true; name: true } };
          project: { select: { id: true; name: true } };
          bills: true;
        };
      }>,
    ) => {
      const interval = s.billingInterval as SoftwareDto['billingInterval'];
      const norm = normaliseCost(m(s.amountInr), interval);
      const billed = s.bills
        .filter(
          (b) =>
            (POSTED as readonly string[]).includes(b.status) && isoFromDate(b.billDate) >= yearAgo,
        )
        .reduce((a, b) => a.plus(m(b.total)), new Decimal(0));
      return {
        id: s.id,
        provider: s.provider,
        product: s.product,
        plan: s.plan,
        accountOwner: s.accountOwner,
        amount: m(s.amount),
        currency: s.currency,
        amountInr: m(s.amountInr),
        billingInterval: interval,
        monthlyInr: norm.monthly,
        annualInr: norm.annual,
        startDate: isoFromDate(s.startDate),
        renewalDate: isoFromDate(s.renewalDate),
        daysToRenewal: daysBetween(today, isoFromDate(s.renewalDate)),
        paymentMethod: s.paymentMethod as SoftwareDto['paymentMethod'],
        vendor: s.vendor,
        verticalId: s.verticalId,
        project: s.project,
        autoRenew: s.autoRenew,
        status: s.status,
        cancelledOn: s.cancelledOn ? isoFromDate(s.cancelledOn) : null,
        notes: s.notes,
        billed12m: toMoneyString(billed),
      };
    },
  );
  const active = items.filter((i) => i.status === 'ACTIVE');
  const sum = (k: 'monthlyInr' | 'annualInr' | 'billed12m', list = active) =>
    toMoneyString(list.reduce((a, i) => a.plus(i[k]), new Decimal(0)));
  return {
    items,
    totals: {
      activeCount: active.length,
      monthlyInr: sum('monthlyInr'),
      annualInr: sum('annualInr'),
      billed12m: sum('billed12m', items),
    },
  };
}
