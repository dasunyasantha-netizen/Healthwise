import { Response } from 'express';
import { differenceInCalendarDays, format, parseISO, startOfWeek } from 'date-fns';
import prisma from '../prisma';
import type { AuthRequest } from '../middleware/authMiddleware';
import { cleanInt, cleanText, sharesOf, todayFrom } from '../lib/coaching';
import { FEELINGS, FullPlan, ITEMS, MEALS, VIDEO_KINDS, cleanDays, cleanTime, clientsUsing, inUse, isDate, myPlans, plusDays, tasksFor, videoId, visibleTo } from '../lib/plans';
import { feePaused } from '../lib/payments';
import { pushNotice } from '../lib/syswisePush';

const MAX_DAYS = 366;
const me = (req: AuthRequest) => req.user!.userId;
const fail = (res: Response, status: number, error: string) => { res.status(status).json({ error }); };
const mondayOf = (date: string) => format(startOfWeek(parseISO(date), { weekStartsOn: 1 }), 'yyyy-MM-dd');

const EXERCISES = { orderBy: { orderIndex: 'asc' as const }, include: { exercise: true } };

// ─── TRAINER: LIBRARY ────────────────────────────────────────────────────────

const itemView = (i: FullPlan['items'][number]) => ({
    id: i.id, kind: i.workoutPlanId ? 'workout' : i.mealPlanId ? 'meals' : 'video', refId: i.workoutPlanId || i.mealPlanId || i.videoId,
    title: i.workoutPlan?.name || i.mealPlan?.name || i.video?.title || '', videoKind: i.video?.kind ?? null, days: i.days, time: i.time,
});

/** Everything the Plans and Videos screens need. */
export const getLibrary = async (req: AuthRequest, res: Response) => {
    const trainerId = me(req);
    const today = todayFrom(req.query.today);
    const monday = mondayOf(today);
    const [workouts, mealPlans, videos, plans] = await Promise.all([
        prisma.workoutPlan.findMany({ where: { userId: trainerId }, orderBy: { name: 'asc' }, include: { exercises: EXERCISES } }),
        prisma.mealPlan.findMany({ where: { trainerId }, orderBy: { name: 'asc' }, include: { meals: true } }),
        prisma.trainerVideo.findMany({ where: { trainerId }, orderBy: { createdAt: 'desc' } }),
        prisma.clientPlan.findMany({
            where: { status: 'active', endDate: { gte: plusDays(today, -60) }, link: { trainerId, status: 'active' } },
            orderBy: { endDate: 'asc' }, include: { items: ITEMS, link: true },
        }),
    ]);
    const running = plans.filter(p => p.endDate >= today);
    const using = (key: 'workoutPlanId' | 'mealPlanId' | 'videoId', id: string) => new Set(running.filter(p => p.items.some(i => i[key] === id)).map(p => p.linkId)).size;
    res.json({
        workouts: workouts.map(w => ({ ...w, clients: using('workoutPlanId', w.id) })),
        mealPlans: mealPlans.map(m => ({ ...m, clients: using('mealPlanId', m.id) })),
        videos: videos.map(v => ({ ...v, clients: using('videoId', v.id) })),
        plans: await Promise.all(plans.map(async p => {
            // This week so far, counting only what the client shares
            const tasks = p.endDate < today ? [] : (await tasksFor(p.link.clientId, [p], monday, differenceInCalendarDays(parseISO(today), parseISO(monday)) + 1)).filter(visibleTo(sharesOf(p.link)));
            return {
                id: p.id, clientId: p.linkId, clientName: p.link.clientName, startDate: p.startDate, endDate: p.endDate, items: p.items.map(itemView),
                due: tasks.length, done: tasks.filter(t => t.done).length,
            };
        })),
    });
};

// ─── TRAINER: VIDEOS ─────────────────────────────────────────────────────────

const videoFields = (b: any) => ({ kind: VIDEO_KINDS.includes(b?.kind) ? b.kind as string : 'workout', minutes: cleanInt(b?.minutes, 1, 600), note: cleanText(b?.note, 300) });

/** YouTube says whether others can watch it, and what it's called. Only the video's id is sent. */
async function askYoutube(id: string): Promise<{ title: string | null } | 'private' | 'missing'> {
    try {
        const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
        if (res.status === 401 || res.status === 403) return 'private';
        if (res.status === 400 || res.status === 404) return 'missing';
        const data: any = res.ok ? await res.json() : null;
        return { title: cleanText(data?.title, 120) };
    } catch { return { title: null }; }
}

export const addVideo = async (req: AuthRequest, res: Response) => {
    const trainerId = me(req);
    const youtubeId = videoId(typeof req.body?.url === 'string' ? req.body.url.trim() : null);
    if (!youtubeId) return fail(res, 400, "That isn't a YouTube video link. Copy it from YouTube's Share button.");
    if (await prisma.trainerVideo.findFirst({ where: { trainerId, youtubeId } })) return fail(res, 409, 'You already added this video.');
    if (await prisma.trainerVideo.count({ where: { trainerId } }) >= 500) return fail(res, 409, 'You have 500 videos. Remove some first.');
    const found = await askYoutube(youtubeId);
    if (found === 'private') return fail(res, 400, "Clients can't watch this video here. On YouTube, set it to Public or Unlisted and allow embedding.");
    if (found === 'missing') return fail(res, 400, "YouTube can't find this video. Check the link.");
    const title = cleanText(req.body?.title, 120) || found.title || 'Video';
    res.status(201).json({ ...await prisma.trainerVideo.create({ data: { trainerId, youtubeId, title, ...videoFields(req.body) } }), clients: 0 });
};

export const updateVideo = async (req: AuthRequest, res: Response) => {
    const title = cleanText(req.body?.title, 120);
    if (!title) return fail(res, 400, 'Give the video a name.');
    const { count } = await prisma.trainerVideo.updateMany({ where: { id: req.params.id, trainerId: me(req) }, data: { title, ...videoFields(req.body) } });
    if (!count) return fail(res, 404, 'This video is gone.');
    res.json({ ok: true });
};

export const deleteVideo = async (req: AuthRequest, res: Response) => {
    const where = { id: req.params.id, trainerId: me(req) };
    const n = await clientsUsing({ video: where });
    if (n) return fail(res, 409, inUse('video', n));
    await prisma.trainerVideo.deleteMany({ where });
    res.json({ ok: true });
};

// ─── TRAINER: MEAL PLANS ─────────────────────────────────────────────────────

function mealPlanFrom(b: any) {
    const name = cleanText(b?.name, 80);
    const seen = new Set<string>();
    const meals = (Array.isArray(b?.meals) ? b.meals.slice(0, 60) : []).flatMap((m: any) => {
        const weekday = cleanInt(m?.weekday, 1, 7);
        const food = cleanText(m?.food, 200);
        const key = `${weekday}${m?.mealType}`;
        if (!weekday || !food || !MEALS.includes(m?.mealType) || seen.has(key)) return [];
        seen.add(key);
        return [{ weekday, mealType: m.mealType as string, food, calories: cleanInt(m?.calories, 0, 9999) }];
    });
    if (!name) return 'Give the meal plan a name.';
    if (!meals.length) return 'Add at least one meal.';
    const data = { name, note: cleanText(b?.note, 500), calories: cleanInt(b?.calories, 1, 9999), protein: cleanInt(b?.protein, 1, 999), carbs: cleanInt(b?.carbs, 1, 999), fat: cleanInt(b?.fat, 1, 999) };
    return { data, meals };
}

export const addMealPlan = async (req: AuthRequest, res: Response) => {
    const plan = mealPlanFrom(req.body);
    if (typeof plan === 'string') return fail(res, 400, plan);
    if (await prisma.mealPlan.count({ where: { trainerId: me(req) } }) >= 200) return fail(res, 409, 'You have 200 meal plans. Remove some first.');
    res.status(201).json(await prisma.mealPlan.create({ data: { trainerId: me(req), ...plan.data, meals: { create: plan.meals } }, include: { meals: true } }));
};

export const updateMealPlan = async (req: AuthRequest, res: Response) => {
    const plan = mealPlanFrom(req.body);
    if (typeof plan === 'string') return fail(res, 400, plan);
    const { id } = req.params;
    if (!await prisma.mealPlan.findFirst({ where: { id, trainerId: me(req) } })) return fail(res, 404, 'This meal plan is gone.');
    const [, saved] = await prisma.$transaction([
        prisma.mealPlanMeal.deleteMany({ where: { mealPlanId: id } }),
        prisma.mealPlan.update({ where: { id }, data: { ...plan.data, meals: { create: plan.meals } }, include: { meals: true } }),
    ]);
    res.json(saved);
};

export const deleteMealPlan = async (req: AuthRequest, res: Response) => {
    const where = { id: req.params.id, trainerId: me(req) };
    const n = await clientsUsing({ mealPlan: where });
    if (n) return fail(res, 409, inUse('meal plan', n));
    await prisma.mealPlan.deleteMany({ where });
    res.json({ ok: true });
};

// ─── TRAINER: SENDING PLANS ──────────────────────────────────────────────────

interface Item { workoutPlanId: string | null; mealPlanId: string | null; videoId: string | null; days: number[]; time: string | null }
const refOf = (i: { workoutPlanId: string | null; mealPlanId: string | null; videoId: string | null }) => `${i.workoutPlanId}|${i.mealPlanId}|${i.videoId}`;

/** The items as sent, checked to be the trainer's own. */
async function itemsFrom(trainerId: number, input: unknown): Promise<Item[] | string> {
    if (!Array.isArray(input) || !input.length) return 'Add a workout, meal plan or video first.';
    if (input.length > 30) return 'A plan can hold 30 items.';
    const items: Item[] = input.map((i: any) => {
        const ref = (kind: string) => (i?.kind === kind && typeof i.refId === 'string' ? i.refId : null);
        return { workoutPlanId: ref('workout'), mealPlanId: ref('meals'), videoId: ref('video'), days: cleanDays(i?.days), time: cleanTime(i?.time) };
    });
    if (new Set(items.map(refOf)).size < items.length) return 'The same thing is in the plan twice. Choose all its days in one row.';
    const ids = (key: 'workoutPlanId' | 'mealPlanId' | 'videoId') => items.flatMap(i => (i[key] ? [i[key] as string] : []));
    const [workouts, meals, videos] = [ids('workoutPlanId'), ids('mealPlanId'), ids('videoId')];
    const found = (await Promise.all([
        prisma.workoutPlan.count({ where: { id: { in: workouts }, userId: trainerId } }),
        prisma.mealPlan.count({ where: { id: { in: meals }, trainerId } }),
        prisma.trainerVideo.count({ where: { id: { in: videos }, trainerId } }),
    ])).reduce((a, b) => a + b, 0);
    return found === items.length ? items : 'Something in this plan was deleted. Remove it and try again.';
}

function datesFrom(b: any, today: string, earliest = plusDays(today, -7)): { startDate: string; endDate: string } | string {
    const { startDate, endDate } = b ?? {};
    if (!isDate(startDate) || !isDate(endDate)) return 'Choose when the plan starts and ends.';
    if (endDate < startDate) return 'The plan ends before it starts.';
    if (endDate < today) return 'The end date has passed.';
    if (startDate < earliest) return 'Start the plan this week or later.';
    if (differenceInCalendarDays(parseISO(endDate), parseISO(startDate)) >= MAX_DAYS) return 'A plan can run for up to a year.';
    return { startDate, endDate };
}

/** Sends one plan to several clients. `days` on a client replaces the shared weekdays, item by item. */
export const sendPlan = async (req: AuthRequest, res: Response) => {
    const trainerId = me(req);
    const paused = await feePaused(trainerId);
    if (paused) return fail(res, 402, paused);
    const today = todayFrom(req.body?.today);
    const items = await itemsFrom(trainerId, req.body?.items);
    if (typeof items === 'string') return fail(res, 400, items);
    const dates = datesFrom(req.body, today);
    if (typeof dates === 'string') return fail(res, 400, dates);

    const own = new Map<string, number[][] | null>();
    for (const c of (Array.isArray(req.body?.clients) ? req.body.clients : []).slice(0, 200)) {
        if (typeof c?.id === 'string') own.set(c.id, Array.isArray(c.days) ? items.map((_, n) => cleanDays(c.days[n])) : null);
    }
    const links = await prisma.trainerClient.findMany({ where: { id: { in: [...own.keys()] }, trainerId, status: 'active' }, include: { trainer: true } });
    if (!links.length) return fail(res, 400, 'Choose at least one client.');
    if (links.length < own.size) return fail(res, 409, 'Someone you chose is no longer your client. Check the list and try again.');

    const each = links.map(link => ({ link, items: items.map((i, n) => ({ ...i, days: own.get(link.id)?.[n] ?? i.days, orderIndex: n })).filter(i => i.days.length) }));
    const none = each.find(e => !e.items.length);
    if (none) return fail(res, 400, each.length > 1 ? `Choose at least one weekday for ${none.link.clientName}.` : 'Choose at least one weekday.');

    const before = { linkId: { in: links.map(l => l.id) }, status: 'active', endDate: { gte: dates.startDate } };
    await prisma.$transaction([
        // Sending a new plan takes over from the one they have, so nobody follows two by accident
        ...(req.body?.replace === false ? [] : [
            prisma.clientPlan.updateMany({ where: { ...before, startDate: { gte: dates.startDate } }, data: { status: 'stopped' } }),
            prisma.clientPlan.updateMany({ where: before, data: { endDate: plusDays(dates.startDate, -1) } }),
        ]),
        ...each.map(e => prisma.clientPlan.create({ data: { linkId: e.link.id, ...dates, items: { create: e.items } } })),
    ]);
    for (const { link } of each) pushNotice(req, link.clientId, `${link.trainer.name} sent you a plan`, dates.startDate <= today ? 'Open HealthWise to see what is on today.' : `It starts on ${format(parseISO(dates.startDate), 'EEEE d MMMM')}.`, '/?open=plan');
    res.status(201).json({ sent: each.length });
};

const ownPlan = (req: AuthRequest) => prisma.clientPlan.findFirst({ where: { id: req.params.id, status: 'active', link: { trainerId: me(req), status: 'active' } }, include: { items: true, link: { include: { trainer: true } } } });

export const updatePlan = async (req: AuthRequest, res: Response) => {
    const plan = await ownPlan(req);
    if (!plan) return fail(res, 404, 'This plan has been stopped.');
    const today = todayFrom(req.body?.today);
    const items = await itemsFrom(me(req), req.body?.items);
    if (typeof items === 'string') return fail(res, 400, items);
    const dates = datesFrom(req.body, today, plan.startDate < today ? plan.startDate : undefined);
    if (typeof dates === 'string') return fail(res, 400, dates);
    if (!items.every(i => i.days.length)) return fail(res, 400, 'Choose at least one weekday for everything in the plan.');

    // Rows that stay keep their id, and with it what the client already ticked off
    const before = new Map(plan.items.map(i => [refOf(i), i.id]));
    const keep = items.flatMap(i => before.get(refOf(i)) ?? []);
    await prisma.$transaction([
        prisma.clientPlanItem.deleteMany({ where: { planId: plan.id, id: { notIn: keep } } }),
        ...items.map((i, orderIndex) => {
            const id = before.get(refOf(i));
            return id ? prisma.clientPlanItem.update({ where: { id }, data: { days: i.days, time: i.time, orderIndex } }) : prisma.clientPlanItem.create({ data: { planId: plan.id, ...i, orderIndex } });
        }),
        prisma.clientPlan.update({ where: { id: plan.id }, data: dates }),
    ]);
    pushNotice(req, plan.link.clientId, `${plan.link.trainer.name} changed your plan`, 'Open HealthWise to see what is new.', '/?open=plan');
    res.json({ ok: true });
};

export const stopPlan = async (req: AuthRequest, res: Response) => {
    const plan = await ownPlan(req);
    if (plan) await prisma.clientPlan.update({ where: { id: plan.id }, data: { status: 'stopped' } });
    res.json({ ok: true });
};

/** One client's last two weeks of the plan, for the trainer. Follows the client's sharing choices. */
export const clientProgress = async (req: AuthRequest, res: Response) => {
    const link = await prisma.trainerClient.findFirst({ where: { id: req.params.id, trainerId: me(req), status: 'active' } });
    if (!link) return fail(res, 404, 'This person is no longer on your list.');
    const today = todayFrom(req.query.today);
    const from = plusDays(today, -13);
    const plans = await prisma.clientPlan.findMany({ where: { linkId: link.id, status: 'active', endDate: { gte: from } }, orderBy: { startDate: 'asc' }, include: { items: ITEMS } });
    const shares = sharesOf(link);
    const tasks = (await tasksFor(link.clientId, plans, from, 14)).filter(visibleTo(shares));
    res.json({
        plans: plans.filter(p => p.endDate >= today).map(p => ({ id: p.id, clientId: link.id, clientName: link.clientName, startDate: p.startDate, endDate: p.endDate, items: p.items.map(itemView) })),
        days: Array.from({ length: 14 }, (_, n) => {
            const date = plusDays(from, n);
            const due = tasks.filter(t => t.date === date);
            return { date, due: due.length, done: due.filter(t => t.done).length };
        }),
        feelings: tasks.filter(t => t.feeling).reverse().slice(0, 5).map(t => ({ date: t.date, title: t.title, feeling: t.feeling })),
        hidden: [!shares.workouts && 'workouts', !shares.meals && 'meals'].filter(Boolean),
    });
};

// ─── CLIENT ──────────────────────────────────────────────────────────────────

/** My plan for the week that holds `date`. */
export const getMyPlan = async (req: AuthRequest, res: Response) => {
    const clientId = me(req);
    const today = todayFrom(req.query.today);
    const from = mondayOf(isDate(req.query.date) ? req.query.date : today);
    const plans = await prisma.clientPlan.findMany({
        where: { ...myPlans(clientId), endDate: { gte: today < from ? today : from } }, orderBy: { startDate: 'asc' }, include: { items: ITEMS, link: { include: { trainer: true } } },
    });
    const tasks = await tasksFor(clientId, plans, from, 7);
    const workoutIds = [...new Set(tasks.flatMap(t => t.workoutPlanId ?? []))];
    res.json({
        from,
        plans: plans.filter(p => p.endDate >= today).map(p => ({ id: p.id, trainerName: p.link.trainer.name, startDate: p.startDate, endDate: p.endDate })),
        tasks: tasks.map(({ planId, ...t }) => ({ ...t, trainerName: plans.find(p => p.id === planId)!.link.trainer.name })),
        workouts: workoutIds.length ? await prisma.workoutPlan.findMany({ where: { id: { in: workoutIds } }, include: { exercises: EXERCISES } }) : [],
    });
};

/** Ticks something off, or unticks it. A ticked meal is also logged in Meals. */
export const tickTask = async (req: AuthRequest, res: Response) => {
    const clientId = me(req);
    const { itemId, date, done } = req.body ?? {};
    const today = todayFrom(req.body?.today);
    if (typeof itemId !== 'string' || !isDate(date)) return fail(res, 400, 'Choose something from your plan.');
    if (date > today) return fail(res, 400, "You can tick this off when the day comes.");
    if (date < plusDays(today, -7)) return fail(res, 400, 'This was more than a week ago.');
    const plan = await prisma.clientPlan.findFirst({ where: { ...myPlans(clientId), items: { some: { id: itemId } } }, include: { items: { ...ITEMS, where: { id: itemId } } } });
    const task = plan && (await tasksFor(clientId, [plan], date, 1)).find(t => t.kind !== 'meal' || t.mealType === req.body?.mealType);
    if (!task) return fail(res, 404, 'Your trainer changed this plan. Open it again to see what is new.');

    const mealType = task.mealType ?? '';
    const where = { itemId_date_mealType: { itemId, date, mealType } };
    const feeling = task.kind === 'video' && FEELINGS.includes(req.body?.feeling) ? req.body.feeling as string : null;
    await prisma.$transaction(async tx => {
        const tick = await tx.planTick.findUnique({ where });
        if (done === false) {
            if (!tick) return;
            if (tick.mealLogId) await tx.mealLog.deleteMany({ where: { id: tick.mealLogId, userId: clientId } });
            await tx.planTick.delete({ where });
        } else if (tick) {
            if (feeling) await tx.planTick.update({ where, data: { feeling } });
        } else {
            const meal = task.kind === 'meal' ? await tx.mealLog.create({ data: { userId: clientId, date, mealType, foodItems: task.title, calories: task.calories, time: cleanTime(req.body?.time) } }) : null;
            await tx.planTick.create({ data: { itemId, date, mealType, feeling, mealLogId: meal?.id } });
        }
    }).catch((e: any) => { if (e?.code !== 'P2002' && e?.code !== 'P2025') throw e; }); // two taps at once: the first one counts
    res.json({ ok: true });
};
