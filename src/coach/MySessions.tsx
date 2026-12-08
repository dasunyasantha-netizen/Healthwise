import { useCallback, useEffect, useState } from 'react';
import { addDays, format, parseISO, startOfWeek } from 'date-fns';
import { ArrowLeft, CalendarPlus, Check, ChevronRight, TriangleAlert, X } from 'lucide-react';
import { api } from '../services/api';
import { confirmDialog, notifyDialog } from '../components/ConfirmDialog';
import { Card, clock, Empty, iso, PageHead, Seg, Tile } from '../wide/ui';
import { Field, first, MyTrainer, Problem } from './parts';
import { at, atLower, Session } from './sessionParts';

export type MySession = Omit<Session, 'clientId' | 'clientName'> & { trainerId: string; started: boolean };
export interface BookStart { trainerId?: string; moves?: MySession }
type OnBook = (start: BookStart) => void;

/** My coming sessions. `list` is null until they load, or when I have no trainer. */
export function useMySessions(on: boolean) {
    const [list, setList] = useState<MySession[] | null>(null);
    const load = useCallback(() => { if (on) api.coaching.mySessions().then((r: any) => setList(r.sessions)).catch(() => {}); else setList(null); }, [on]);
    useEffect(() => {
        load();
        const back = () => { if (!document.hidden) load(); };
        document.addEventListener('visibilitychange', back);
        return () => document.removeEventListener('visibilitychange', back);
    }, [load]);
    return { list, load };
}

export function MySessionRow({ s, all, trainers, onBook, onDone }: { s: MySession; all: MySession[]; trainers: MyTrainer[]; onBook: OnBook; onDone: () => void }) {
    const [busy, setBusy] = useState(false);
    const name = first(s.trainerName);
    const moving = all.some(x => x.movesId === s.id);
    const run = async (send: () => Promise<unknown>) => {
        setBusy(true);
        try { await send(); } catch (e: any) { await notifyDialog({ title: "Couldn't do that", message: e.message }); }
        setBusy(false); onDone();
    };
    const drop = async () => {
        const [title, confirmLabel] = s.status === 'booked' ? ['Cancel this session?', 'Cancel session'] : s.status === 'offered' ? ["Can't make it?", 'Say no'] : ['Cancel this request?', 'Cancel request'];
        if (await confirmDialog({ title, message: `${at(s)}${s.status === 'requested' ? '.' : `. ${name} gets a notification.`}`, confirmLabel, cancelLabel: 'Go back', tone: 'danger', icon: <X size={22} /> })) run(() => api.coaching.cancelMySession(s.id));
    };
    return (
        <div className={`s-my ${s.status}`}>
            <span className="s-day"><small>{format(parseISO(s.date), 'EEE')}</small><b>{format(parseISO(s.date), 'd')}</b><small>{format(parseISO(s.date), 'MMM')}</small></span>
            <div className="w-grow">
                <div className="c-strong">{s.status === 'offered' ? `${name} suggests ${clock(s.time)}` : `${clock(s.time)} with ${name}`}</div>
                <div className="w-sub">{[`${s.minutes} minutes`, s.place].filter(Boolean).join(', ')}</div>
                {s.moves && <div className="w-sub">Instead of {atLower(s.moves)}</div>}
                {s.status === 'requested' && <div className="s-state">Waiting for {name} to accept</div>}
                {s.started && <div className="s-state on">On now</div>}
                {!s.started && (
                    <div className="s-acts">
                        {s.status === 'offered' && <button className="w-btn primary" disabled={busy} onClick={() => run(() => api.coaching.acceptMySession(s.id))}><Check size={16} /> Accept</button>}
                        {s.status === 'booked' && !moving && trainers.some(t => t.id === s.trainerId && t.booking) && <button className="w-btn" disabled={busy} onClick={() => onBook({ trainerId: s.trainerId, moves: s })}>Ask to move</button>}
                        <button className="w-btn" disabled={busy} onClick={drop}>{s.status === 'booked' ? 'Cancel' : s.status === 'offered' ? "Can't make it" : 'Cancel request'}</button>
                    </div>
                )}
            </div>
        </div>
    );
}

/** On Home: a time my trainer suggested, my next session, or a way to ask for one. */
export function HomeSessions({ trainers, onBook, onCalendar }: { trainers: MyTrainer[]; onBook: OnBook; onCalendar: () => void }) {
    const { list, load } = useMySessions(trainers.length > 0);
    if (!list) return null;
    const offers = list.filter(s => s.status === 'offered');
    const next = list.find(s => s.status === 'booked');
    const waiting = list.filter(s => s.status === 'requested').length;
    const open = trainers.filter(t => t.booking);
    if (!next && !offers.length && !open.length) return null;
    return (
        <div className="c-invites">
            {offers.map(s => <section key={s.id} className="s-mine"><MySessionRow s={s} all={list} trainers={trainers} onBook={onBook} onDone={load} /></section>)}
            {(next || open.length > 0) && (
                <button className="c-banner s-next" onClick={() => (next || waiting ? onCalendar() : onBook({}))}>
                    {next ? <span className="s-day"><small>{format(parseISO(next.date), 'EEE')}</small><b>{format(parseISO(next.date), 'd')}</b></span> : <span className="s-day"><CalendarPlus size={20} /></span>}
                    <span className="w-grow"><span className="c-strong">{next ? (next.started ? `Session with ${first(next.trainerName)}, on now` : `Next session ${atLower(next)}`) : waiting ? 'Session requested' : 'Request a session'}</span>
                        <span className="w-sub" style={{ display: 'block' }}>{next ? [`With ${first(next.trainerName)}`, next.place].filter(Boolean).join(', ') : waiting ? `Waiting for ${first(list[0].trainerName)} to accept` : `See when ${open.map(t => first(t.trainerName)).join(' or ')} is free`}</span></span>
                    <ChevronRight size={18} />
                </button>
            )}
        </div>
    );
}

/** On the phone calendar: everything coming up, above the month. */
export function SessionsPanel({ list, trainers, onBook, onDone }: { list: MySession[] | null; trainers: MyTrainer[]; onBook: OnBook; onDone: () => void }) {
    const [all, setAll] = useState(false);
    const canAsk = trainers.some(t => t.booking);
    if (!list || (!list.length && !canAsk)) return null;
    const sorted = [...list.filter(s => s.status === 'offered'), ...list.filter(s => s.status !== 'offered')];
    return (
        <section className="s-mine s-panel">
            <h2>Sessions</h2>
            {!list.length && <p className="w-sub">None booked yet.</p>}
            {sorted.slice(0, all ? undefined : 2).map(s => <MySessionRow key={s.id} s={s} all={list} trainers={trainers} onBook={onBook} onDone={onDone} />)}
            <div className="s-acts">
                {canAsk && <button className="w-btn primary" onClick={() => onBook({})}><CalendarPlus size={16} /> Request a session</button>}
                {list.length > 2 && <button className="w-btn" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${list.length}`}</button>}
            </div>
        </section>
    );
}

// ─── ASK FOR A SESSION ───────────────────────────────────────────────────────

interface Slots { trainerName: string; minutes: number; place: string | null; days: { date: string; times: { time: string; taken: boolean }[] }[] }
const PARTS = [{ label: 'Morning', from: '00:00', to: '12:00' }, { label: 'Afternoon', from: '12:00', to: '17:00' }, { label: 'Evening', from: '17:00', to: '24:00' }];

export default function BookPage({ trainers, start, onBack, onDone }: { trainers: MyTrainer[]; start: BookStart; onBack: () => void; onDone: () => void }) {
    const moves = start.moves;
    const open = trainers.filter(t => t.booking);
    const [id, setId] = useState(start.trainerId ?? open[0]?.id ?? '');
    const [slots, setSlots] = useState<Slots | null>(null);
    const [date, setDate] = useState('');
    const [time, setTime] = useState('');
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const [failed, setFailed] = useState('');

    const load = useCallback(async () => {
        if (!id) return setFailed("Your trainer isn't taking requests right now.");
        try {
            const s: Slots = await api.coaching.slots(id);
            setSlots(s); setFailed(''); setTime('');
            const free = s.days.filter(d => d.times.some(t => !t.taken));
            setDate(d => (free.some(x => x.date === d) ? d : free[0]?.date ?? ''));
        } catch (e: any) { setFailed(e.message); }
    }, [id]);
    useEffect(() => { setSlots(null); load(); }, [load]);

    const name = first(slots?.trainerName ?? trainers.find(t => t.id === id)?.trainerName ?? 'your trainer');
    const day = slots?.days.find(d => d.date === date);
    const send = async () => {
        setBusy(true); setProblem('');
        try {
            await api.coaching.askForSession(id, { date, time, note, movesId: moves?.id });
            await notifyDialog({ title: 'Request sent', message: `${at({ date, time })}. It's booked once ${name} accepts.`, icon: <Check size={22} /> });
            onDone();
        } catch (e: any) { await load(); setProblem(e.message); setBusy(false); }
    };

    const monday = startOfWeek(new Date(), { weekStartsOn: 1 });
    const last = slots?.days[slots.days.length - 1]?.date ?? '';
    const grid = Array.from({ length: 35 }, (_, i) => iso(addDays(monday, i))).filter((d, i, list) => list[i - (i % 7)] <= last);
    return (
        <div className="w-page c-narrow">
            <button className="w-link c-back" onClick={onBack}><ArrowLeft size={17} /> Back</button>
            <PageHead title={moves ? 'Move your session' : 'Request a session'} sub={slots ? [`With ${name}`, `${slots.minutes} minutes`, slots.place].filter(Boolean).join(', ') : ' '} />
            {!moves && open.length > 1 && <div style={{ marginBottom: 18 }}><Seg label="Trainer" value={id} onChange={setId} options={open.map(t => ({ id: t.id, label: first(t.trainerName) }))} /></div>}
            {moves && <div className="c-price" style={{ marginBottom: 18 }}>You keep {atLower(moves)} until {name} accepts the new time.</div>}
            {failed && <Card><Empty icon={TriangleAlert} title="Can't book right now" text={failed}><button className="w-btn" onClick={load}>Try again</button></Empty></Card>}
            {!slots && !failed && <div className="loading-full" style={{ minHeight: 240 }}><div className="spinner" /></div>}
            {slots && !failed && !date && <Card><Empty icon={CalendarPlus} title="No free times" text={`${name} is fully booked for the next four weeks. Check again later.`} /></Card>}
            {slots && !failed && day && (
                <div className="w-col">
                    <div className="s-days" role="group" aria-label="Day">{grid.map(d => {
                        const free = slots.days.find(x => x.date === d)?.times.some(t => !t.taken);
                        return <button key={d} className={free ? '' : 'off'} disabled={!free} aria-pressed={d === date} aria-label={format(parseISO(d), 'EEEE d MMMM')} onClick={() => { setDate(d); setTime(''); setProblem(''); }}><small>{format(parseISO(d), 'EEE')}</small><b>{format(parseISO(d), 'd')}</b><small>{format(parseISO(d), 'MMM')}</small></button>;
                    })}</div>
                    <Card title={format(parseISO(date), 'EEEE d MMMM')}>
                        {PARTS.map(p => ({ ...p, times: day.times.filter(t => t.time >= p.from && t.time < p.to) })).filter(p => p.times.length).map(p => (
                            <div key={p.label} className="s-part"><span>{p.label}</span>
                                <div role="group" aria-label={p.label}>{p.times.map(t => <button key={t.time} disabled={t.taken} aria-pressed={t.time === time} onClick={() => { setTime(t.time); setProblem(''); }}>{clock(t.time)}{t.taken && <small>taken</small>}</button>)}</div></div>
                        ))}
                    </Card>
                    <Field label={`Note for ${name}`} hint="(optional)"><input className="input" value={note} maxLength={200} placeholder="My knee feels better, can we do legs?" onChange={e => setNote(e.target.value)} /></Field>
                    <Problem text={problem} />
                    <p className="w-sub" style={{ textAlign: 'center' }}>When {name} accepts, it goes on both your calendars.</p>
                    <div className="p-bar"><button className="w-btn primary grow" disabled={!time || busy} onClick={send}>{busy ? 'Sending…' : time ? `Ask for ${atLower({ date, time })}` : 'Choose a time'}</button></div>
                </div>
            )}
        </div>
    );
}

export const RequestLink = ({ name, onClick }: { name: string; onClick: () => void }) => (
    <button className="w-line c-line" style={{ marginTop: 12 }} onClick={onClick}><Tile icon={CalendarPlus} tone="green" size={38} /><span className="w-grow c-strong">Request a session with {name}</span><ChevronRight size={18} /></button>
);
