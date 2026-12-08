import { Response } from 'express';
import type { Prisma } from '@prisma/client';
import { format, parseISO } from 'date-fns';
import prisma from '../prisma';
import type { AuthRequest } from '../middleware/authMiddleware';
import { cleanInt, cleanText } from '../lib/coaching';
import { isDate, plusDays } from '../lib/plans';
import { now } from '../lib/sessions';
import { addBills, addMonthsFor, addPayment, canPayFee, feeOf, imageUrl, MAX_AMOUNT, METHODS, Month, payeeData, payeeView, PAYMENTS, platformPay, readImage, saveImage, sums } from '../lib/payments';
import { canPush, pushNotice } from '../lib/syswisePush';

const me = (req: AuthRequest) => req.user!.userId;
const fail = (res: Response, status: number, error: string) => { res.status(status).json({ error }); };
const first = (name: string) => name.split(' ')[0];
const lkr = (n: number) => `LKR ${n.toLocaleString('en-US')}`;
const monthName = (m: string) => format(parseISO(`${m}-01`), 'MMMM');
const DAY = 86_400_000;

const WITH = { ...PAYMENTS, link: { include: { trainer: true } } } satisfies Prisma.TrainingMonthInclude;
type Row = Prisma.TrainingMonthGetPayload<{ include: typeof WITH }>;

const view = (m: Month) => ({
    id: m.id, month: m.month, amount: m.amount, dueDate: m.dueDate, ...sums(m),
    payments: m.payments.map(p => ({ id: p.id, amount: p.amount, method: p.method, status: p.status, paidOn: p.paidOn, reason: p.reason, hasSlip: !!p.slipId, byTrainer: p.byTrainer, at: p.createdAt })),
});

// ─── TRAINER ─────────────────────────────────────────────────────────────────

export const listPayments = async (req: AuthRequest, res: Response) => {
    const today = now().date;
    const month = typeof req.query.month === 'string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(req.query.month) ? req.query.month : today.slice(0, 7);
    const trainerId = me(req);
    const [trainer, links] = await Promise.all([prisma.trainer.findUniqueOrThrow({ where: { userId: trainerId } }), prisma.trainerClient.findMany({ where: { trainerId, status: 'active' }, orderBy: { clientName: 'asc' } })]);
    await addMonthsFor(links);
    const [rows, pay, fee] = await Promise.all([
        prisma.trainingMonth.findMany({
            // People who left stay in the months they paid for
            where: { link: { trainerId }, month: month === today.slice(0, 7) ? { lte: month } : month, OR: [{ link: { status: 'active' } }, { payments: { some: { status: { in: ['sent', 'received'] } } } }] },
            include: WITH, orderBy: [{ month: 'asc' }, { link: { clientName: 'asc' } }],
        }),
        platformPay(), feeOf(trainer),
    ]);
    // This month also brings along anything older that is still open
    const shown = rows.filter(r => r.month === month || sums(r).sent > 0 || (r.link.status === 'active' && sums(r).left > 0));
    res.json({
        month, today, canRemind: canPush(),
        rows: shown.map(r => ({ ...view(r), clientId: r.linkId, clientName: r.link.clientName, active: r.link.status === 'active' })),
        noFee: links.filter(l => !l.monthlyFee).map(l => ({ id: l.id, name: l.clientName })),
        payee: await payeeView(trainer),
        fee: { ...fee, freeUntil: trainer.freeUntil, clients: links.length, payee: fee.owed ? await payeeView(pay) : null },
    });
};

export const savePayee = async (req: AuthRequest, res: Response) => {
    const trainer = await prisma.trainer.findUniqueOrThrow({ where: { userId: me(req) } });
    const data = await payeeData(me(req), req.body, trainer);
    if (typeof data === 'string') return fail(res, 400, data);
    res.json(await payeeView(await prisma.trainer.update({ where: { userId: me(req) }, data })));
};

async function trainersMonth(req: AuthRequest, res: Response): Promise<Row | null> {
    const row = await prisma.trainingMonth.findFirst({ where: { id: req.params.id, link: { trainerId: me(req), status: 'active' } }, include: WITH });
    if (!row) fail(res, 404, 'This payment is no longer on your list.');
    return row;
}

export const markPaid = async (req: AuthRequest, res: Response) => {
    const row = await trainersMonth(req, res);
    if (!row) return;
    const amount = cleanInt(req.body?.amount, 1, MAX_AMOUNT);
    const { method, paidOn } = req.body ?? {};
    const today = now().date;
    if (!amount) return fail(res, 400, 'Enter the amount.');
    if (!METHODS.includes(method)) return fail(res, 400, 'Choose how they paid.');
    if (!isDate(paidOn) || paidOn > today || paidOn < plusDays(today, -366)) return fail(res, 400, 'Choose the day they paid.');
    if (sums(row).sent) return fail(res, 409, `${first(row.link.clientName)} already said they paid. Check that one first.`);
    if (amount > sums(row).left) return fail(res, 409, `Only ${lkr(sums(row).left)} is left for ${monthName(row.month)}.`);
    if (!await addPayment({ monthId: row.id, amount, method, paidOn, status: 'received', byTrainer: true, decidedAt: new Date() })) return fail(res, 409, 'This payment has just changed. Open Payments again.');
    pushNotice(req, row.link.clientId, `${row.link.trainer.name} received ${lkr(amount)}`, `For ${monthName(row.month)}. Your receipt is in HealthWise.`, '/?open=pay');
    res.status(201).json({ ok: true });
};

/** Changes one month only. 0 means it isn't charged. */
export const changeMonth = async (req: AuthRequest, res: Response) => {
    const row = await trainersMonth(req, res);
    if (!row) return;
    const amount = cleanInt(req.body?.amount, 0, MAX_AMOUNT);
    if (amount === null) return fail(res, 400, 'Enter the amount, or 0 to skip this month.');
    const { received, sent } = sums(row);
    if (amount < received + sent) return fail(res, 409, `${lkr(received + sent)} has already been paid for ${monthName(row.month)}.`);
    await prisma.trainingMonth.update({ where: { id: row.id }, data: { amount } });
    res.json({ ok: true });
};

export const remindPayment = async (req: AuthRequest, res: Response) => {
    const row = await trainersMonth(req, res);
    if (!row) return;
    if (!canPush()) return fail(res, 503, 'Reminders are not switched on yet.');
    if (!sums(row).open) return fail(res, 409, 'There is nothing left to pay.');
    const claimed = await prisma.trainingMonth.updateMany({ where: { id: row.id, OR: [{ remindedAt: null }, { remindedAt: { lt: new Date(Date.now() - DAY) } }] }, data: { remindedAt: new Date() } });
    if (!claimed.count) return fail(res, 409, 'You already sent a reminder in the last day.');
    pushNotice(req, row.link.clientId, `${monthName(row.month)} training with ${first(row.link.trainer.name)}`, `${lkr(sums(row).open)}, due ${format(parseISO(row.dueDate), 'd MMMM')}.`, '/?open=pay');
    res.json({ ok: true });
};

const trainersPayment = (req: AuthRequest, status: string) => prisma.clientPayment.findFirst({ where: { id: req.params.id, status, month: { link: { trainerId: me(req) } } }, include: { month: { include: { link: { include: { trainer: true } } } } } });

export const answerPayment = async (req: AuthRequest, res: Response) => {
    const p = await trainersPayment(req, 'sent');
    const received = req.body?.received === true;
    const done = p && await prisma.clientPayment.updateMany({ where: { id: p.id, status: 'sent' }, data: { status: received ? 'received' : 'refused', reason: received ? null : cleanText(req.body?.reason, 200), decidedAt: new Date() } });
    if (!p || !done || !done.count) return fail(res, 409, 'This payment has just changed. Open Payments again.');
    const { link, month } = p.month;
    if (received) pushNotice(req, link.clientId, `${link.trainer.name} received ${lkr(p.amount)}`, `For ${monthName(month)}. Your receipt is in HealthWise.`, '/?open=pay');
    else pushNotice(req, link.clientId, `${link.trainer.name} can't find your payment`, `${lkr(p.amount)} for ${monthName(month)}. Open HealthWise to send it again.`, '/?open=pay');
    res.json({ ok: true });
};

/** A mistake: a payment the trainer added is removed, one the client sent goes back to be checked. */
export const undoPayment = async (req: AuthRequest, res: Response) => {
    const p = await trainersPayment(req, 'received');
    if (!p) return fail(res, 409, 'This payment has just changed. Open Payments again.');
    if (p.byTrainer) await prisma.clientPayment.deleteMany({ where: { id: p.id } });
    else await prisma.clientPayment.update({ where: { id: p.id }, data: { status: 'sent', decidedAt: null } });
    res.json({ ok: true });
};

/** Only the client who sent it and their trainer. */
export const getSlip = async (req: AuthRequest, res: Response) => {
    const p = await prisma.clientPayment.findFirst({ where: { id: req.params.id, month: { link: { OR: [{ trainerId: me(req) }, { clientId: me(req) }] } } } });
    const image = await imageUrl(p?.slipId ?? null);
    if (!image) return fail(res, 404, 'This slip is gone. Slips are kept for six months.');
    res.json({ image });
};

/** One slip for everything the trainer owes Pickiti. */
export const payFee = async (req: AuthRequest, res: Response) => {
    if (!canPayFee(await platformPay())) return fail(res, 409, "The fee can't be paid yet. We'll tell you when it can.");
    const slip = readImage(req.body?.slip);
    if (!slip) return fail(res, 400, 'Add a picture of your payment slip.');
    const where = { trainerId: me(req), status: { in: ['due', 'refused'] }, amount: { gt: 0 } };
    if (!await prisma.trainerBill.count({ where })) return fail(res, 409, 'There is nothing to pay right now.');
    const slipId = await saveImage(me(req), 'slip', slip);
    await prisma.trainerBill.updateMany({ where, data: { status: 'sent', slipId, sentAt: new Date(), reason: null } });
    res.json({ ok: true });
};

// ─── CLIENT ──────────────────────────────────────────────────────────────────

export const myPayments = async (req: AuthRequest, res: Response) => {
    const links = await prisma.trainerClient.findMany({ where: { clientId: me(req), status: { in: ['active', 'ended'] } }, include: { trainer: true }, orderBy: { startedAt: 'desc' } });
    await addMonthsFor(links);
    const rows = await prisma.trainingMonth.findMany({ where: { linkId: { in: links.map(l => l.id) } }, include: PAYMENTS, orderBy: { month: 'desc' } });
    const trainers = await Promise.all(links.map(async l => {
        const active = l.status === 'active';
        const months = rows.filter(r => r.linkId === l.id && (active || r.payments.length)).slice(0, 24).map(view);
        // Someone who stopped training with them keeps the receipts, not the bank details
        return { id: l.id, trainerName: l.trainer.name, active, fee: l.monthlyFee, months, payee: active ? await payeeView(l.trainer) : null };
    }));
    res.json({ today: now().date, trainers: trainers.filter(t => t.months.length || (t.active && t.fee)) });
};

export const sendPayment = async (req: AuthRequest, res: Response) => {
    const row = await prisma.trainingMonth.findFirst({ where: { id: req.params.id, link: { clientId: me(req), status: 'active' } }, include: WITH });
    if (!row) return fail(res, 404, 'This is no longer your trainer.');
    const { open, sent } = sums(row);
    if (!open) return fail(res, 409, sent ? `${first(row.link.trainer.name)} is still checking your last payment.` : `${monthName(row.month)} is already paid.`);
    const amount = cleanInt(req.body?.amount, 1, MAX_AMOUNT);
    if (!amount) return fail(res, 400, 'Enter the amount.');
    if (amount > open) return fail(res, 400, `Only ${lkr(open)} is left for ${monthName(row.month)}.`);
    const method = req.body?.method;
    if (!METHODS.includes(method)) return fail(res, 400, 'Choose how you paid.');
    const slip = req.body?.slip ? readImage(req.body.slip) : null;
    if (req.body?.slip && !slip) return fail(res, 400, "That picture couldn't be read. Choose another.");
    const slipId = slip ? await saveImage(me(req), 'slip', slip) : null;
    if (!await addPayment({ monthId: row.id, amount, method, paidOn: now().date, status: 'sent', slipId })) {
        if (slipId) await prisma.payImage.deleteMany({ where: { id: slipId } });
        return fail(res, 409, 'This payment has just changed. Open it again.');
    }
    pushNotice(req, row.link.trainerId, `${row.link.clientName} paid ${lkr(amount)}`, `For ${monthName(row.month)}${method === 'cash' ? ', in cash' : ''}. Open HealthWise to check it.`, '/?open=payments');
    res.status(201).json({ ok: true });
};

/** Takes back a payment the trainer hasn't checked yet. */
export const withdrawPayment = async (req: AuthRequest, res: Response) => {
    const mine = { id: req.params.id, status: 'sent', month: { link: { clientId: me(req) } } };
    const p = await prisma.clientPayment.findFirst({ where: mine });
    const done = await prisma.clientPayment.deleteMany({ where: mine });
    if (!done.count) return fail(res, 409, 'Your trainer has already answered this payment.');
    if (p?.slipId) await prisma.payImage.deleteMany({ where: { id: p.slipId } });
    res.json({ ok: true });
};

// ─── PICKITI SUPERUSER ───────────────────────────────────────────────────────

export const listFees = async (_req: AuthRequest, res: Response) => {
    for (const t of await prisma.trainer.findMany({ where: { freeUntil: { lte: new Date() } } })) await addBills(t);
    const [bills, pay, trainers] = await Promise.all([
        prisma.trainerBill.findMany({ where: { amount: { gt: 0 } }, include: { trainer: { select: { name: true } } }, orderBy: [{ sentAt: 'asc' }, { from: 'asc' }] }),
        platformPay(), prisma.trainer.findMany({ where: { active: true }, select: { freeUntil: true, _count: { select: { clients: { where: { status: 'active' } } } } } }),
    ]);
    const groups = new Map<string, { slipId: string; trainerName: string; amount: number; sentAt: Date | null; months: string[] }>();
    for (const b of bills.filter(x => x.status === 'sent' && x.slipId)) {
        const g = groups.get(b.slipId!) ?? { slipId: b.slipId!, trainerName: b.trainer.name, amount: 0, sentAt: b.sentAt, months: [] };
        g.amount += b.amount; g.months.push(b.from); groups.set(b.slipId!, g);
    }
    const line = (b: typeof bills[number]) => ({ id: b.id, trainerName: b.trainer.name, from: b.from, clients: b.clients, amount: b.amount, paidAt: b.paidAt });
    res.json({
        payee: await payeeView(pay), canPay: canPayFee(pay), toCheck: [...groups.values()],
        owed: bills.filter(b => b.status === 'due' || b.status === 'refused').map(line),
        paid: bills.filter(b => b.status === 'paid').sort((a, b) => Number(b.paidAt) - Number(a.paidAt)).slice(0, 50).map(line),
        trainers: trainers.length, free: trainers.filter(t => t.freeUntil > new Date()).length, clients: trainers.reduce((n, t) => n + t._count.clients, 0),
    });
};

export const feeSlip = async (req: AuthRequest, res: Response) => {
    const bill = await prisma.trainerBill.findFirst({ where: { slipId: req.params.id } });
    const image = await imageUrl(bill?.slipId ?? null);
    if (!image) return fail(res, 404, 'This slip is gone.');
    res.json({ image });
};

export const answerFee = async (req: AuthRequest, res: Response) => {
    const paid = req.body?.paid === true;
    const bill = await prisma.trainerBill.findFirst({ where: { slipId: req.params.id, status: 'sent' } });
    const done = bill && await prisma.trainerBill.updateMany({ where: { slipId: req.params.id, status: 'sent' }, data: paid ? { status: 'paid', paidAt: new Date(), decidedBy: me(req) } : { status: 'refused', reason: cleanText(req.body?.reason, 200), decidedBy: me(req) } });
    if (!bill || !done || !done.count) return fail(res, 409, 'This one has already been answered.');
    pushNotice(req, bill.trainerId, paid ? 'Your HealthWise fee is paid' : "We can't find your HealthWise payment", paid ? 'Thank you.' : 'Open Payments to see why.', '/?open=payments');
    res.json({ ok: true });
};

export const savePlatformPay = async (req: AuthRequest, res: Response) => {
    const old = await platformPay();
    const data = await payeeData(0, req.body, old);
    if (typeof data === 'string') return fail(res, 400, data);
    // Trainers get their full time to pay from the day there is a way to
    const since = canPayFee(old) ? {} : { since: new Date() };
    res.json(await payeeView(await prisma.platformPay.upsert({ where: { id: 1 }, update: { ...data, ...since }, create: { id: 1, ...data } })));
};
