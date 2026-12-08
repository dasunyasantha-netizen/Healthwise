import crypto from 'crypto';
import { Response } from 'express';
import type { Prisma } from '@prisma/client';
import { format, parseISO } from 'date-fns';
import prisma from '../prisma';
import type { AuthRequest } from '../middleware/authMiddleware';
import { cleanInt, cleanText } from '../lib/coaching';
import { isDate, plusDays } from '../lib/plans';
import { BOOK_AHEAD, cleanWhen, ended, MAX_ASKED, now, OPEN, overlaps, settingsData, settingsOf, slots, started, takesBookings, When } from '../lib/sessions';
import { pushNotice } from '../lib/syswisePush';

const me = (req: AuthRequest) => req.user!.userId;
const fail = (res: Response, status: number, error: string, more = {}) => { res.status(status).json({ error, ...more }); };
const first = (name: string) => name.split(' ')[0];
const WITH = { link: { include: { trainer: true } } } satisfies Prisma.TrainingSessionInclude;
type Session = Prisma.TrainingSessionGetPayload<{ include: typeof WITH }>;
const ASKING = { in: ['requested', 'offered'] };

/** "Sat 12 Dec, 7:15 am" */
const at = (s: { date: string; time: string }) =>
    `${format(parseISO(s.date), 'EEE d MMM')}, ${Number(s.time.slice(0, 2)) % 12 || 12}:${s.time.slice(3)} ${s.time < '12:00' ? 'am' : 'pm'}`;

const card = (s: Session) => ({
    id: s.id, clientId: s.linkId, clientName: s.link.clientName, trainerName: s.link.trainer.name, date: s.date, time: s.time, minutes: s.minutes,
    place: s.place, note: s.note, status: s.status, weekly: !!s.seriesId, movesId: s.movesId,
});

/** Requests and offers for a time that has passed are over. */
const alive = (s: Session) => s.status === 'booked' || !started(s);

/** Adds the booked session each request would replace. */
async function withMoves(list: Session[]) {
    const ids = list.flatMap(s => s.movesId ?? []);
    const old = ids.length ? await prisma.trainingSession.findMany({ where: { id: { in: ids }, status: 'booked' }, select: { id: true, date: true, time: true } }) : [];
    return list.map(s => ({ ...card(s), moves: old.find(o => o.id === s.movesId) ?? null }));
}

async function own(req: AuthRequest, res: Response, side: 'trainerId' | 'clientId', status: string[]) {
    const s = await prisma.trainingSession.findFirst({ where: { id: req.params.id, status: { in: status }, link: { [side]: me(req), status: 'active' } }, include: WITH });
    if (!s) fail(res, 404, 'This session has changed. Open the calendar again to see what is new.');
    return s;
}

/** Where this client usually trains, or the trainer's own usual place. */
async function usualPlace(linkId: string, fallback: string | null) {
    const last = await prisma.trainingSession.findFirst({ where: { linkId, status: 'booked', place: { not: null } }, orderBy: [{ date: 'desc' }, { time: 'desc' }], select: { place: true } });
    return last?.place ?? fallback;
}

/** Books a request or an accepted offer. A move frees the old time in the same step. */
async function book(s: Session, place: string | null): Promise<boolean> {
    return prisma.$transaction(async tx => {
        const claimed = await tx.trainingSession.updateMany({ where: { id: s.id, status: s.status, date: s.date, time: s.time }, data: { status: 'booked', place, movesId: null } });
        if (claimed.count && s.movesId) await tx.trainingSession.updateMany({ where: { id: s.movesId, linkId: s.linkId, status: 'booked' }, data: { status: 'cancelled' } });
        return claimed.count > 0;
    });
}

const changed = (res: Response) => fail(res, 409, 'This session has just changed. Open the calendar again.');
const past = (res: Response) => fail(res, 409, 'That time has passed.');
const badTime = (res: Response) => fail(res, 400, 'Choose a date and time. The session has to end before midnight.');

// ─── TRAINER ─────────────────────────────────────────────────────────────────

/** The trainer's other sessions at these times. They can still go ahead, for example to train two people together. */
async function clashes(trainerId: number, times: When[], except: (string | null)[] = []) {
    if (!times.length) return [];
    const booked = await prisma.trainingSession.findMany({
        where: { status: 'booked', date: { in: times.map(t => t.date) }, id: { notIn: except.filter(Boolean) as string[] }, link: { trainerId, status: 'active' } },
        include: { link: { select: { clientName: true } } }, orderBy: [{ date: 'asc' }, { time: 'asc' }],
    });
    return booked.filter(b => times.some(t => overlaps(t, b)));
}

/** Answers with the clash unless there is none, or the trainer said to go ahead anyway. */
async function blocked(req: AuthRequest, res: Response, times: When[], except: (string | null)[] = []): Promise<boolean> {
    if (req.body?.anyway === true) return false;
    const list = await clashes(me(req), times, except);
    if (!list.length) return false;
    fail(res, 409, `You have ${first(list[0].link.clientName)} on ${at(list[0])}${list.length > 1 ? `, and ${list.length - 1} more clash${list.length > 2 ? 'es' : ''}` : ''}.`, { clash: true });
    return true;
}

export const listSessions = async (req: AuthRequest, res: Response) => {
    const today = now().date;
    const from = isDate(req.query.from) ? req.query.from : today;
    const to = plusDays(from, (cleanInt(req.query.days, 1, 42) ?? 7) - 1);
    const mine = { link: { trainerId: me(req), status: 'active' } };
    const inOrder: Prisma.TrainingSessionOrderByWithRelationInput[] = [{ date: 'asc' }, { time: 'asc' }];
    const [trainer, sessions, asking, coming, clients] = await Promise.all([
        prisma.trainer.findUniqueOrThrow({ where: { userId: me(req) } }),
        prisma.trainingSession.findMany({ where: { ...mine, status: { in: OPEN }, date: { gte: from, lte: to } }, include: WITH, orderBy: inOrder }),
        prisma.trainingSession.findMany({ where: { ...mine, status: ASKING, date: { gte: today } }, include: WITH, orderBy: { createdAt: 'asc' } }),
        prisma.trainingSession.findMany({ where: { ...mine, status: 'booked', date: { gte: today, lte: plusDays(today, 14) } }, include: WITH, orderBy: inOrder }),
        prisma.trainerClient.findMany({ where: { trainerId: me(req), status: 'active' }, orderBy: { clientName: 'asc' }, select: { id: true, clientName: true } }),
    ]);
    const waiting = asking.filter(alive);
    const busy = await clashes(me(req), waiting);
    const next = coming.find(s => !started(s));
    res.json({
        sessions: await withMoves(sessions.filter(alive)),
        waiting: (await withMoves(waiting)).map(w => ({ ...w, clash: busy.find(b => b.id !== w.movesId && overlaps(b, w))?.link.clientName ?? null })),
        today: coming.filter(s => s.date === today).map(s => ({ ...card(s), ended: ended(s) })),
        next: next ? card(next) : null,
        clients: clients.map(c => ({ id: c.id, name: c.clientName })),
        settings: settingsOf(trainer), now: now(),
    });
};

export const saveHours = async (req: AuthRequest, res: Response) => {
    res.json(settingsOf(await prisma.trainer.update({ where: { userId: me(req) }, data: settingsData(req.body) })));
};

/** Closes one day to requests, or opens it again. Sessions already booked stay. */
export const setDayOff = async (req: AuthRequest, res: Response) => {
    const { date, off } = req.body ?? {};
    const today = now().date;
    if (!isDate(date) || date < today || date > plusDays(today, 366)) return fail(res, 400, 'Choose a day from today on.');
    const t = await prisma.trainer.findUniqueOrThrow({ where: { userId: me(req) } });
    const daysOff = [...t.daysOff.filter(d => d >= today && d !== date), ...(off === true ? [date] : [])].sort();
    res.json(settingsOf(await prisma.trainer.update({ where: { userId: t.userId }, data: { daysOff } })));
};

export const addSession = async (req: AuthRequest, res: Response) => {
    const link = await prisma.trainerClient.findFirst({ where: { id: String(req.body?.clientId ?? ''), trainerId: me(req), status: 'active' }, include: { trainer: true } });
    if (!link) return fail(res, 404, 'Choose one of your clients.');
    const when = cleanWhen(req.body, link.trainer.sessionMinutes);
    if (!when) return badTime(res);
    if (started(when)) return past(res);
    const weeks = cleanInt(req.body?.weeks, 1, 26) ?? 1;
    const times = Array.from({ length: weeks }, (_, n) => ({ ...when, date: plusDays(when.date, n * 7) }));
    if (await blocked(req, res, times)) return;
    const place = cleanText(req.body?.place, 80) ?? await usualPlace(link.id, link.trainer.place);
    const seriesId = weeks > 1 ? crypto.randomUUID() : null;
    await prisma.trainingSession.createMany({ data: times.map(t => ({ ...t, linkId: link.id, place, seriesId, status: 'booked' })) });
    pushNotice(req, link.clientId, `${link.trainer.name} booked ${weeks > 1 ? 'sessions' : 'a session'} with you`, weeks > 1 ? `${at(when)}, then every week, ${weeks} in all.` : `${at(when)}.`, '/?open=calendar');
    res.status(201).json({ ok: true });
};

export const changeSession = async (req: AuthRequest, res: Response) => {
    const s = await own(req, res, 'trainerId', ['booked']);
    if (!s) return;
    const when = cleanWhen(req.body, s.minutes);
    if (!when) return badTime(res);
    const moved = when.date !== s.date || when.time !== s.time;
    if (moved && (started(when) || started(s))) return past(res);
    if ((moved || when.minutes > s.minutes) && await blocked(req, res, [when], [s.id])) return;
    await prisma.$transaction([
        prisma.trainingSession.update({ where: { id: s.id }, data: { ...when, place: cleanText(req.body?.place, 80) } }),
        // This answers the client's own request to move it
        ...(moved ? [prisma.trainingSession.updateMany({ where: { movesId: s.id, status: ASKING }, data: { status: 'cancelled' } })] : []),
    ]);
    if (moved) pushNotice(req, s.link.clientId, `${s.link.trainer.name} moved your session`, `It's now ${at(when)}.`, '/?open=calendar');
    res.json({ ok: true });
};

export const acceptRequest = async (req: AuthRequest, res: Response) => {
    const s = await own(req, res, 'trainerId', ['requested']);
    if (!s) return;
    if (started(s)) return past(res);
    if (await blocked(req, res, [s], [s.movesId])) return;
    if (!await book(s, s.place ?? await usualPlace(s.linkId, s.link.trainer.place))) return changed(res);
    pushNotice(req, s.link.clientId, `${s.link.trainer.name} accepted`, `Your session is ${at(s)}.`, '/?open=calendar');
    res.json({ ok: true });
};

/** Answers a request with another time. The client says yes or no to it. */
export const offerTime = async (req: AuthRequest, res: Response) => {
    const s = await own(req, res, 'trainerId', ['requested', 'offered']);
    if (!s) return;
    const when = cleanWhen(req.body, s.minutes);
    if (!when) return badTime(res);
    if (started(when)) return past(res);
    if (await blocked(req, res, [when], [s.movesId])) return;
    const place = cleanText(req.body?.place, 80) ?? await usualPlace(s.linkId, s.link.trainer.place);
    const done = await prisma.trainingSession.updateMany({ where: { id: s.id, status: s.status }, data: { ...when, place, status: 'offered' } });
    if (!done.count) return changed(res);
    pushNotice(req, s.link.clientId, `${s.link.trainer.name} suggests another time`, `${at(when)}. Open HealthWise to answer.`, '/?open=calendar');
    res.json({ ok: true });
};

/** Says no to a request, takes back an offer, or cancels a booked session (with ?later=1, the rest of its weekly series too). */
export const dropSession = async (req: AuthRequest, res: Response) => {
    const s = await own(req, res, 'trainerId', OPEN);
    if (!s) return;
    if (s.status === 'booked' && started(s)) return past(res);
    const all = req.query.later === '1' && s.status === 'booked' && s.seriesId;
    const rows = all ? await prisma.trainingSession.findMany({ where: { seriesId: s.seriesId, linkId: s.linkId, status: 'booked', date: { gte: s.date } }, select: { id: true } }) : [s];
    const ids = rows.map(r => r.id);
    const done = await prisma.trainingSession.updateMany({
        where: { OR: [{ id: { in: ids }, status: s.status }, { movesId: { in: ids }, status: ASKING }] }, data: { status: s.status === 'requested' ? 'declined' : 'cancelled' },
    });
    if (!done.count) return changed(res);
    const name = s.link.trainer.name;
    if (s.status === 'booked') pushNotice(req, s.link.clientId, `${name} cancelled ${ids.length > 1 ? `${ids.length} sessions` : 'your session'}`, ids.length > 1 ? `From ${at(s)} on.` : `${at(s)}.`, '/?open=calendar');
    else pushNotice(req, s.link.clientId, `${name} can't make ${at(s)}`, 'Open HealthWise to ask for another time.', '/?open=calendar');
    res.json({ ok: true });
};

// ─── CLIENT ──────────────────────────────────────────────────────────────────

export const mySessions = async (req: AuthRequest, res: Response) => {
    const list = await prisma.trainingSession.findMany({
        where: { status: { in: OPEN }, date: { gte: now().date }, link: { clientId: me(req), status: 'active' } }, include: WITH, orderBy: [{ date: 'asc' }, { time: 'asc' }], take: 60,
    });
    res.json({ sessions: (await withMoves(list.filter(s => alive(s) && !ended(s)))).map(({ clientId, clientName, ...s }) => ({ ...s, trainerId: clientId, started: started(s) })) });
};

/** My link with this trainer, if they take requests. */
async function bookable(req: AuthRequest, res: Response) {
    const link = await prisma.trainerClient.findFirst({ where: { id: req.params.id, clientId: me(req), status: 'active' }, include: { trainer: true } });
    if (!link) { fail(res, 404, 'This is no longer your trainer.'); return null; }
    if (!takesBookings(link.trainer)) { fail(res, 409, `${first(link.trainer.name)} isn't taking requests right now.`); return null; }
    // Their booked and suggested times, and anything I already asked for
    const busy = await prisma.trainingSession.findMany({
        where: { date: { gte: now().date }, OR: [{ status: { in: ['booked', 'offered'] }, link: { trainerId: link.trainerId, status: 'active' } }, { status: 'requested', linkId: link.id }] },
        select: { date: true, time: true, minutes: true },
    });
    return { link, days: slots(link.trainer, busy, now().date, BOOK_AHEAD) };
}

export const getSlots = async (req: AuthRequest, res: Response) => {
    const found = await bookable(req, res);
    if (!found) return;
    const { link, days } = found;
    res.json({ trainerName: link.trainer.name, minutes: link.trainer.sessionMinutes, place: await usualPlace(link.id, link.trainer.place), days });
};

export const askForSession = async (req: AuthRequest, res: Response) => {
    const found = await bookable(req, res);
    if (!found) return;
    const { link, days } = found;
    const { date, time, movesId } = req.body ?? {};
    const old = typeof movesId === 'string' ? await prisma.trainingSession.findFirst({ where: { id: movesId, linkId: link.id, status: 'booked' } }) : null;
    if (movesId && (!old || started(old))) return fail(res, 409, "That session can't be moved any more.");
    const slot = days.find(d => d.date === date)?.times.find(t => t.time === time);
    if (!slot || slot.taken) return fail(res, 409, 'That time has just been taken. Choose another.');

    const waiting = await prisma.trainingSession.findMany({ where: { linkId: link.id, status: 'requested', date: { gte: now().date } } });
    if (waiting.filter(w => !started(w) && w.movesId !== old?.id).length >= MAX_ASKED) return fail(res, 409, `You have ${MAX_ASKED} requests waiting. Let ${first(link.trainer.name)} answer those first.`);
    const [, s] = await prisma.$transaction([
        // Asking again to move the same session replaces the last request
        prisma.trainingSession.updateMany({ where: { movesId: old?.id ?? 'none', status: ASKING }, data: { status: 'cancelled' } }),
        prisma.trainingSession.create({
            data: { linkId: link.id, date, time, minutes: link.trainer.sessionMinutes, note: cleanText(req.body?.note, 200), place: old?.place, movesId: old?.id, status: 'requested' },
        }),
    ]);
    pushNotice(req, link.trainerId, old ? `${link.clientName} asks to move a session` : `${link.clientName} asks for a session`, old ? `From ${at(old)} to ${at(s)}.` : `${at(s)}.`, '/?open=requests');
    res.status(201).json({ ok: true });
};

export const acceptOffer = async (req: AuthRequest, res: Response) => {
    const s = await own(req, res, 'clientId', ['offered']);
    if (!s) return;
    if (started(s)) return past(res);
    if (!await book(s, s.place)) return changed(res);
    pushNotice(req, s.link.trainerId, `${s.link.clientName} accepted`, `Your session is ${at(s)}.`, '/?open=requests');
    res.json({ ok: true });
};

/** Takes back a request, says no to an offer, or cancels a booked session. */
export const cancelMine = async (req: AuthRequest, res: Response) => {
    const s = await own(req, res, 'clientId', OPEN);
    if (!s) return;
    if (started(s)) return past(res);
    const done = await prisma.trainingSession.updateMany({
        where: { OR: [{ id: s.id, status: s.status }, { movesId: s.id, status: ASKING }] }, data: { status: s.status === 'offered' ? 'declined' : 'cancelled' },
    });
    if (!done.count) return changed(res);
    if (s.status === 'booked') pushNotice(req, s.link.trainerId, `${s.link.clientName} cancelled a session`, `${at(s)}.`, '/?open=requests');
    if (s.status === 'offered') pushNotice(req, s.link.trainerId, `${s.link.clientName} can't make ${at(s)}`, 'They can ask for another time.', '/?open=requests');
    res.json({ ok: true });
};
