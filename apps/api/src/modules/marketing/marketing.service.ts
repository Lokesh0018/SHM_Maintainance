import {
  Decimal,
  MARKETING_SERVICES,
  businessToday,
  toMoneyString,
  type ClientFundTxnDto,
  type MarketingDto,
  type MarketingService,
  type MarketingSummaryDto,
  type PaginationMeta,
  type campaignInputSchema,
  type clientFundInputSchema,
  type feeInvoiceSchema,
  type marketingContractInputSchema,
  type marketingListQuerySchema,
} from '@businessos/shared';
import { v7 as uuidv7 } from 'uuid';
import type { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Db, Tx } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { AppError, Errors } from '../../lib/errors.js';
import { recordAudit, toAuditJson } from '../audit/audit.service.js';
import { ledgerBalances } from '../banking/banking.service.js';
import { costTotals, listAllocations } from '../costs/costs.service.js';
import { m } from '../documents/document-lines.js';
import { postEntry, reverseEntry, type PostingActor } from '../ledger/posting.service.js';
import { accountForRole } from '../ledger/roles.service.js';
import { nextFormattedNumber } from '../ledger/sequence.service.js';
import { invoiceFigures, invoicesBySource, issueModuleInvoice } from '../sales/module-invoice.js';

type ContractInput = z.output<typeof marketingContractInputSchema>;
const SOURCE = 'MARKETING_CONTRACT';
const rate = (v: { toString(): string }) => new Decimal(v.toString()).toString();
const iso = (d: Date | null) => (d ? isoFromDate(d) : null);

function audit(tx: Tx, actor: PostingActor, action: string, id: string, data: unknown) {
  return recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action,
      entityType: 'marketing_contract',
      entityId: id,
      metadata: toAuditJson(data),
    },
    actor.meta,
  );
}

const contractData = (input: ContractInput) => ({
  clientId: input.clientId,
  packageName: input.packageName,
  services: [...new Set(input.services)],
  serviceFee: input.serviceFee,
  feeInterval: input.feeInterval,
  taxType: input.taxType,
  taxRate: input.taxType === 'NONE' ? '0' : input.taxRate,
  adBudget: input.adBudget,
  startDate: dateFromIso(input.startDate),
  endDate: input.endDate ? dateFromIso(input.endDate) : null,
  renewalDate: input.renewalDate ? dateFromIso(input.renewalDate) : null,
  status: input.status,
  notes: input.notes,
});

async function assertClient(tx: Tx, clientId: string) {
  const client = await tx.client.findUnique({ where: { id: clientId } });
  if (client?.status !== 'ACTIVE')
    throw Errors.validation([{ path: 'clientId', message: 'Choose an active client.' }]);
}

export async function createMarketingContract(
  tx: Tx,
  input: ContractInput,
  actor: PostingActor,
): Promise<string> {
  await assertClient(tx, input.clientId);
  const contractNumber = await nextFormattedNumber(
    tx,
    'MARKETING_CONTRACT',
    'MKT',
    businessToday(),
  );
  const c = await tx.marketingContract.create({ data: { ...contractData(input), contractNumber } });
  await audit(tx, actor, 'marketing.contract_created', c.id, { ...input, contractNumber });
  return c.id;
}

async function lockContract(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM marketing_contracts WHERE id = ${id} FOR UPDATE`;
  const c = await tx.marketingContract.findUnique({ where: { id }, include: { client: true } });
  if (!c) throw Errors.notFound('Marketing contract');
  return c;
}

export async function updateMarketingContract(
  tx: Tx,
  id: string,
  input: ContractInput,
  actor: PostingActor,
): Promise<void> {
  const c = await lockContract(tx, id);
  await assertClient(tx, input.clientId);
  if (c.clientId !== input.clientId) {
    const used =
      (await tx.clientFundTransaction.count({ where: { contractId: id } })) +
      (await tx.invoice.count({ where: { sourceType: SOURCE, sourceId: id } }));
    if (used > 0)
      throw Errors.businessRule('The client cannot change once fees or funds are recorded.');
  }
  await tx.marketingContract.update({ where: { id }, data: contractData(input) });
  await audit(tx, actor, 'marketing.contract_updated', id, input);
}

// ── Campaigns ─────────────────────────────────────────────────────────────

export async function saveCampaign(
  tx: Tx,
  contractId: string,
  campaignId: string | null,
  input: z.output<typeof campaignInputSchema>,
  actor: PostingActor,
): Promise<string> {
  await lockContract(tx, contractId);
  const data = {
    name: input.name,
    platform: input.platform,
    startDate: input.startDate ? dateFromIso(input.startDate) : null,
    endDate: input.endDate ? dateFromIso(input.endDate) : null,
    budget: input.budget,
    status: input.status,
  };
  let id = campaignId;
  if (campaignId) {
    const row = await tx.marketingCampaign.findUnique({ where: { id: campaignId } });
    if (row?.contractId !== contractId) throw Errors.notFound('Campaign');
    await tx.marketingCampaign.update({ where: { id: campaignId }, data });
  } else id = (await tx.marketingCampaign.create({ data: { ...data, contractId } })).id;
  await audit(
    tx,
    actor,
    campaignId ? 'marketing.campaign_updated' : 'marketing.campaign_added',
    contractId,
    input,
  );
  return id ?? '';
}

// ── Service-fee invoices (company revenue) ────────────────────────────────

export async function issueFeeInvoice(
  tx: Tx,
  contractId: string,
  input: z.output<typeof feeInvoiceSchema>,
  actor: PostingActor,
): Promise<string> {
  const c = await lockContract(tx, contractId);
  if (c.status === 'ENDED') throw Errors.businessRule('This contract has ended.');
  const invoiceId = await issueModuleInvoice(
    tx,
    {
      clientId: c.clientId,
      issueDate: input.issueDate,
      dueDate: input.dueDate,
      vertical: 'MARKETING',
      description: `${c.packageName} (${c.contractNumber}) · Service fee · ${input.periodLabel}`,
      amount: input.amount,
      taxType: c.taxType,
      taxRate: rate(c.taxRate),
      sourceType: SOURCE,
      sourceId: c.id,
      notes: `Service fee only. Advertising budget is held separately as client funds.`,
    },
    actor,
  );
  await audit(tx, actor, 'marketing.fee_invoiced', contractId, { ...input, invoiceId });
  return invoiceId;
}

// ── Client advertising funds (liability) ──────────────────────────────────

async function fundBalance(tx: Db | Tx, contractId: string): Promise<Decimal> {
  const rows = await tx.clientFundTransaction.groupBy({
    by: ['type'],
    where: { contractId, status: 'POSTED' },
    _sum: { amount: true },
  });
  const sum = (t: string) => {
    const r = rows.find((x) => x.type === t);
    return new Decimal(r?._sum.amount ? m(r._sum.amount) : '0');
  };
  return sum('DEPOSIT').minus(sum('SPEND')).minus(sum('REFUND'));
}

/**
 * Client money for advertising (ACCOUNTING_RULES.md §4.7), never revenue:
 * DEPOSIT Dr bank · Cr Client Funds Held; SPEND / REFUND Dr Client Funds Held · Cr bank.
 * Spends and refunds cannot exceed what the client has deposited for this contract.
 */
export async function recordClientFund(
  tx: Tx,
  contractId: string,
  input: z.output<typeof clientFundInputSchema>,
  actor: PostingActor,
): Promise<string> {
  const c = await lockContract(tx, contractId);
  const bank = await tx.bankAccount.findUnique({
    where: { id: input.bankAccountId },
    include: { account: true },
  });
  if (!bank?.isActive || !bank.account.isActive || bank.kind === 'GATEWAY')
    throw Errors.validation([
      { path: 'bankAccountId', message: 'Choose an active bank or cash account.' },
    ]);
  if (input.campaignId) {
    const camp = await tx.marketingCampaign.findUnique({ where: { id: input.campaignId } });
    if (camp?.contractId !== contractId)
      throw Errors.validation([{ path: 'campaignId', message: 'Campaign not found.' }]);
  }
  if (input.type !== 'DEPOSIT') {
    const balance = await fundBalance(tx, contractId);
    if (new Decimal(input.amount).gt(balance))
      throw Errors.validation([
        {
          path: 'amount',
          message: `The client's available advertising balance is ${toMoneyString(balance)}. Record their deposit first.`,
        },
      ]);
  }
  const id = uuidv7();
  const txnNumber = await nextFormattedNumber(tx, 'CLIENT_FUND', 'CF', input.date);
  const funds = await accountForRole(tx, 'CLIENT_FUNDS_HELD');
  const amount = toMoneyString(new Decimal(input.amount));
  const label = { DEPOSIT: 'Ad budget received', SPEND: 'Ad spend', REFUND: 'Ad budget refunded' }[
    input.type
  ];
  const entry = await postEntry(
    tx,
    {
      entryDate: input.date,
      description: `${label} ${txnNumber} · ${c.client.name} · ${c.contractNumber}`,
      sourceType: 'CLIENT_FUND',
      sourceId: id,
      postingEvent: `CLIENT_FUND_${input.type}`,
      lines:
        input.type === 'DEPOSIT'
          ? [
              { accountId: bank.accountId, debit: amount, credit: '0', description: c.client.name },
              { accountId: funds, debit: '0', credit: amount, description: c.contractNumber },
            ]
          : [
              { accountId: funds, debit: amount, credit: '0', description: c.contractNumber },
              { accountId: bank.accountId, debit: '0', credit: amount, description: c.client.name },
            ],
    },
    actor,
  );
  await tx.clientFundTransaction.create({
    data: {
      id,
      txnNumber,
      contractId,
      campaignId: input.campaignId,
      type: input.type,
      txnDate: dateFromIso(input.date),
      amount,
      bankAccountId: bank.id,
      reference: input.reference,
      notes: input.notes,
      journalEntryId: entry.id,
      createdById: actor.userId,
    },
  });
  await audit(tx, actor, 'marketing.client_fund_recorded', contractId, {
    ...input,
    txnNumber,
    entryNumber: entry.entryNumber,
  });
  return id;
}

export async function voidClientFund(
  tx: Tx,
  id: string,
  input: { date: string; reason: string },
  actor: PostingActor,
): Promise<string> {
  const row = await tx.clientFundTransaction.findUnique({ where: { id } });
  if (!row) throw Errors.notFound('Transaction');
  await lockContract(tx, row.contractId);
  const t = await tx.clientFundTransaction.findUniqueOrThrow({ where: { id } });
  if (t.status === 'VOID') throw new AppError(409, 'CONFLICT', 'This transaction is already void.');
  if (t.type === 'DEPOSIT') {
    const after = (await fundBalance(tx, t.contractId)).minus(m(t.amount));
    if (after.isNegative())
      throw Errors.businessRule(
        'Voiding this deposit would leave more spent than deposited. Void the spends first.',
      );
  }
  const reversal = await reverseEntry(
    tx,
    t.journalEntryId,
    { reversalDate: input.date, reason: `${t.txnNumber} voided: ${input.reason}` },
    actor,
  );
  await tx.clientFundTransaction.update({
    where: { id },
    data: { status: 'VOID', voidJournalEntryId: reversal.id, voidedAt: new Date() },
  });
  await audit(tx, actor, 'marketing.client_fund_voided', t.contractId, {
    txnNumber: t.txnNumber,
    reason: input.reason,
  });
  return t.contractId;
}

/** Client Funds Held in the ledger vs the sum of all contract balances (should be equal). */
export async function clientFundsReconciliation(db: Db) {
  const account = await accountForRole(db, 'CLIENT_FUNDS_HELD');
  const ledger = (
    (await ledgerBalances(db, [account], '9999-12-31')).get(account) ?? new Decimal(0)
  ).negated();
  const rows = await db.clientFundTransaction.groupBy({
    by: ['type'],
    where: { status: 'POSTED' },
    _sum: { amount: true },
  });
  const sum = (t: string) => {
    const r = rows.find((x) => x.type === t);
    return new Decimal(r?._sum.amount ? m(r._sum.amount) : '0');
  };
  const module = sum('DEPOSIT').minus(sum('SPEND')).minus(sum('REFUND'));
  return {
    ledgerBalance: toMoneyString(ledger),
    contractBalances: toMoneyString(module),
    difference: toMoneyString(ledger.minus(module)),
  };
}

// ── Queries ───────────────────────────────────────────────────────────────

type ContractRow = Prisma.MarketingContractGetPayload<{
  include: { client: { select: { id: true; name: true } } };
}>;

async function summaries(db: Db, rows: ContractRow[]): Promise<MarketingSummaryDto[]> {
  const ids = rows.map((r) => r.id);
  const invoices = await invoicesBySource(db, SOURCE, ids);
  const funds = await db.clientFundTransaction.groupBy({
    by: ['contractId', 'type'],
    where: { contractId: { in: ids }, status: 'POSTED' },
    _sum: { amount: true },
  });
  const costs = await costTotals(db, 'MARKETING_CONTRACT', ids);
  return rows.map((c) => {
    const f = (t: string) => {
      const r = funds.find((x) => x.contractId === c.id && x.type === t);
      return new Decimal(r?._sum.amount ? m(r._sum.amount) : '0');
    };
    const fees = invoiceFigures(invoices.filter((i) => i.sourceId === c.id));
    const services = (Array.isArray(c.services) ? c.services : []).filter(
      (s): s is MarketingService => MARKETING_SERVICES.includes(s as MarketingService),
    );
    return {
      id: c.id,
      contractNumber: c.contractNumber,
      client: c.client,
      packageName: c.packageName,
      services,
      serviceFee: m(c.serviceFee),
      feeInterval: c.feeInterval as MarketingSummaryDto['feeInterval'],
      status: c.status,
      renewalDate: iso(c.renewalDate),
      fees: { invoiced: fees.invoiced, collected: fees.collected, outstanding: fees.outstanding },
      funds: {
        budget: m(c.adBudget),
        deposited: toMoneyString(f('DEPOSIT')),
        spent: toMoneyString(f('SPEND')),
        refunded: toMoneyString(f('REFUND')),
        balance: toMoneyString(f('DEPOSIT').minus(f('SPEND')).minus(f('REFUND'))),
      },
      agencyCost: toMoneyString(costs.get(c.id) ?? new Decimal(0)),
    };
  });
}

export async function listMarketingContracts(
  db: Db,
  q: z.output<typeof marketingListQuerySchema>,
): Promise<{ data: MarketingSummaryDto[]; meta: PaginationMeta }> {
  const where: Prisma.MarketingContractWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.q
      ? {
          OR: [
            { contractNumber: { contains: q.q } },
            { packageName: { contains: q.q } },
            { client: { name: { contains: q.q } } },
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    db.marketingContract.count({ where }),
    db.marketingContract.findMany({
      where,
      include: { client: { select: { id: true, name: true } } },
      orderBy: { contractNumber: 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  return { data: await summaries(db, rows), meta: { page: q.page, pageSize: q.pageSize, total } };
}

export async function getMarketingContract(db: Db, id: string): Promise<MarketingDto> {
  const c = await db.marketingContract.findUnique({
    where: { id },
    include: {
      client: { select: { id: true, name: true } },
      campaigns: { orderBy: { createdAt: 'asc' } },
      funds: {
        orderBy: [{ txnDate: 'desc' }, { createdAt: 'desc' }],
        include: { bankAccount: { include: { account: true } }, campaign: true },
      },
    },
  });
  if (!c) throw Errors.notFound('Marketing contract');
  const [summary] = await summaries(db, [c]);
  if (!summary) throw Errors.notFound('Marketing contract');
  const invoices = await db.invoice.findMany({
    where: { sourceType: SOURCE, sourceId: c.id, status: { not: 'DRAFT' } },
    orderBy: { issueDate: 'desc' },
    include: { lines: { orderBy: { lineNo: 'asc' }, take: 1 } },
  });
  const entries = await db.journalEntry.findMany({
    where: { id: { in: c.funds.map((t) => t.journalEntryId) } },
    select: { id: true, entryNumber: true },
  });
  const fundTransactions: ClientFundTxnDto[] = c.funds.map((t) => ({
    id: t.id,
    number: t.txnNumber,
    type: t.type as ClientFundTxnDto['type'],
    date: isoFromDate(t.txnDate),
    amount: m(t.amount),
    bankAccountName: t.bankAccount.account.name,
    campaignName: t.campaign?.name ?? null,
    reference: t.reference,
    notes: t.notes,
    status: t.status,
    entryNumber: entries.find((e) => e.id === t.journalEntryId)?.entryNumber ?? '',
  }));
  return {
    ...summary,
    taxType: c.taxType,
    taxRate: rate(c.taxRate),
    adBudget: m(c.adBudget),
    startDate: isoFromDate(c.startDate),
    endDate: iso(c.endDate),
    notes: c.notes,
    campaigns: c.campaigns.map((x) => ({
      id: x.id,
      name: x.name,
      platform: x.platform as MarketingDto['campaigns'][number]['platform'],
      startDate: iso(x.startDate),
      endDate: iso(x.endDate),
      budget: m(x.budget),
      spent: toMoneyString(
        c.funds
          .filter((t) => t.campaignId === x.id && t.type === 'SPEND' && t.status === 'POSTED')
          .reduce((a, t) => a.plus(m(t.amount)), new Decimal(0)),
      ),
      status: x.status as MarketingDto['campaigns'][number]['status'],
    })),
    fundTransactions,
    feeInvoices: invoices.map((i) => ({
      id: i.id,
      number: i.invoiceNumber,
      date: isoFromDate(i.issueDate),
      total: m(i.total),
      paid: m(i.amountPaid),
      status: i.status,
      label: i.lines[0]?.description ?? '',
    })),
    costs: await listAllocations(db, 'MARKETING_CONTRACT', c.id),
  };
}
