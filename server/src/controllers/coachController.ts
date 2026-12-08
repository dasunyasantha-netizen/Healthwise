import { Response } from 'express';
import type { TrainerClient } from '@prisma/client';
import { addMonths, format, parseISO, subDays } from 'date-fns';
import prisma from '../prisma';
import type { AuthRequest } from '../middleware/authMiddleware';
import { FEE_PER_CLIENT, FREE_MONTHS, NO_SHARES, cleanInt, cleanText, shareData, sharesOf, summarise, todayFrom } from '../lib/coaching';
import { liveFor } from './liveController';
import { endLinks } from '../lib/plans';
import { addMonthsFor, dueFor, feeOf, feePaused, refreshMonths } from '../lib/payments';
import { now, started, takesBookings } from '../lib/sessions';
import { canPush, pushNotice } from '../lib/syswisePush';

const syswiseApi = () => (process.env.SYSWISE_API_URL || 'http://localhost:8000').replace(/\/$/, '');
const MAX_WAITING = 50;             // invitations not answered yet, per trainer
const ASK_AGAIN_DAYS = 7;           // after someone says no
const DAY = 86_400_000;

const me = (req: AuthRequest) => req.user!.userId;
const day = (d: Date) => format(d, 'yyyy-MM-dd');
const fail = (res: Response, status: number, error: string) => { res.status(status).json({ error }); };

interface Person { id: number; name: string; phone: string; known: boolean }

/** People on Pickiti, looked up with the trainer's own sign-in. */
async function findPeople(req: AuthRequest, q: string): Promise<Person[] | 'signin' | 'down'> {
    try {
        const res = await fetch(`${syswiseApi()}/api/auth/search/?q=${encodeURIComponent(q)}`, {
            headers: { Authorization: `Bearer ${req.user?.syswiseToken}` }, signal: AbortSignal.timeout(8000),
        });
        if (res.status === 401 || res.status === 403) return 'signin';
        const data: any = res.ok ? await res.json() : null;
        if (!Array.isArray(data)) return 'down';
        return data.map(u => ({
            id: Number(u.id), phone: String(u.phone || ''), known: u.relation === 'known',
            name: [u.first_name, u.last_name].filter(Boolean).join(' ') || 'Pickiti user',
        })).filter(p => Number.isInteger(p.id) && p.id > 0);
    } catch { return 'down'; }
}

const searchFailed = (res: Response, why: 'signin' | 'down') => why === 'signin'
    ? fail(res, 409, 'Open HealthWise from Pickiti again, then search.')
    : fail(res, 503, "Search isn't working right now. Please try again shortly.");

/** Enough of a number to recognise someone, not enough to collect it. */
const hidePhone = (p: string) => (p.length > 7 ? `${p.slice(0, -7)}••• ${p.slice(-4)}` : '');

// ─── Both sides ──────────────────────────────────────────────────────────────

/** Everything the app needs at start: am I a trainer, and who trains (or wants to train) me. */
export const getCoaching = async (req: AuthRequest, res: Response) => {
    const [trainer, links, requests, toCheck, due, paid] = await Promise.all([
        prisma.trainer.findUnique({ where: { userId: me(req) } }),
        prisma.trainerClient.findMany({ where: { clientId: me(req), status: { in: ['invited', 'active'] } }, include: { trainer: true }, orderBy: { invitedAt: 'desc' } }),
        prisma.trainingSession.findMany({ where: { status: 'requested', date: { gte: now().date }, link: { trainerId: me(req), status: 'active' } }, select: { date: true, time: true } }),
        prisma.clientPayment.count({ where: { status: 'sent', month: { link: { trainerId: me(req) } } } }),
        dueFor(me(req)),
        prisma.clientPayment.count({ where: { month: { link: { clientId: me(req), status: { in: ['active', 'ended'] } } } } }),
    ]);
    const fee = trainer?.active ? await feeOf(trainer) : null;
    res.json({
        trainer: trainer && { userId: trainer.userId, name: trainer.name, headline: trainer.headline, active: trainer.active, freeUntil: trainer.freeUntil },
        toCheck,        // payments my clients say they made
        due,            // what I owe my trainers, when it's time
        paid: paid > 0, // I have payments to look back at
        feeOwed: fee?.owed ?? 0,
        live: trainer?.active ? await liveFor(trainer.userId) : [],     // sessions I'm running now
        requests: requests.filter(r => !started(r)).length,     // session requests waiting for my answer
        feePerClient: FEE_PER_CLIENT,
        freeMonths: FREE_MONTHS,
        trainers: links.map(l => ({
            id: l.id, status: l.status, trainerName: l.trainer.name, headline: l.trainer.headline,
            message: l.message, monthlyFee: l.monthlyFee, since: l.startedAt, shares: sharesOf(l),
            booking: l.status === 'active' && takesBookings(l.trainer),
        })),
    });
};

// ─── Trainer ─────────────────────────────────────────────────────────────────

export const saveTrainer = async (req: AuthRequest, res: Response) => {
    const name = cleanText(req.body?.name, 80);
    if (!name) return fail(res, 400, 'Add the name your clients know you by.');
    const headline = cleanText(req.body?.headline, 80);
    res.json(await prisma.trainer.upsert({
        where: { userId: me(req) },
        update: { name, headline, active: true },
        // The free months start once; stopping and starting again doesn't restart them
        create: { userId: me(req), name, headline, freeUntil: addMonths(new Date(), FREE_MONTHS) },
    }));
};

export const stopTraining = async (req: AuthRequest, res: Response) => {
    const userId = me(req);
    await endLinks({ trainerId: userId, status: { in: ['invited', 'active'] } });
    await prisma.trainer.updateMany({ where: { userId }, data: { active: false } });
    res.json({ ok: true });
};

export const requireTrainer = async (req: AuthRequest, res: Response, next: () => void) => {
    const trainer = await prisma.trainer.findUnique({ where: { userId: me(req) } });
    if (!trainer?.active) return fail(res, 403, 'Turn on trainer mode first.');
    next();
};

export const searchPeople = async (req: AuthRequest, res: Response) => {
    const q = String(req.query.q || '').trim().slice(0, 60);
    if (q.length < 3) { res.json([]); return; }
    const found = await findPeople(req, q);
    if (typeof found === 'string') return searchFailed(res, found);
    const links = await prisma.trainerClient.findMany({ where: { trainerId: me(req), status: { in: ['invited', 'active'] } }, select: { clientId: true, status: true } });
    const status = new Map(links.map(l => [l.clientId, l.status]));
    res.json(found.filter(p => p.id !== me(req)).slice(0, 15).map(p => ({ ...p, phone: hidePhone(p.phone), status: status.get(p.id) ?? null })));
};

const card = (l: TrainerClient) => ({
    id: l.id, name: l.clientName, phone: hidePhone(l.clientPhone || ''), status: l.status, goal: l.goal, monthlyFee: l.monthlyFee, dueDay: l.dueDay,
    workoutsPerWeek: l.workoutsPerWeek, message: l.message, invitedAt: l.invitedAt, remindedAt: l.remindedAt, since: l.startedAt, shares: sharesOf(l),
});

async function withWorkouts(links: TrainerClient[], today: string) {
    const ids = links.filter(l => l.status === 'active' && l.shareWorkouts).map(l => l.clientId);
    const where = { userId: { in: ids }, status: 'completed' };
    const [recent, last] = ids.length ? await Promise.all([
        prisma.workoutSession.findMany({ where: { ...where, date: { gte: day(subDays(parseISO(today), 36)) } }, select: { userId: true, date: true } }),
        prisma.workoutSession.groupBy({ by: ['userId'], where, _max: { date: true } }),
    ]) : [[], []];
    return links.map(l => ({
        ...card(l),
        workouts: ids.includes(l.clientId) && l.status === 'active' ? summarise(
            recent.filter(s => s.userId === l.clientId).map(s => s.date),
            last.find(s => s.userId === l.clientId)?._max.date ?? null,
            l.workoutsPerWeek, day(l.startedAt ?? l.invitedAt), today,
        ) : null,
    }));
}

export const listClients = async (req: AuthRequest, res: Response) => {
    const today = todayFrom(req.query.today);
    const links = await prisma.trainerClient.findMany({ where: { trainerId: me(req), status: { in: ['invited', 'active'] } }, orderBy: { clientName: 'asc' } });
    const clients = await withWorkouts(links, today);
    const plans = await prisma.clientPlan.groupBy({ by: ['linkId'], where: { linkId: { in: links.map(l => l.id) }, status: 'active', endDate: { gte: today } }, _max: { endDate: true } });
    const sharing = links.filter(l => l.status === 'active' && l.shareWorkouts);
    const latest = sharing.length ? await prisma.workoutSession.findMany({
        where: { userId: { in: sharing.map(l => l.clientId) }, status: 'completed', date: { gte: day(subDays(parseISO(today), 14)) } },
        orderBy: [{ date: 'desc' }, { startedAt: 'desc' }], take: 8,
        select: { id: true, userId: true, date: true, workoutPlan: { select: { name: true } }, exerciseLogs: { select: { _count: { select: { sets: true } } } } },
    }) : [];
    res.json({
        clients: clients.map(c => ({ ...c, planEnds: plans.find(p => p.linkId === c.id)?._max.endDate ?? null })),
        canRemind: canPush(),
        recent: latest.map(s => {
            const link = sharing.find(l => l.clientId === s.userId)!;
            return { id: s.id, clientId: link.id, name: link.clientName, date: s.date, workout: s.workoutPlan?.name || 'Workout', sets: s.exerciseLogs.reduce((n, l) => n + l._count.sets, 0) };
        }),
    });
};

export const inviteClient = async (req: AuthRequest, res: Response) => {
    const trainerId = me(req);
    const clientId = Number(req.body?.personId);
    if (!Number.isInteger(clientId) || clientId <= 0 || clientId === trainerId) return fail(res, 400, 'Choose who to invite.');
    const paused = await feePaused(trainerId);
    if (paused) return fail(res, 402, paused);

    // Their name and number come from SysWise, never from this request
    const found = await findPeople(req, String(req.body?.q || '').trim().slice(0, 60));
    if (typeof found === 'string') return searchFailed(res, found);
    const person = found.find(p => p.id === clientId);
    if (!person) return fail(res, 404, 'That person could not be found. Search again.');

    const existing = await prisma.trainerClient.findUnique({ where: { trainerId_clientId: { trainerId, clientId } } });
    if (existing?.status === 'active') return fail(res, 409, `${person.name} is already your client.`);
    if (existing?.status === 'invited') return fail(res, 409, `${person.name} already has your invitation.`);
    if (existing?.status === 'declined' && existing.endedAt && Date.now() - existing.endedAt.getTime() < ASK_AGAIN_DAYS * DAY) {
        return fail(res, 409, `${person.name} said no recently. You can ask again ${ASK_AGAIN_DAYS} days after that.`);
    }
    if (await prisma.trainerClient.count({ where: { trainerId, status: 'invited' } }) >= MAX_WAITING) {
        return fail(res, 409, 'You have a lot of invitations waiting. Cancel some first.');
    }

    const data = {
        clientName: person.name, clientPhone: person.phone || null, status: 'invited', invitedAt: new Date(), remindedAt: null, startedAt: null, endedAt: null,
        message: cleanText(req.body?.message, 300), goal: cleanText(req.body?.goal, 120),
        monthlyFee: cleanInt(req.body?.monthlyFee, 1, 10_000_000), dueDay: cleanInt(req.body?.dueDay, 1, 31), workoutsPerWeek: cleanInt(req.body?.workoutsPerWeek, 1, 14), ...NO_SHARES,
    };
    const link = await prisma.trainerClient.upsert({
        where: { trainerId_clientId: { trainerId, clientId } }, update: data, create: { trainerId, clientId, ...data }, include: { trainer: true },
    });
    pushNotice(req, clientId, `${link.trainer.name} wants to train you`, 'Open HealthWise to answer and choose what they can see.', '/?open=invite');
    res.status(201).json(card(link));
};

async function ownLink(req: AuthRequest, res: Response, side: 'trainerId' | 'clientId', status: string[]) {
    const link = await prisma.trainerClient.findFirst({ where: { id: req.params.id, [side]: me(req), status: { in: status } }, include: { trainer: true } });
    if (!link) fail(res, 404, side === 'trainerId' ? 'This person is no longer on your list.' : 'This invitation is no longer open.');
    return link;
}

export const remindClient = async (req: AuthRequest, res: Response) => {
    const link = await ownLink(req, res, 'trainerId', ['invited', 'active']);
    if (!link) return;
    if (!canPush()) return fail(res, 503, 'Reminders are not switched on yet.');
    // One a day, however many times the button is pressed
    const claimed = await prisma.trainerClient.updateMany({
        where: { id: link.id, OR: [{ remindedAt: null }, { remindedAt: { lt: new Date(Date.now() - DAY) } }] }, data: { remindedAt: new Date() },
    });
    if (!claimed.count) return fail(res, 409, 'You already sent a reminder in the last day.');
    if (link.status === 'invited') pushNotice(req, link.clientId, `${link.trainer.name} is waiting for your answer`, 'Open HealthWise to see the invitation.', '/?open=invite');
    else pushNotice(req, link.clientId, `${link.trainer.name} sent you a reminder`, 'Time for your next workout.', '/');
    res.json({ ok: true });
};

export const updateClient = async (req: AuthRequest, res: Response) => {
    const link = await ownLink(req, res, 'trainerId', ['invited', 'active']);
    if (!link) return;
    await addMonthsFor([link]);     // earlier months keep the old fee
    const saved = await prisma.trainerClient.update({
        where: { id: link.id },
        data: { goal: cleanText(req.body?.goal, 120), monthlyFee: cleanInt(req.body?.monthlyFee, 1, 10_000_000), dueDay: cleanInt(req.body?.dueDay, 1, 31), workoutsPerWeek: cleanInt(req.body?.workoutsPerWeek, 1, 14) },
    });
    if (saved.monthlyFee !== link.monthlyFee || saved.dueDay !== link.dueDay) await refreshMonths(saved);
    res.json(card(saved));
};

export const removeClient = async (req: AuthRequest, res: Response) => {
    const link = await ownLink(req, res, 'trainerId', ['invited', 'active']);
    if (!link) return;
    await endLinks({ id: link.id });
    res.json({ ok: true });
};

export const getClient = async (req: AuthRequest, res: Response) => {
    const link = await ownLink(req, res, 'trainerId', ['active']);
    if (!link) return;
    const today = todayFrom(req.query.today);
    const back = (days: number) => day(subDays(parseISO(today), days));
    const userId = link.clientId;
    const can = sharesOf(link);

    const [[summary], notes, workouts, meals, body, habits, fasts, vitals] = await Promise.all([
        withWorkouts([link], today),
        prisma.trainerNote.findMany({ where: { linkId: link.id }, orderBy: { createdAt: 'desc' } }),
        can.workouts ? prisma.workoutSession.findMany({
            where: { userId, status: 'completed', date: { gte: back(84) } }, orderBy: [{ date: 'desc' }, { startedAt: 'desc' }],
            select: {
                id: true, date: true, workoutPlan: { select: { name: true } },
                exerciseLogs: { orderBy: { orderIndex: 'asc' }, select: {
                    id: true, exerciseId: true, exercise: { select: { name: true, trackingType: true } },
                    sets: { orderBy: { setNumber: 'asc' }, select: { id: true, weight: true, reps: true, timeSeconds: true, completed: true } },
                } },
            },
        }) : null,
        can.meals ? prisma.mealLog.findMany({
            where: { userId, date: { gte: back(13), lte: today } }, orderBy: [{ date: 'desc' }, { time: 'asc' }],
            select: { id: true, date: true, time: true, mealType: true, foodItems: true, calories: true, protein: true, carbs: true, fat: true, waterMl: true },
        }) : null,
        can.body ? prisma.healthMeasurement.findMany({
            where: { userId, date: { gte: back(366) }, OR: [{ weight: { not: null } }, { waist: { not: null } }] }, orderBy: { date: 'asc' }, select: { date: true, weight: true, waist: true },
        }) : null,
        can.habits ? prisma.habit.findMany({
            where: { userId, active: true }, orderBy: { createdAt: 'asc' },
            select: { id: true, name: true, completions: { where: { completed: true, date: { gte: back(27) } }, select: { date: true } } },
        }) : null,
        can.habits ? prisma.fastingSession.findMany({
            where: { userId, status: 'completed' }, orderBy: { startTime: 'desc' }, take: 5, select: { id: true, startTime: true, endTime: true, targetHours: true },
        }) : null,
        can.vitals ? prisma.healthMeasurement.findMany({
            where: { userId, date: { gte: back(366) } }, orderBy: { date: 'asc' },
            select: { date: true, restingHeartRate: true, systolicBp: true, diastolicBp: true, spo2: true, bodyTemperature: true, fastingGlucose: true },
        }) : null,
    ]);
    res.json({
        client: summary, notes: notes.map(n => ({ id: n.id, text: n.text, createdAt: n.createdAt })), canRemind: canPush(),
        workouts, meals, body, vitals, fasts,
        habits: habits?.map(h => ({ id: h.id, name: h.name, days: h.completions.map(c => c.date) })) ?? null,
    });
};

export const addNote = async (req: AuthRequest, res: Response) => {
    const link = await ownLink(req, res, 'trainerId', ['active']);
    if (!link) return;
    const text = cleanText(req.body?.text, 1000);
    if (!text) return fail(res, 400, 'Write the note first.');
    const note = await prisma.trainerNote.create({ data: { linkId: link.id, text } });
    res.status(201).json({ id: note.id, text: note.text, createdAt: note.createdAt });
};

export const deleteNote = async (req: AuthRequest, res: Response) => {
    const link = await ownLink(req, res, 'trainerId', ['active']);
    if (!link) return;
    await prisma.trainerNote.deleteMany({ where: { id: req.params.noteId, linkId: link.id } });
    res.json({ ok: true });
};

// ─── Client ──────────────────────────────────────────────────────────────────

const firstName = (name: string) => name.split(' ')[0];

export const acceptInvite = async (req: AuthRequest, res: Response) => {
    const link = await ownLink(req, res, 'clientId', ['invited']);
    if (!link) return;
    await prisma.trainerClient.update({ where: { id: link.id }, data: { status: 'active', startedAt: new Date(), remindedAt: null, ...shareData(req.body?.shares) } });
    pushNotice(req, link.trainerId, `${link.clientName} accepted`, `${firstName(link.clientName)} is now your client.`, '/?open=clients');
    res.json({ ok: true });
};

export const declineInvite = async (req: AuthRequest, res: Response) => {
    const link = await ownLink(req, res, 'clientId', ['invited']);
    if (!link) return;
    await prisma.trainerClient.update({ where: { id: link.id }, data: { status: 'declined', endedAt: new Date() } });
    res.json({ ok: true });
};

export const updateShares = async (req: AuthRequest, res: Response) => {
    const link = await ownLink(req, res, 'clientId', ['active']);
    if (!link) return;
    res.json({ shares: sharesOf(await prisma.trainerClient.update({ where: { id: link.id }, data: shareData(req.body?.shares) })) });
};

export const leaveTrainer = async (req: AuthRequest, res: Response) => {
    const link = await ownLink(req, res, 'clientId', ['active']);
    if (!link) return;
    await endLinks({ id: link.id });
    res.json({ ok: true });
};
