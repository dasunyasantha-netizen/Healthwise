import type { Trainer } from '@prisma/client';
import { getISODay, parseISO } from 'date-fns';
import { cleanInt, cleanText } from './coaching';
import { cleanTime, isDate, plusDays } from './plans';

/**
 * Training sessions between a trainer and a client. Dates and times are Sri Lankan clock time,
 * so "already started" never depends on the server's or the phone's own clock.
 *
 * requested  the client asked, the trainer answers
 * offered    the trainer suggested another time, the client answers
 * booked     on both calendars
 * declined, cancelled
 */
export const OPEN = ['requested', 'offered', 'booked'];
export const BOOK_AHEAD = 28;       // days a client can look ahead
export const MAX_ASKED = 5;         // requests a client can have waiting with one trainer

export type Hours = Record<string, [string, string][]>;     // weekday 1 to 7, then open times
export interface When { date: string; time: string; minutes: number }

export function now(): { date: string; time: string } {
    const [date, time] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Colombo', dateStyle: 'short', timeStyle: 'short' }).format(new Date()).split(' ');
    return { date, time };
}

export const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function started(s: { date: string; time: string }): boolean {
    const n = now();
    return s.date < n.date || (s.date === n.date && s.time <= n.time);
}

export function ended(s: When): boolean {
    const n = now();
    return s.date < n.date || (s.date === n.date && mins(s.time) + s.minutes <= mins(n.time));
}

export const overlaps = (a: When, b: When, gap = 0) => a.date === b.date && mins(a.time) < mins(b.time) + b.minutes + gap && mins(b.time) < mins(a.time) + a.minutes + gap;

/** A real date and time that ends the same day. */
export function cleanWhen(b: any, minutes: number): When | null {
    const time = cleanTime(b?.time);
    const length = cleanInt(b?.minutes, 15, 240) ?? minutes;
    return isDate(b?.date) && time && mins(time) + length <= 24 * 60 ? { date: b.date, time, minutes: length } : null;
}

/** Up to four open periods a day, in order and not overlapping. Anything else is dropped. */
export function cleanHours(v: any): Hours {
    const out: Hours = {};
    for (let d = 1; d <= 7; d++) {
        const list: [string, string][] = [];
        const given: any[] = Array.isArray(v?.[d]) ? v[d].filter(Array.isArray) : [];
        for (const [a, b] of given.sort((x, y) => String(x[0]).localeCompare(String(y[0])))) {
            const from = cleanTime(a), to = cleanTime(b);
            if (from && to && from < to && list.length < 4 && (!list.length || from >= list[list.length - 1][1])) list.push([from, to]);
        }
        if (list.length) out[d] = list;
    }
    return out;
}

export const settingsOf = (t: Trainer) => ({
    minutes: t.sessionMinutes, breakMinutes: t.breakMinutes, place: t.place, hours: t.hours as Hours | null, daysOff: t.daysOff.filter(d => d >= now().date),
});

export const takesBookings = (t: Trainer) => Object.keys((t.hours as Hours | null) ?? {}).length > 0;

export const settingsData = (b: any) => ({
    sessionMinutes: cleanInt(b?.minutes, 15, 240) ?? 60, breakMinutes: cleanInt(b?.breakMinutes, 0, 120) ?? 0, place: cleanText(b?.place, 80), hours: cleanHours(b?.hours),
});

/** The times a client can ask for, day by day. Closed days are left out; `busy` times come back as taken, with no names. */
export function slots(t: Trainer, busy: When[], from: string, days: number) {
    const hours = (t.hours as Hours | null) ?? {};
    const out: { date: string; times: { time: string; taken: boolean }[] }[] = [];
    for (let n = 0; n < days; n++) {
        const date = plusDays(from, n);
        if (t.daysOff.includes(date)) continue;
        const times: { time: string; taken: boolean }[] = [];
        for (const [a, b] of hours[getISODay(parseISO(date))] ?? []) {
            for (let m = mins(a); m + t.sessionMinutes <= mins(b); m += t.sessionMinutes + t.breakMinutes) {
                const when = { date, time: hhmm(m), minutes: t.sessionMinutes };
                if (!started(when)) times.push({ time: when.time, taken: busy.some(s => overlaps(when, s, t.breakMinutes)) });
            }
        }
        if (times.length) out.push({ date, times });
    }
    return out;
}
