import { Response } from 'express';
import type { Prisma } from '@prisma/client';
import { getISODay, parseISO } from 'date-fns';
import prisma from '../prisma';
import type { AuthRequest } from '../middleware/authMiddleware';
import { cleanInt, cleanText } from '../lib/coaching';
import { now } from '../lib/sessions';
import { pushNotice } from '../lib/syswisePush';

/**
 * A workout the trainer logs while training a client. It is the client's own workout from the first
 * set: it shows up in their Workouts, and they can change or delete it like any other.
 * Sets and notes are sent with an id the trainer's device made, so sending one twice after a lost
 * connection changes nothing.
 */
const me = (req: AuthRequest) => req.user!.userId;
const fail = (res: Response, status: number, error: string) => { res.status(status).json({ error }); };
const HOUR = 3_600_000;
const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const weightOf = (v: unknown) => { const n = v === null || v === '' ? NaN : Number(v); return n > 0 && n <= 1000 ? Math.round(n * 100) / 100 : null; };

const WITH = {
    workoutPlan: { include: { exercises: { orderBy: { orderIndex: 'asc' } } } },
    trainerLink: { include: { trainer: true } },
    exerciseLogs: { orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }], include: { exercise: true, sets: { orderBy: [{ setNumber: 'asc' }, { createdAt: 'asc' }] } } },
} satisfies Prisma.WorkoutSessionInclude;
type Live = Prisma.WorkoutSessionGetPayload<{ include: typeof WITH }>;

export const liveFor = async (trainerId: number) =>
    (await prisma.workoutSession.findMany({ where: { status: 'in_progress', trainerLink: { trainerId, status: 'active' } }, include: { trainerLink: true }, orderBy: { startedAt: 'asc' } }))
        .map(s => ({ id: s.id, clientId: s.trainerLinkId!, clientName: s.trainerLink!.clientName }));

async function own(req: AuthRequest, res: Response): Promise<Live | null> {
    const s = await prisma.workoutSession.findFirst({ where: { id: req.params.id, status: 'in_progress', trainerLink: { trainerId: me(req), status: 'active' } }, include: WITH });
    if (!s) fail(res, 404, 'This session has ended.');
    return s;
}

async function view(s: Live) {
    const link = s.trainerLink!;
    // What they did last time: only workouts they share, or ones logged with this trainer
    const before = await prisma.workoutExerciseLog.findMany({
        where: {
            exerciseId: { in: s.exerciseLogs.map(l => l.exerciseId) }, sets: { some: {} },
            workoutSession: { userId: s.userId, status: 'completed', ...(link.shareWorkouts ? {} : { trainerLink: { trainerId: link.trainerId } }) },
        },
        orderBy: { workoutSession: { startedAt: 'desc' } }, distinct: ['exerciseId'],
        select: { exerciseId: true, notes: true, workoutSession: { select: { date: true } }, sets: { orderBy: { setNumber: 'asc' }, select: { weight: true, reps: true, timeSeconds: true } } },
    });
    const planned = s.workoutPlan?.exercises ?? [];
    return {
        id: s.id, clientId: link.id, clientName: link.clientName, name: s.workoutPlan?.name ?? null, startedAt: s.startedAt, serverNow: new Date(),
        exercises: s.exerciseLogs.map(l => {
            const t = planned.find(p => p.exerciseId === l.exerciseId && p.orderIndex === l.orderIndex) ?? planned.find(p => p.exerciseId === l.exerciseId);
            const last = before.find(b => b.exerciseId === l.exerciseId);
            return {
                id: l.id, name: l.exercise.name, kind: l.exercise.trackingType, video: l.exercise.demoVideoUrl, note: l.notes,
                target: t ? { sets: t.targetSets, reps: t.targetReps, weight: t.targetWeight, seconds: t.targetTimeSeconds, rest: t.restSeconds, note: t.notes } : null,
                last: last ? { date: last.workoutSession.date, note: last.notes, sets: last.sets } : null,
                sets: l.sets.map(x => ({ id: x.id, setNumber: x.setNumber, weight: x.weight, reps: x.reps, timeSeconds: x.timeSeconds })),
            };
        }),
    };
}

/** The workouts to choose from, with the ones in this client's plan for today first. */
export const liveChoices = async (req: AuthRequest, res: Response) => {
    const link = await prisma.trainerClient.findFirst({ where: { id: req.params.id, trainerId: me(req), status: 'active' } });
    if (!link) return fail(res, 404, 'This person is no longer on your list.');
    const today = now().date;
    const [workouts, items] = await Promise.all([
        prisma.workoutPlan.findMany({ where: { userId: me(req), exercises: { some: {} } }, orderBy: { name: 'asc' }, select: { id: true, name: true, _count: { select: { exercises: true } } } }),
        prisma.clientPlanItem.findMany({ where: { workoutPlanId: { not: null }, plan: { linkId: link.id, status: 'active', startDate: { lte: today }, endDate: { gte: today } } }, select: { workoutPlanId: true, days: true } }),
    ]);
    const list = workouts.map(w => {
        const mine = items.filter(i => i.workoutPlanId === w.id);
        return { id: w.id, name: w.name, exercises: w._count.exercises, when: mine.some(i => i.days.includes(getISODay(parseISO(today)))) ? 'today' : mine.length ? 'plan' : null };
    });
    const rank = (w: { when: string | null }) => (w.when === 'today' ? 0 : w.when ? 1 : 2);
    res.json(list.sort((a, b) => rank(a) - rank(b)));
};

export const startLive = async (req: AuthRequest, res: Response) => {
    const { clientId, workoutPlanId } = req.body ?? {};
    const link = await prisma.trainerClient.findFirst({ where: { id: String(clientId ?? ''), trainerId: me(req), status: 'active' } });
    if (!link) return fail(res, 404, 'This person is no longer on your list.');
    const plan = workoutPlanId ? await prisma.workoutPlan.findFirst({ where: { id: String(workoutPlanId), userId: me(req) }, include: { exercises: { orderBy: { orderIndex: 'asc' } } } }) : null;
    if (workoutPlanId && !plan) return fail(res, 404, 'Choose one of your workouts.');
    const id = await prisma.$transaction(async tx => {
        // One at a time for each client, even after a double tap
        await tx.$queryRaw`SELECT 1 FROM "TrainerClient" WHERE id = ${link.id} FOR UPDATE`;
        const open = await tx.workoutSession.findFirst({ where: { trainerLinkId: link.id, status: 'in_progress' }, select: { id: true } });
        return (open ?? await tx.workoutSession.create({
            data: {
                userId: link.clientId, trainerLinkId: link.id, workoutPlanId: plan?.id, date: now().date, status: 'in_progress',
                exerciseLogs: { create: plan?.exercises.map(e => ({ exerciseId: e.exerciseId, orderIndex: e.orderIndex })) ?? [] },
            }, select: { id: true },
        })).id;
    });
    res.status(201).json({ id });
};

export const getLive = async (req: AuthRequest, res: Response) => {
    const s = await own(req, res);
    if (s) res.json(await view(s));
};

export const addLiveExercise = async (req: AuthRequest, res: Response) => {
    const s = await own(req, res);
    if (!s) return;
    const exercise = await prisma.exercise.findFirst({ where: { id: String(req.body?.exerciseId ?? ''), OR: [{ isSystem: true }, { createdByUserId: me(req) }] } });
    if (!exercise) return fail(res, 404, 'Choose an exercise from the list.');
    if (s.exerciseLogs.length >= 40) return fail(res, 409, 'That is enough exercises for one session.');
    const log = await prisma.workoutExerciseLog.create({ data: { workoutSessionId: s.id, exerciseId: exercise.id, orderIndex: Math.max(-1, ...s.exerciseLogs.map(l => l.orderIndex)) + 1 } });
    res.status(201).json({ id: log.id, live: await view((await prisma.workoutSession.findUniqueOrThrow({ where: { id: s.id }, include: WITH }))) });
};

const logIn = (s: Live, res: Response, id: unknown) => {
    const log = s.exerciseLogs.find(l => l.id === id);
    if (!log) fail(res, 404, 'This exercise is no longer in the session.');
    return log;
};

export const dropLiveExercise = async (req: AuthRequest, res: Response) => {
    const s = await own(req, res);
    const log = s && logIn(s, res, req.params.logId);
    if (!log) return;
    await prisma.workoutExerciseLog.deleteMany({ where: { id: log.id } });
    res.json({ ok: true });
};

export const noteLive = async (req: AuthRequest, res: Response) => {
    const s = await own(req, res);
    const log = s && logIn(s, res, req.params.logId);
    if (!log) return;
    await prisma.workoutExerciseLog.update({ where: { id: log.id }, data: { notes: cleanText(req.body?.note, 500) } });
    res.json({ ok: true });
};

/** Adds a set, or changes it when it is already there. */
export const saveLiveSet = async (req: AuthRequest, res: Response) => {
    const s = await own(req, res);
    const log = s && logIn(s, res, req.body?.logId);
    if (!s || !log) return;
    const id = req.params.setId;
    if (!isId(id)) return fail(res, 400, 'Try saving that set again.');
    const data = { weight: weightOf(req.body.weight), reps: cleanInt(req.body.reps, 1, 10_000), timeSeconds: cleanInt(req.body.timeSeconds, 1, 86_400) };
    if (!data.reps && !data.timeSeconds) return fail(res, 400, 'Enter the reps or the time.');
    if (log.sets.length >= 50) return fail(res, 409, 'That is enough sets for one exercise.');
    const setNumber = cleanInt(req.body.setNumber, 1, 1000) ?? log.sets.length + 1;
    await prisma.workoutSetLog.createMany({ data: [{ id, workoutExerciseLogId: log.id, setNumber, completed: true, ...data }], skipDuplicates: true });
    const done = await prisma.workoutSetLog.updateMany({ where: { id, workoutExerciseLogId: log.id }, data });
    if (!done.count) return fail(res, 404, 'This set is no longer in the session.');
    res.json({ ok: true });
};

export const dropLiveSet = async (req: AuthRequest, res: Response) => {
    const s = await own(req, res);
    if (!s) return;
    await prisma.workoutSetLog.deleteMany({ where: { id: req.params.setId, workoutExerciseLog: { workoutSessionId: s.id } } });
    res.json({ ok: true });
};

/** Saves it as a finished workout. Exercises they didn't get to are left out. */
export const endLive = async (req: AuthRequest, res: Response) => {
    const s = await own(req, res);
    if (!s) return;
    const done = s.exerciseLogs.filter(l => l.sets.length);
    const sets = done.flatMap(l => l.sets);
    if (!sets.length) return fail(res, 409, 'No sets are saved yet.');
    // Someone who forgot to end it doesn't get a ten-hour workout
    const last = Math.max(...sets.map(x => x.createdAt.getTime()));
    const endedAt = Date.now() - last > HOUR ? new Date(last) : new Date();
    const ended = await prisma.$transaction(async tx => {
        const claimed = await tx.workoutSession.updateMany({ where: { id: s.id, status: 'in_progress' }, data: { status: 'completed', endedAt } });
        if (!claimed.count) return false;
        await tx.workoutExerciseLog.deleteMany({ where: { workoutSessionId: s.id, sets: { none: {} }, notes: null } });
        await tx.workoutExerciseLog.updateMany({ where: { id: { in: done.map(l => l.id) } }, data: { completed: true } });
        return true;
    });
    if (!ended) return fail(res, 404, 'This session has ended.');
    const n = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
    pushNotice(req, s.userId, `Workout with ${s.trainerLink!.trainer.name} saved`, `${n(done.length, 'exercise')}, ${n(sets.length, 'set')}. See it in Workouts.`, '/?open=workouts');
    res.json({ exercises: done.length, sets: sets.length });
};

/** Started by mistake. Nothing is kept. */
export const dropLive = async (req: AuthRequest, res: Response) => {
    const s = await own(req, res);
    if (!s) return;
    await prisma.workoutSession.deleteMany({ where: { id: s.id, status: 'in_progress' } });
    res.json({ ok: true });
};
