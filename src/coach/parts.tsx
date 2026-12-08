import { useEffect, type FormEvent, type ReactNode } from 'react';
import { differenceInCalendarDays, format, isSameYear, parseISO } from 'date-fns';
import { X } from 'lucide-react';

// ─── TYPES ───────────────────────────────────────────────────────────────────

export type ShareKey = 'workouts' | 'meals' | 'body' | 'habits' | 'vitals';
export type Shares = Record<ShareKey, boolean>;

export interface Trainer { userId: number; name: string; headline: string | null; active: boolean; freeUntil: string }

/** Someone who trains me, or wants to. */
export interface MyTrainer {
    id: string; status: 'invited' | 'active'; trainerName: string; headline: string | null;
    message: string | null; monthlyFee: number | null; since: string | null; shares: Shares;
    booking: boolean;   // takes session requests
}

/** A session I'm running with a client right now. */
export interface LiveNow { id: string; clientId: string; clientName: string }
export type OnTrain = (clientId: string, name: string) => void;

/** A month I owe a trainer, due soon or late. */
export interface Due { id: string; month: string; dueDate: string; amount: number; trainerName: string }

export interface Coaching { trainer: Trainer | null; requests: number; toCheck: number; feeOwed: number; due: Due[]; paid: boolean; live: LiveNow[]; feePerClient: number; freeMonths: number; trainers: MyTrainer[] }

export interface Client {
    id: string; name: string; phone: string; status: 'invited' | 'active'; goal: string | null; monthlyFee: number | null; dueDay: number | null; workoutsPerWeek: number | null;
    message: string | null; invitedAt: string; remindedAt: string | null; since: string | null; shares: Shares;
    planEnds: string | null;
    workouts: { lastWeek: number; target: number | null; weeks: boolean[]; lastWorkout: string | null; attention: string | null } | null;
}

export interface ClientList {
    clients: Client[]; canRemind: boolean;
    recent: { id: string; clientId: string; name: string; date: string; workout: string; sets: number }[];
}

export const SHARES: { key: ShareKey; label: string; sub: string }[] = [
    { key: 'workouts', label: 'Workouts', sub: 'Sets, weights and dates' },
    { key: 'meals', label: 'Meals and water', sub: 'What you log each day' },
    { key: 'body', label: 'Weight and waist', sub: 'Your progress over time' },
    { key: 'habits', label: 'Streaks and fasting', sub: 'Habits and fasting hours' },
    { key: 'vitals', label: 'Vitals', sub: 'Blood pressure, glucose, heart rate' },
];

export const first = (name: string) => name.split(' ')[0];
export const lkr = (n: number) => `LKR ${n.toLocaleString()}`;

/** "Today", "Yesterday", "Saturday", "24 Nov" */
export function ago(date: string | null | undefined): string {
    if (!date) return 'Never';
    const d = parseISO(date);
    const days = differenceInCalendarDays(new Date(), d);
    return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? format(d, 'EEEE') : format(d, isSameYear(d, new Date()) ? 'd MMM' : 'd MMM yyyy');
}

/** For the middle of a sentence: "today", "was due 25 Nov". Weekdays and months keep their capital. */
export const lower = (s: string) => s.replace(/^(Today|Yesterday|Never|Due|Was|Not)/, w => w.toLowerCase());

// ─── PIECES ──────────────────────────────────────────────────────────────────

const FACES = ['#8C3B5E', '#2F5F8F', '#1F6E57', '#8A4B12', '#5B4A97', '#3F6621', '#9F382D', '#2A6672'];

/** Initials on a colour that stays the same for each person. */
export function Face({ name, size = 42 }: { name: string; size?: number }) {
    const initials = name.split(' ').filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';
    const at = [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % FACES.length;
    return <span className="c-face" aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.36, background: FACES[at] }}>{initials}</span>;
}

export function Switch({ on, label, sub, onChange }: { on: boolean; label: string; sub?: string; onChange: (on: boolean) => void }) {
    return (
        <button type="button" className="c-switch" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
            <span className="w-grow"><span className="c-strong">{label}</span>{sub && <span className="w-sub" style={{ display: 'block' }}>{sub}</span>}</span>
            <i className={on ? 'on' : ''} />
        </button>
    );
}

export function ShareSwitches({ shares, onChange }: { shares: Shares; onChange: (s: Shares) => void }) {
    return <div className="c-switches">{SHARES.map(s => <Switch key={s.key} on={shares[s.key]} label={s.label} sub={s.sub} onChange={on => onChange({ ...shares, [s.key]: on })} />)}</div>;
}

/** A bottom sheet on phones, a centred dialog on bigger screens. */
export function Sheet({ title, sub, onClose, onSubmit, children, foot }: {
    title: string; sub?: ReactNode; onClose: () => void; onSubmit?: () => void; children: ReactNode; foot?: ReactNode;
}) {
    useEffect(() => {
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', esc);
        return () => window.removeEventListener('keydown', esc);
    }, [onClose]);
    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
                <div className="modal-handle" />
                <form onSubmit={(e: FormEvent) => { e.preventDefault(); onSubmit?.(); }}>
                    <div className="w-card-head">
                        <div style={{ minWidth: 0 }}><h2 style={{ fontSize: 20, fontWeight: 800 }}>{title}</h2>{sub && <p>{sub}</p>}</div>
                        <button type="button" className="w-iconbtn plain" aria-label="Close" onClick={onClose} style={{ margin: -8 }}><X size={20} /></button>
                    </div>
                    {children}
                    {foot && <div className="c-foot">{foot}</div>}
                </form>
            </div>
        </div>
    );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
    return <label className="c-field"><span>{label}{hint && <small> {hint}</small>}</span>{children}</label>;
}

export const Problem = ({ text }: { text: string }) => (text ? <p role="alert" className="c-problem">{text}</p> : null);

export function WorkoutBar({ w }: { w: NonNullable<Client['workouts']> }) {
    const target = w.target ?? 0;
    const share = target ? Math.min(1, w.lastWeek / target) : w.lastWeek ? 1 : 0;
    return (
        <span className="c-bar-row">
            <span className="w-bar" style={{ margin: 0 }}><i style={{ width: `${share * 100}%`, background: target && share < 0.5 ? '#B3322B' : '#1F8A70' }} /></span>
            <span>{target ? `${w.lastWeek} of ${target}` : w.lastWeek}</span>
        </span>
    );
}
