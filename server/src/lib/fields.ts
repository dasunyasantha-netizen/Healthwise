import type { Response } from 'express';
import { isDate } from './plans';

/**
 * What a request may write to a record. Never hand `req.body` to Prisma: it would let someone
 * set `userId` or write to linked records through their own.
 */
type Check<T> = (v: unknown) => v is T;
type Fields = Record<string, Check<any>>;
type Picked<F extends Fields> = { [K in keyof F]?: F[K] extends Check<infer T> ? T : never };

export const text: Check<string> = (v): v is string => typeof v === 'string' && !v.includes('\0');
export const bool: Check<boolean> = (v): v is boolean => typeof v === 'boolean';
export const num: Check<number> = (v): v is number => typeof v === 'number' && Number.isFinite(v);
export const int: Check<number> = (v): v is number => Number.isInteger(v) && Math.abs(v as number) < 2 ** 31;
/** A day, or empty when the date picker was cleared. */
export const day: Check<string> = (v): v is string => v === '' || isDate(v);
/** A moment as JSON writes it, e.g. 2026-12-08T09:30:00.000Z */
export const moment: Check<string> = (v): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString() === v;
export const oneOf = (...values: string[]): Check<string> => (v): v is string => values.includes(v as string);
export const listOf = <T>(check: Check<T>): Check<T[]> => (v): v is T[] => Array.isArray(v) && v.every(check);
export const orNull = <T>(check: Check<T>): Check<T | null> => (v): v is T | null => v === null || check(v);

/** The listed fields from a request; anything else in it is ignored. Answers 400 and gives null when one has the wrong type or a required one is missing. */
export function pick<F extends Fields, R extends keyof F & string = never>(res: Response, body: any, fields: F, required: R[] = []): (Picked<F> & Required<Pick<Picked<F>, R>>) | null {
    const out: Record<string, unknown> = {};
    for (const [key, check] of Object.entries(fields)) {
        const value = body?.[key];
        if (value === undefined ? (required as string[]).includes(key) : !check(value)) {
            res.status(400).json({ error: `Check the value for ${key}.` });
            return null;
        }
        if (value !== undefined) out[key] = value;
    }
    return out as any;
}
