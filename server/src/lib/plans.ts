import type { Prisma } from '@prisma/client';
import { addDays, format, getISODay, isValid, parseISO } from 'date-fns';
import prisma from '../prisma';
import { NO_SHARES, Shares } from './coaching';

/**
 * Plans a trainer sends to a client: workouts, meals and videos, each on chosen weekdays
 * (1 = Monday), repeating from the start date to the end date. What happens on a given day
 * is always worked out here, for the client's screen and for the trainer's progress numbers.
 */
export const MEALS = ['breakfast', 'lunch', 'snack', 'dinner'] as const;
export type MealType = typeof MEALS[number];
export const VIDEO_KINDS = ['workout', 'stretch', 'meditation'];
export const FEELINGS = ['tense', 'okay', 'calm'];

const day = (d: Date) => format(d, 'yyyy-MM-dd');
export const plusDays = (date: string, n: number) => day(addDays(parseISO(date), n));
export const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && isValid(parseISO(v));
export const cleanTime = (v: unknown) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null);

/** Weekdays 1 to 7, sorted, once each. */
export const cleanDays = (v: unknown): number[] =>
    Array.isArray(v) ? [...new Set(v.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 7))].sort() : [];

export function videoId(url: unknown): string | null {
    const m = typeof url === 'string' && url.match(/^(?:https?:\/\/)?(?:(?:www\.|m\.|music\.)?youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})(?![\w-])/i);
    return m ? m[1] : null;
}

/** Plan items with what each one points to. */
export const ITEMS = {
    orderBy: { orderIndex: 'asc' },
    include: {
        workoutPlan: { select: { id: true, name: true, notes: true, _count: { select: { exercises: true } } } },
        mealPlan: { include: { meals: true } },
        video: true,
    },
} satisfies Prisma.ClientPlan$itemsArgs;

export type FullPlan = Prisma.ClientPlanGetPayload<{ include: { items: typeof ITEMS } }>;

export interface Task {
    key: string; itemId: string; kind: 'workout' | 'meal' | 'video'; date: string; title: string; time: string | null; note: string | null;
    done: boolean;
    logged: boolean;                // a workout finished in the app; there is nothing to untick
    workoutPlanId?: string;
    mealType?: MealType; calories?: number | null;
    video?: { youtubeId: string; kind: string; minutes: number | null; note: string | null };
    feeling?: string | null;
}

/** Every task on every day from `from`, in the order of a normal day. */
export async function tasksFor(clientId: number, plans: FullPlan[], from: string, days: number): Promise<(Task & { planId: string })[]> {
    const to = plusDays(from, days - 1);
    const items = plans.flatMap(p => p.items);
    const workoutIds = items.flatMap(i => (i.workoutPlanId ? [i.workoutPlanId] : []));
    const [ticks, sessions] = await Promise.all([
        prisma.planTick.findMany({ where: { itemId: { in: items.map(i => i.id) }, date: { gte: from, lte: to } } }),
        workoutIds.length ? prisma.workoutSession.findMany({
            where: { userId: clientId, status: 'completed', workoutPlanId: { in: workoutIds }, date: { gte: from, lte: to } }, select: { date: true, workoutPlanId: true },
        }) : [],
    ]);
    const ticked = new Map(ticks.map(t => [`${t.itemId}|${t.date}|${t.mealType}`, t]));
    const finished = new Set(sessions.map(s => `${s.workoutPlanId}|${s.date}`));
    const out: (Task & { planId: string })[] = [];

    for (let n = 0; n < days; n++) {
        const date = plusDays(from, n);
        const weekday = getISODay(parseISO(date));
        for (const plan of plans) {
            if (date < plan.startDate || date > plan.endDate) continue;
            for (const item of plan.items) {
                if (!item.days.includes(weekday)) continue;
                const base = { planId: plan.id, itemId: item.id, date, time: item.time, note: null as string | null };
                if (item.workoutPlan) {
                    const key = `${item.id}|${date}|`;
                    const logged = finished.has(`${item.workoutPlanId}|${date}`);
                    out.push({ ...base, key, kind: 'workout', title: item.workoutPlan.name, note: item.workoutPlan.notes, workoutPlanId: item.workoutPlan.id, logged, done: logged || ticked.has(key) });
                } else if (item.video) {
                    const key = `${item.id}|${date}|`;
                    const { youtubeId, kind, minutes, note, title } = item.video;
                    out.push({ ...base, key, kind: 'video', title, video: { youtubeId, kind, minutes, note }, logged: false, done: ticked.has(key), feeling: ticked.get(key)?.feeling ?? null });
                } else if (item.mealPlan) {
                    const { calories, protein, carbs, fat } = item.mealPlan;
                    const aim = [calories && `${calories.toLocaleString('en')} kcal`, protein && `${protein} g protein`, carbs && `${carbs} g carbs`, fat && `${fat} g fat`].filter(Boolean).join(', ');
                    const note = [aim && `Aim for ${aim} a day.`, item.mealPlan.note].filter(Boolean).join(' ') || null;
                    for (const mealType of MEALS) {
                        const meal = item.mealPlan.meals.find(m => m.weekday === weekday && m.mealType === mealType);
                        if (!meal) continue;
                        const key = `${item.id}|${date}|${mealType}`;
                        out.push({ ...base, key, kind: 'meal', title: meal.food, note, mealType, calories: meal.calories, logged: false, done: ticked.has(key) });
                    }
                }
            }
        }
    }
    return out;
}

/** What the trainer may know about: workouts and meals follow the client's sharing choices. Video screens say the trainer sees them. */
export const visibleTo = (shares: Shares) => (t: Task) => (t.kind === 'workout' ? shares.workouts : t.kind === 'meal' ? shares.meals : true);

/** Ends trainer links, with their plans and coming sessions, so inviting someone again starts clean. */
export async function endLinks(where: Prisma.TrainerClientWhereInput): Promise<void> {
    await prisma.$transaction([
        // Coming months they haven't paid anything for
        prisma.trainingMonth.deleteMany({ where: { dueDate: { gte: day(new Date()) }, link: where, payments: { none: {} } } }),
        prisma.trainingSession.updateMany({ where: { status: { in: ['requested', 'offered', 'booked'] }, date: { gte: day(new Date()) }, link: where }, data: { status: 'cancelled' } }),
        prisma.clientPlan.updateMany({ where: { status: 'active', link: where }, data: { status: 'stopped' } }),
        prisma.trainerClient.updateMany({ where, data: { status: 'ended', endedAt: new Date(), ...NO_SHARES } }),
    ]);
}

/** Plans I'm following, from trainers I still train with. */
export const myPlans = (clientId: number): Prisma.ClientPlanWhereInput => ({ status: 'active', link: { clientId, status: 'active' } });

/** How many clients have this in a plan that is running or about to start. */
export async function clientsUsing(item: Prisma.ClientPlanItemWhereInput): Promise<number> {
    const plans = await prisma.clientPlan.findMany({
        where: { status: 'active', endDate: { gte: plusDays(day(new Date()), -1) }, link: { status: 'active' }, items: { some: item } }, distinct: ['linkId'], select: { linkId: true },
    });
    return plans.length;
}

export const inUse = (what: string, n: number) => `${n} client${n === 1 ? ' has' : 's have'} this ${what} in their plan. Change or stop ${n === 1 ? 'that plan' : 'those plans'} first.`;
