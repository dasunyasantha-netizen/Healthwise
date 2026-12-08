import { useCallback, useEffect, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { CalendarPlus, Check, Plus, Trash2, TriangleAlert, X } from 'lucide-react';
import { api } from '../services/api';
import { confirmDialog, notifyDialog } from '../components/ConfirmDialog';
import { DatePicker } from '../components/DatePicker';
import { Card, clock, dayTitle, iso } from '../wide/ui';
import { Face, Field, first, OnTrain, Problem, Sheet } from './parts';
import { DayPicker, daysText } from './planParts';

// ─── TYPES ───────────────────────────────────────────────────────────────────

export type Hours = Record<string, [string, string][]>;     // weekday 1 to 7, then open times
export interface Session {
    id: string; clientId: string; clientName: string; trainerName: string; date: string; time: string; minutes: number; place: string | null; note: string | null;
    status: 'requested' | 'offered' | 'booked'; weekly: boolean; movesId: string | null; moves?: { date: string; time: string } | null; clash?: string | null; ended?: boolean;
}
export interface BookingSettings { minutes: number; breakMinutes: number; place: string | null; hours: Hours | null; daysOff: string[] }
export interface TrainerSessions {
    sessions: Session[]; waiting: Session[]; today: Session[]; next: Session | null; clients: { id: string; name: string }[]; settings: BookingSettings; now: { date: string; time: string };
}

// ─── TIME ────────────────────────────────────────────────────────────────────

export const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const endOf = (s: { time: string; minutes: number }) => hhmm((mins(s.time) + s.minutes) % 1440);

/** "Today, 7:15 am" or "Sat 12 Dec, 7:15 am" */
export function at(s: { date: string; time: string }): string {
    const day = dayTitle(s.date);
    return `${['Today', 'Tomorrow', 'Yesterday'].includes(day) ? day : format(parseISO(s.date), 'EEE d MMM')}, ${clock(s.time)}`;
}

/** The same inside a sentence: "today, 7:15 am" */
export const atLower = (s: { date: string; time: string }) => at(s).replace(/^(Today|Tomorrow|Yesterday)/, d => d.toLowerCase());

export const isOpen = (s: BookingSettings) => Object.keys(s.hours ?? {}).length > 0;

/** The trainer's sessions for some days, fresh again each time they come back to the app. */
export function useSessions(from: string, days: number) {
    const [data, setData] = useState<TrainerSessions | null>(null);
    const [problem, setProblem] = useState('');
    const load = useCallback(() => api.coaching.sessions(from, days).then((d: TrainerSessions) => { setData(d); setProblem(''); }).catch((e: Error) => setProblem(e.message)), [from, days]);
    useEffect(() => {
        load();
        const back = () => { if (!document.hidden) load(); };
        document.addEventListener('visibilitychange', back);
        return () => document.removeEventListener('visibilitychange', back);
    }, [load]);
    return { data, problem, load, setData };
}

/** Sends it, and asks first when it lands on another session. False means the trainer went back. */
async function orAnyway(send: (anyway: boolean) => Promise<unknown>): Promise<boolean> {
    try { await send(false); } catch (e: any) {
        if (!e.clash) throw e;
        if (!await confirmDialog({ title: 'Train them together?', message: `${e.message} You can still book this one too.`, confirmLabel: 'Book it too', cancelLabel: 'Go back', icon: <TriangleAlert size={22} /> })) return false;
        await send(true);
    }
    return true;
}

// ─── REQUESTS ────────────────────────────────────────────────────────────────

export function RequestRow({ s, onDone, onOffer }: { s: Session; onDone: () => void; onOffer: (s: Session) => void }) {
    const [busy, setBusy] = useState(false);
    const asked = s.status === 'requested';
    const run = async (send: () => Promise<unknown>) => {
        setBusy(true);
        try { if (await send() !== false) onDone(); } catch (e: any) { await notifyDialog({ title: "Couldn't do that", message: e.message }); onDone(); }
        setBusy(false);
    };
    const drop = async () => {
        if (await confirmDialog({ title: asked ? `Say no to ${first(s.clientName)}?` : 'Take back this time?', message: `${at(s)}. ${first(s.clientName)} gets a notification.`, confirmLabel: asked ? 'Say no' : 'Take it back', cancelLabel: 'Go back', tone: 'danger', icon: <X size={22} /> })) run(() => api.coaching.dropSession(s.id));
    };
    return (
        <div className="s-ask">
            <div className="s-ask-top"><Face name={s.clientName} size={40} />
                <div className="w-grow"><div className="c-strong">{s.clientName}</div><div className="s-when">{at(s)}<span>, {s.minutes} min</span></div></div>
                <button className="w-iconbtn" disabled={busy} aria-label={asked ? `Say no to ${s.clientName}` : `Take back the time for ${s.clientName}`} title={asked ? 'Say no' : 'Take back'} onClick={drop}><X size={17} /></button></div>
            {s.moves && <p className="w-sub">Instead of {atLower(s.moves)}</p>}
            {s.note && <p className="s-note">“{s.note}”</p>}
            {s.clash && <p className="s-clash"><TriangleAlert size={14} /> {first(s.clash)} is booked at this time</p>}
            {asked ? (
                <div className="p-foot">
                    <button className="w-btn" disabled={busy} onClick={() => onOffer(s)}>Other time</button>
                    <button className="w-btn primary grow" disabled={busy} onClick={() => run(() => orAnyway(anyway => api.coaching.acceptSession(s.id, anyway)))}><Check size={16} /> Accept</button>
                </div>
            ) : <div className="s-wait"><span>You suggested this. Waiting for {first(s.clientName)}.</span><button className="w-link" onClick={() => onOffer(s)}>Change</button></div>}
        </div>
    );
}

export function Requests({ list, onDone, onOffer }: { list: Session[]; onDone: () => void; onOffer: (s: Session) => void }) {
    if (!list.length) return null;
    const asked = list.filter(s => s.status === 'requested');
    return (
        <Card title="Session requests" sub={asked.length ? `${asked.length} to answer` : 'Waiting for your clients'}>
            {[...asked, ...list.filter(s => s.status === 'offered')].map(s => <RequestRow key={s.id} s={s} onDone={onDone} onOffer={onOffer} />)}
        </Card>
    );
}

// ─── ADD, CHANGE OR SUGGEST A TIME ───────────────────────────────────────────

const LENGTHS = [30, 45, 60, 75, 90, 120];
const lengths = (now: number) => [...new Set([...LENGTHS, now])].sort((a, b) => a - b);
const Lengths = ({ value, onChange }: { value: number; onChange: (n: number) => void }) => (
    <select className="input" value={value} onChange={e => onChange(Number(e.target.value))}>{lengths(value).map(n => <option key={n} value={n}>{n} minutes</option>)}</select>
);

export interface SheetStart { session?: Session; clientId?: string; date?: string; time?: string }

export function SessionSheet({ start, clients, settings, now, onClose, onDone, onOpenClient, onTrain }: {
    start: SheetStart; clients: { id: string; name: string }[]; settings: BookingSettings; now: { date: string; time: string }; onClose: () => void; onDone: () => void; onOpenClient?: (id: string) => void; onTrain?: OnTrain;
}) {
    const s = start.session;
    const offering = !!s && s.status !== 'booked';
    const [clientId, setClientId] = useState(s?.clientId ?? start.clientId ?? (clients.length === 1 ? clients[0].id : ''));
    const [date, setDate] = useState(s?.date ?? start.date ?? now.date);
    const [time, setTime] = useState(s?.time ?? start.time ?? '');
    const [minutes, setMinutes] = useState(s?.minutes ?? settings.minutes);
    const [place, setPlace] = useState(s?.place ?? '');
    const [weeks, setWeeks] = useState(1);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const name = first(s?.clientName ?? clients.find(c => c.id === clientId)?.name ?? 'your client');
    const over = !!s && `${s.date} ${s.time}` <= `${now.date} ${now.time}`;

    const save = async () => {
        if (!clientId) return setProblem('Choose a client.');
        if (!time) return setProblem('Choose a time.');
        setBusy(true); setProblem('');
        const body = { clientId, date, time, minutes, place, weeks };
        try {
            const sent = await orAnyway(anyway => (offering ? api.coaching.offerTime(s.id, { ...body, anyway }) : s ? api.coaching.changeSession(s.id, { ...body, anyway }) : api.coaching.addSession({ ...body, anyway })));
            if (sent) return onDone();
        } catch (e: any) { setProblem(e.message); }
        setBusy(false);
    };
    const cancel = async (later: boolean) => {
        if (!await confirmDialog({ title: later ? 'Cancel this and all later ones?' : 'Cancel this session?', message: `${at(s!)}${later ? ' and every week after' : ''}. ${name} gets a notification.`, confirmLabel: later ? 'Cancel them' : 'Cancel session', cancelLabel: 'Keep', tone: 'danger', icon: <X size={22} /> })) return;
        setBusy(true);
        try { await api.coaching.dropSession(s!.id, later); onDone(); } catch (e: any) { setProblem(e.message); setBusy(false); }
    };

    const open = s && onOpenClient && <button type="button" className="w-btn" onClick={() => onOpenClient(s.clientId)}>Open {name}</button>;
    const train = s && onTrain && s.status === 'booked' && s.date === now.date && <button type="button" className={`w-btn${over ? ' primary grow' : ''}`} onClick={() => { onClose(); onTrain(s.clientId, s.clientName); }}>Train {over ? `${name} ` : ''}now</button>;
    if (over) return (
        <Sheet title={s.clientName} sub={`${at(s)} to ${clock(endOf(s))}${s.place ? `, ${s.place}` : ''}`} onClose={onClose} foot={<>{open}{train}</>}><p className="w-text">This session has started, so its time can't change.</p></Sheet>
    );
    return (
        <Sheet title={offering ? 'Suggest another time' : s ? s.clientName : 'Add a session'} onClose={onClose} onSubmit={save}
            sub={offering ? `${name} asked for ${atLower(s)}. They say yes or no to your time.` : s ? `${at(s)}. Changing the time sends ${name} a notification.` : 'It goes on both calendars straight away.'}
            foot={<><button className="w-btn primary grow" disabled={busy}>{busy ? 'Saving…' : offering ? `Send to ${name}` : s ? 'Save' : weeks > 1 ? `Book ${weeks} sessions` : 'Book session'}</button>{!offering && open}{train}</>}>
            {!s && !start.clientId && (
                <Field label="Client"><select className="input" value={clientId} onChange={e => setClientId(e.target.value)}><option value="">Choose a client</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            )}
            <div className="s-date"><span>Day</span><DatePicker value={date} onChange={v => setDate(v || now.date)} /></div>
            <div className="c-pair">
                <Field label="Starts"><input className="input" type="time" step={300} value={time} onChange={e => setTime(e.target.value)} /></Field>
                <Field label="Length"><Lengths value={minutes} onChange={setMinutes} /></Field>
            </div>
            {!s && <Field label="Repeat"><select className="input" value={weeks} onChange={e => setWeeks(Number(e.target.value))}><option value={1}>Just once</option>{[4, 8, 12, 26].map(n => <option key={n} value={n}>Every week, {n} weeks</option>)}</select></Field>}
            <Field label="Place" hint={s && !offering ? '(optional)' : '(blank means the usual place)'}><input className="input" value={place} maxLength={80} placeholder={settings.place ?? 'Gym, home or park'} onChange={e => setPlace(e.target.value)} /></Field>
            <Problem text={problem} />
            {s && !offering && (
                <div className="s-cancel"><button type="button" className="w-link c-quiet" disabled={busy} onClick={() => cancel(false)}>Cancel this session</button>
                    {s.weekly && <button type="button" className="w-link c-quiet" disabled={busy} onClick={() => cancel(true)}>Cancel this and later ones</button>}</div>
            )}
        </Sheet>
    );
}

// ─── WHEN CLIENTS CAN BOOK ───────────────────────────────────────────────────

interface Period { days: number[]; from: string; to: string }

/** Days that share the same open time become one row. */
export function periodsOf(hours: Hours | null): Period[] {
    const out: Period[] = [];
    for (let d = 1; d <= 7; d++) for (const [from, to] of hours?.[d] ?? []) {
        const same = out.find(p => p.from === from && p.to === to);
        if (same) same.days.push(d); else out.push({ days: [d], from, to });
    }
    return out.sort((a, b) => a.from.localeCompare(b.from));
}

const SUGGESTED: Period[] = [{ days: [1, 2, 3, 4, 5, 6], from: '06:00', to: '10:00' }, { days: [1, 2, 3, 4, 5, 6], from: '16:00', to: '20:00' }];

const starts = (p: Period, minutes: number, gap: number) => {
    const out: string[] = [];
    if (p.from && p.to) for (let m = mins(p.from); m + minutes <= mins(p.to); m += minutes + gap) out.push(clock(hhmm(m)));
    return out;
};

export function HoursSheet({ settings, onClose, onDone }: { settings: BookingSettings; onClose: () => void; onDone: (s: BookingSettings) => void }) {
    const open = isOpen(settings);
    const [minutes, setMinutes] = useState(settings.minutes);
    const [gap, setGap] = useState(settings.breakMinutes);
    const [place, setPlace] = useState(settings.place ?? '');
    const [periods, setPeriods] = useState<Period[]>(() => (open ? periodsOf(settings.hours) : SUGGESTED));
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const set = (i: number, p: Partial<Period>) => setPeriods(list => list.map((x, n) => (n === i ? { ...x, ...p } : x)));

    const save = async (list: Period[]) => {
        const hours: Hours = {};
        for (const p of list) {
            if (!p.days.length) return setProblem('Choose at least one day for each time.');
            if (!starts(p, minutes, gap).length) return setProblem(`Each time needs room for a ${minutes} minute session.`);
            for (const d of p.days) {
                if (hours[d]?.some(([a, b]) => p.from < b && a < p.to)) return setProblem('Two of your times overlap on the same day.');
                (hours[d] ??= []).push([p.from, p.to]);
            }
        }
        setBusy(true); setProblem('');
        try { onDone(await api.coaching.saveHours({ minutes, breakMinutes: gap, place, hours })); } catch (e: any) { setProblem(e.message); setBusy(false); }
    };
    return (
        <Sheet title="When clients can book" sub="They ask for a free time, and you accept it." onClose={onClose} onSubmit={() => save(periods)}
            foot={<><button className="w-btn primary grow" disabled={busy || !periods.length}>{busy ? 'Saving…' : 'Save'}</button>{open && <button type="button" className="w-btn" disabled={busy} onClick={() => save([])}>Stop requests</button>}</>}>
            <div className="c-pair">
                <Field label="Session length"><Lengths value={minutes} onChange={setMinutes} /></Field>
                <Field label="Break between"><select className="input" value={gap} onChange={e => setGap(Number(e.target.value))}>{[...new Set([0, 5, 10, 15, 30, 45, 60, gap])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{n ? `${n} minutes` : 'No break'}</option>)}</select></Field>
            </div>
            {periods.map((p, i) => {
                const list = starts(p, minutes, gap);
                return (
                    <div key={i} className="s-period">
                        <div className="s-range">
                            <input className="input" type="time" step={900} aria-label="Open from" value={p.from} onChange={e => set(i, { from: e.target.value })} /><span>to</span>
                            <input className="input" type="time" step={900} aria-label="Open until" value={p.to} onChange={e => set(i, { to: e.target.value })} />
                            <button type="button" className="w-iconbtn plain" aria-label="Remove this time" onClick={() => setPeriods(x => x.filter((_, n) => n !== i))}><Trash2 size={17} /></button>
                        </div>
                        <DayPicker value={p.days} onChange={days => set(i, { days })} color="#176B55" label={`${clock(p.from)} to ${clock(p.to)}`} />
                        <p className="w-sub">{list.length ? `Sessions start at ${list.join(', ')}` : 'Too short for a session'}</p>
                    </div>
                );
            })}
            {periods.length < 8 && <button type="button" className="w-btn" style={{ width: '100%', marginBottom: 14 }} onClick={() => setPeriods(x => [...x, { days: [], from: '07:00', to: '09:00' }])}><Plus size={16} /> Add another time</button>}
            <Field label="Usual place" hint="(optional)"><input className="input" value={place} maxLength={80} placeholder="Gym, home or park" onChange={e => setPlace(e.target.value)} /></Field>
            <Problem text={problem} />
        </Sheet>
    );
}

export function HoursCard({ settings, onEdit }: { settings: BookingSettings; onEdit: () => void }) {
    if (!isOpen(settings)) return (
        <Card title="Let clients ask for sessions" sub="Choose your hours. Clients see your free times and ask for one, and you accept."><button className="w-btn primary" style={{ width: '100%' }} onClick={onEdit}>Set your hours</button></Card>
    );
    return (
        <Card title="When clients can book" side={<button className="w-link" onClick={onEdit}>Change</button>}>
            {periodsOf(settings.hours).map(p => <div key={p.from + p.to} className="w-line"><div className="w-grow c-strong">{daysText(p.days)}</div><div className="w-sub" style={{ margin: 0 }}>{clock(p.from)} to {clock(p.to)}</div></div>)}
            <div className="w-line"><div className="w-grow c-strong">{settings.minutes} minutes</div><div className="w-sub" style={{ margin: 0 }}>{settings.breakMinutes ? `${settings.breakMinutes} min break` : 'No break'}</div></div>
            <p className="w-sub" style={{ marginTop: 10 }}>Clients only see your free times, never who else you train.</p>
        </Card>
    );
}

// ─── ONE CLIENT'S SESSIONS ───────────────────────────────────────────────────

export function ClientSessions({ clientId, name, onChanged }: { clientId: string; name: string; onChanged: () => void }) {
    const { data, load } = useSessions(iso(new Date()), 42);
    const [sheet, setSheet] = useState<SheetStart | null>(null);
    if (!data) return null;
    const done = () => { setSheet(null); load(); onChanged(); };
    const list = data.sessions.filter(s => s.clientId === clientId && s.status === 'booked' && `${s.date} ${endOf(s)}` > `${data.now.date} ${data.now.time}`);
    return (
        <>
            <Requests list={data.waiting.filter(s => s.clientId === clientId)} onDone={done} onOffer={session => setSheet({ session })} />
            <Card title="Sessions" sub={list.length ? undefined : 'None booked'}>
                {list.slice(0, 4).map(s => (
                    <button key={s.id} className="w-line c-line" onClick={() => setSheet({ session: s })}><span className="w-grow"><span className="c-strong">{at(s)}</span><span className="w-sub" style={{ display: 'block' }}>{[`${s.minutes} min`, s.place, s.weekly && 'weekly'].filter(Boolean).join(', ')}</span></span></button>
                ))}
                {list.length > 4 && <p className="w-sub" style={{ paddingTop: 8 }}>And {list.length - 4} more in the next six weeks</p>}
                <button className="w-btn" style={{ width: '100%', marginTop: list.length ? 12 : 0 }} onClick={() => setSheet({ clientId })}><CalendarPlus size={16} /> Book a session</button>
            </Card>
            {sheet && <SessionSheet start={sheet} clients={[{ id: clientId, name }]} settings={data.settings} now={data.now} onClose={() => setSheet(null)} onDone={done} />}
        </>
    );
}
