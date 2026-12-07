import type { TrainerClient } from '@prisma/client';
import { addDays, differenceInCalendarDays, format, parseISO, startOfWeek } from 'date-fns';

/**
 * Trainers and their clients. A trainer sees only what the client switched on, so every
 * read of a client's records goes through `sharesOf` here, on the server.
 */
export const SHARE_KEYS = ['workouts', 'meals', 'body', 'habits', 'vitals'] as const;
export type ShareKey = typeof SHARE_KEYS[number];
export type Shares = Record<ShareKey, boolean>;

export const FREE_MONTHS = 3;
export const FEE_PER_CLIENT = 200; // LKR a month, paid by the trainer after the free months

export const sharesOf = (l: TrainerClient): Shares => ({
    workouts: l.shareWorkouts, meals: l.shareMeals, body: l.shareBody, habits: l.shareHabits, vitals: l.shareVitals,
});

/** Only an explicit true switches something on. */
export function shareData(input: any) {
    const on = (k: ShareKey) => input?.[k] === true;
    return { shareWorkouts: on('workouts'), shareMeals: on('meals'), shareBody: on('body'), shareHabits: on('habits'), shareVitals: on('vitals') };
}

export const NO_SHARES = shareData(null);

export function cleanText(value: unknown, max: number): string | null {
    if (typeof value !== 'string') return null;
    return value.trim().slice(0, max) || null;
}

export function cleanInt(value: unknown, min: number, max: number): number | null {
    if (value === null || value === undefined || value === '') return null;
    const n = Math.round(Number(value));
    return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

/** The caller's own date (their phone knows the time zone), within a day of ours. */
export function todayFrom(value: unknown): string {
    const fallback = format(new Date(), 'yyyy-MM-dd');
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return fallback;
    const days = differenceInCalendarDays(parseISO(value), parseISO(fallback));
    return Math.abs(days) <= 1 ? value : fallback;
}

export interface WorkoutSummary {
    lastWeek: number;
    target: number | null;
    weeks: boolean[];          // last 4 full weeks, oldest first
    lastWorkout: string | null;
    attention: string | null;
}

export function summarise(dates: string[], lastWorkout: string | null, target: number | null, since: string, today: string): WorkoutSummary {
    const monday = startOfWeek(parseISO(today), { weekStartsOn: 1 });
    const inWeek = (back: number) => {
        const from = format(addDays(monday, -7 * back), 'yyyy-MM-dd');
        const to = format(addDays(monday, -7 * (back - 1)), 'yyyy-MM-dd');
        return dates.filter(d => d >= from && d < to).length;
    };
    const lastWeek = inWeek(1);
    const weeks = [4, 3, 2, 1].map(b => inWeek(b) >= (target || 1));
    const clientDays = differenceInCalendarDays(parseISO(today), parseISO(since));
    const wholeWeek = since <= format(addDays(monday, -7), 'yyyy-MM-dd');

    let attention: string | null = null;
    // Count the quiet days from whichever is later: their last workout or the day they joined
    const from = lastWorkout && lastWorkout > since ? lastWorkout : since;
    const quiet = differenceInCalendarDays(parseISO(today), parseISO(from));
    if (!lastWorkout && clientDays >= 7) attention = 'No workouts yet';
    else if (lastWorkout && quiet >= 7) attention = `No workout for ${quiet} days`;
    else if (target && wholeWeek && lastWeek < target) attention = `Missed ${target - lastWeek} of ${target} last week`;
    return { lastWeek, target, weeks, lastWorkout, attention };
}
