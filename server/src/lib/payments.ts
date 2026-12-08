import type { ClientPayment, Prisma, Trainer, TrainerClient, TrainingMonth } from '@prisma/client';
import { addMonths, format, getDaysInMonth, parseISO } from 'date-fns';
import prisma from '../prisma';
import { cleanText, FEE_PER_CLIENT } from './coaching';
import { plusDays } from './plans';
import { now } from './sessions';

/**
 * Two kinds of money, both outside HealthWise (bank, LankaQR or cash, with a slip someone checks):
 *  - what a client pays their trainer each month, straight to the trainer
 *  - what a trainer pays Pickiti: LKR 200 a month for each client, after the free months
 */
export const METHODS = ['qr', 'bank', 'cash'];
export const MAX_AMOUNT = 10_000_000;
const SHOW_AHEAD = 10;          // days before a month starts that it can be paid
const SOON = 3;                 // days before the due date that Home mentions it
const KEEP_SLIPS = 180;         // days
export const FEE_DAYS = 14;     // a trainer has this long to pay before adding clients pauses

const day = (d: Date) => format(d, 'yyyy-MM-dd');
const nextMonth = (m: string) => format(addMonths(parseISO(`${m}-01`), 1), 'yyyy-MM');

// ─── PICTURES ────────────────────────────────────────────────────────────────

const KINDS: [string, number[]][] = [['image/jpeg', [0xff, 0xd8, 0xff]], ['image/png', [0x89, 0x50, 0x4e, 0x47]], ['image/webp', [0x52, 0x49, 0x46, 0x46]]];
const typeOf = (b: Uint8Array) => KINDS.find(([, magic]) => magic.every((x, i) => b[i] === x))?.[0] ?? null;

/** A picture sent by the app (already made small there). Anything that isn't really one is refused. */
export function readImage(value: unknown): Buffer | null {
    if (typeof value !== 'string' || value.length > 2_800_000) return null;
    const found = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(value);
    const data = found ? Buffer.from(found[1], 'base64') : null;
    return data && data.length > 100 && typeOf(data) ? data : null;
}

export async function saveImage(userId: number, kind: 'slip' | 'qr', data: Buffer): Promise<string> {
    if (kind === 'slip') await prisma.payImage.deleteMany({ where: { kind, createdAt: { lt: new Date(Date.now() - KEEP_SLIPS * 86_400_000) } } });
    return (await prisma.payImage.create({ data: { userId, kind, data }, select: { id: true } })).id;
}

export async function imageUrl(id: string | null): Promise<string | null> {
    const row = id ? await prisma.payImage.findUnique({ where: { id } }) : null;
    return row ? `data:${typeOf(row.data)};base64,${Buffer.from(row.data).toString('base64')}` : null;
}

// ─── WHERE TO PAY ────────────────────────────────────────────────────────────

interface Payee { payBank: string | null; payName: string | null; payAccount: string | null; payBranch: string | null; payQrId: string | null }

export const payeeView = async (p: Payee | null) => ({ bank: p?.payBank ?? null, name: p?.payName ?? null, account: p?.payAccount ?? null, branch: p?.payBranch ?? null, qr: await imageUrl(p?.payQrId ?? null) });

/** Checked bank details and QR, or what is wrong with them. `qr` left out keeps the saved one. */
export async function payeeData(userId: number, b: any, old: Payee | null): Promise<Payee | string> {
    const account = cleanText(b?.account, 30);
    const data = { payBank: cleanText(b?.bank, 60), payName: cleanText(b?.name, 80), payAccount: account, payBranch: cleanText(b?.branch, 60), payQrId: old?.payQrId ?? null };
    if (account && !/^[\d -]{5,30}$/.test(account)) return 'The account number can only have digits.';
    if ((data.payBank || account) && !(data.payBank && account && data.payName)) return 'Add the bank, the account name and the account number.';
    if (b?.qr !== undefined) {
        const image = b.qr === null ? null : readImage(b.qr);
        if (b.qr !== null && !image) return "That picture couldn't be read. Choose another.";
        data.payQrId = image ? await saveImage(userId, 'qr', image) : null;
        if (old?.payQrId) await prisma.payImage.deleteMany({ where: { id: old.payQrId } });
    }
    return data;
}

// ─── WHAT A CLIENT OWES ──────────────────────────────────────────────────────

export type Month = TrainingMonth & { payments: ClientPayment[] };
export const PAYMENTS = { payments: { orderBy: { createdAt: 'asc' as const } } };
const total = (m: Month, status: string) => m.payments.filter(p => p.status === status).reduce((n, p) => n + p.amount, 0);

/** left: not received yet. open: not received and not waiting to be checked. */
export function sums(m: Month) {
    const received = total(m, 'received'), sent = total(m, 'sent');
    return { received, sent, left: Math.max(0, m.amount - received), open: Math.max(0, m.amount - received - sent) };
}

const dueDay = (l: TrainerClient) => l.dueDay ?? Math.min(28, Number(day(l.startedAt ?? new Date()).slice(8)));
const dueIn = (l: TrainerClient, month: string) => `${month}-${String(Math.min(dueDay(l), getDaysInMonth(parseISO(`${month}-01`)))).padStart(2, '0')}`;

/** Adds the months these clients owe up to now, at their fee. `start` skips the ones before it. The first is never due in the past. */
export async function addMonthsFor(links: TrainerClient[], start = ''): Promise<void> {
    const today = now().date;
    const paying = links.filter(l => l.status === 'active' && l.monthlyFee);
    if (!paying.length) return;
    const last = await prisma.trainingMonth.groupBy({ by: ['linkId'], where: { linkId: { in: paying.map(l => l.id) } }, _max: { month: true } });
    const until = plusDays(today, SHOW_AHEAD).slice(0, 7);
    const rows = paying.flatMap(l => {
        const had = last.find(x => x.linkId === l.id)?._max.month;
        const joined = day(l.startedAt ?? new Date());
        const out: { linkId: string; month: string; amount: number; dueDate: string }[] = [];
        for (let m = had ? [nextMonth(had), joined.slice(0, 7), start].sort()[2] : today.slice(0, 7); m <= until; m = nextMonth(m)) {
            const dueDate = [dueIn(l, m), joined, !had || start ? today : ''].sort()[2];
            out.push({ linkId: l.id, month: m, amount: l.monthlyFee!, dueDate });
        }
        return out;
    });
    if (rows.length) await prisma.trainingMonth.createMany({ data: rows, skipDuplicates: true });
}

/** A new fee or due day changes this month and later ones, unless money has already moved. */
export async function refreshMonths(link: TrainerClient): Promise<void> {
    const today = now().date;
    const rows = await prisma.trainingMonth.findMany({ where: { linkId: link.id, month: { gte: today.slice(0, 7) }, payments: { none: { status: { in: ['sent', 'received'] } } } } });
    for (const r of rows) {
        if (!link.monthlyFee) await prisma.trainingMonth.delete({ where: { id: r.id } });
        else { const due = dueIn(link, r.month); await prisma.trainingMonth.update({ where: { id: r.id }, data: { amount: link.monthlyFee, dueDate: due < today ? today : due } }); }
    }
    await addMonthsFor([link], today.slice(0, 7));      // months without a fee are never charged later
}

/** Adds a payment if it still fits. The month is locked meanwhile, so a double tap can't count twice. */
export const addPayment = (data: Prisma.ClientPaymentUncheckedCreateInput) => prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 FROM "TrainingMonth" WHERE id = ${data.monthId} FOR UPDATE`;
    const month = await tx.trainingMonth.findUnique({ where: { id: data.monthId }, include: PAYMENTS });
    if (!month || sums(month).open < data.amount) return false;
    await tx.clientPayment.create({ data });
    return true;
});

/** What Home tells a client: due within three days, or overdue, and not sent yet. */
export async function dueFor(clientId: number) {
    const links = await prisma.trainerClient.findMany({ where: { clientId, status: 'active' }, include: { trainer: true } });
    await addMonthsFor(links);
    const rows = await prisma.trainingMonth.findMany({ where: { linkId: { in: links.map(l => l.id) }, dueDate: { lte: plusDays(now().date, SOON) } }, include: PAYMENTS, orderBy: { month: 'asc' } });
    return rows.filter(r => sums(r).open > 0).map(r => ({ id: r.id, month: r.month, dueDate: r.dueDate, amount: sums(r).open, trainerName: links.find(l => l.id === r.linkId)!.trainer.name }));
}

// ─── WHAT A TRAINER OWES PICKITI ─────────────────────────────────────────────

/** One bill a month from the day the free months end, for the clients they had that day. */
export async function addBills(t: Trainer): Promise<void> {
    const today = now().date;
    if (day(t.freeUntil) > today) return;
    const had = new Set((await prisma.trainerBill.findMany({ where: { trainerId: t.userId }, select: { from: true } })).map(b => b.from));
    for (let n = 0, from = day(t.freeUntil); from <= today; from = day(addMonths(t.freeUntil, ++n))) {
        if (had.has(from)) continue;
        const start = parseISO(from);
        const clients = await prisma.trainerClient.count({ where: { trainerId: t.userId, status: { in: ['active', 'ended'] }, startedAt: { lt: start }, OR: [{ endedAt: null }, { endedAt: { gt: start } }] } });
        await prisma.trainerBill.createMany({ data: [{ trainerId: t.userId, from, clients, amount: clients * FEE_PER_CLIENT, status: clients ? 'due' : 'paid' }], skipDuplicates: true });
    }
}

const OWED = { in: ['due', 'refused'] };
export const platformPay = () => prisma.platformPay.findUnique({ where: { id: 1 } });
export const canPayFee = (p: Payee | null) => Boolean(p && (p.payQrId || p.payAccount));

export async function feeOf(t: Trainer) {
    await addBills(t);
    const [bills, pay] = await Promise.all([prisma.trainerBill.findMany({ where: { trainerId: t.userId, amount: { gt: 0 } }, orderBy: { from: 'desc' }, take: 24 }), platformPay()]);
    const owed = bills.filter(b => OWED.in.includes(b.status));
    const oldest = owed[owed.length - 1];
    const since = pay ? day(pay.since) : '';
    const payBy = oldest && plusDays(oldest.from > since ? oldest.from : since || oldest.from, FEE_DAYS);
    return {
        bills: bills.map(b => ({ id: b.id, from: b.from, clients: b.clients, amount: b.amount, status: b.status, reason: b.reason })),
        owed: owed.reduce((n, b) => n + b.amount, 0), payBy: payBy ?? null, canPay: canPayFee(pay),
        paused: Boolean(payBy && canPayFee(pay) && payBy < now().date),      // never while there is no way to pay
    };
}

export async function feePaused(trainerId: number): Promise<string | null> {
    const t = await prisma.trainer.findUnique({ where: { userId: trainerId } });
    return t && (await feeOf(t)).paused ? 'Your HealthWise fee is overdue. Open Payments to see it, then you can add clients and send plans again.' : null;
}
