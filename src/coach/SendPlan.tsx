import { useEffect, useMemo, useState } from 'react';
import { addDays, addMonths, differenceInCalendarDays, endOfMonth, format, getDay, getISODay, parseISO, startOfMonth } from 'date-fns';
import { ArrowLeft, Check, ChevronRight, Dumbbell, Minus, Plus, Search, Send, X } from 'lucide-react';
import { api } from '../services/api';
import { DatePicker } from '../components/DatePicker';
import { notifyDialog } from '../components/ConfirmDialog';
import { WorkoutPlanBuilder } from '../components/WorkoutsView';
import { Card, Empty, iso, PageHead, plural, Tile } from '../wide/ui';
import { Client, ClientList, Face, first, Problem, Sheet, Switch } from './parts';
import { DayPicker, dayMonth, daysText, kcalText, Kind, Library, look, PlanItem, SentPlan, WEEK } from './planParts';

const weekLater = (start: string, weeks: number) => iso(addDays(parseISO(start), weeks * 7 - 1));

function AddItem({ lib, chosen, onPick, onNewWorkout, onClose }: { lib: Library; chosen: PlanItem[]; onPick: (i: PlanItem) => void; onNewWorkout: () => void; onClose: () => void }) {
    const [q, setQ] = useState('');
    const has = (id: string) => chosen.some(c => c.refId === id);
    const match = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase());
    const groups: { title: string; rows: (Omit<PlanItem, 'days' | 'time'> & { sub: string })[] }[] = [
        { title: 'Workouts', rows: lib.workouts.map(w => ({ kind: 'workout' as Kind, refId: w.id, title: w.name, videoKind: null, sub: plural(w.exercises.length, 'exercise') })) },
        { title: 'Meal plans', rows: lib.mealPlans.map(m => ({ kind: 'meals' as Kind, refId: m.id, title: m.name, videoKind: null, sub: kcalText(m) })) },
        { title: 'Videos', rows: lib.videos.map(v => ({ kind: 'video' as Kind, refId: v.id, title: v.title, videoKind: v.kind, sub: `${look('video', v.kind).label}${v.minutes ? `, ${v.minutes} min` : ''}` })) },
    ].map(g => ({ ...g, rows: g.rows.filter(r => match(r.title)) })).filter(g => g.rows.length);
    return (
        <Sheet title="Add to the plan" sub="Meal plans and videos are made under Plans and Videos." onClose={onClose}>
            <div className="w-search"><Search size={18} /><input className="input" value={q} placeholder="Search" aria-label="Search workouts, meal plans and videos" onChange={e => setQ(e.target.value)} /></div>
            <div className="c-results">
                {groups.map(g => <div key={g.title}><h3 className="p-group">{g.title}</h3>{g.rows.map(({ sub, ...r }) => {
                    const l = look(r.kind, r.videoKind);
                    return <button type="button" key={r.refId} className="w-pick" disabled={has(r.refId)} onClick={() => onPick({ ...r, days: r.kind === 'meals' ? [1, 2, 3, 4, 5, 6, 7] : [], time: null })}>
                        <Tile icon={l.icon} tone={l.tone} size={40} /><span className="w-grow"><span className="c-strong">{r.title}</span><span className="w-sub" style={{ display: 'block' }}>{sub}</span></span>
                        {has(r.refId) ? <Check size={18} /> : <Plus size={18} />}</button>;
                })}</div>)}
                {!groups.length && <Empty icon={Dumbbell} title={q ? 'Nothing matches' : 'Nothing to add yet'} text={q ? undefined : 'Make a workout to start with.'} />}
                <button type="button" className="w-btn" style={{ width: '100%', marginTop: 12 }} onClick={onNewWorkout}><Plus size={16} /> New workout</button>
            </div>
        </Sheet>
    );
}

/** What the dates look like: one or two months, coloured by the main thing on each day. */
function Preview({ items, start, end }: { items: PlanItem[]; start: string; end: string }) {
    const isCalm = (i: PlanItem) => i.kind === 'video' && i.videoKind !== 'workout';
    const on = (d: Date) => items.filter(i => i.days.includes(getISODay(d)));
    const months = [0, 1].map(n => startOfMonth(addMonths(parseISO(start), n))).filter((m, n) => !n || iso(m) <= end);
    const total = Math.max(0, differenceInCalendarDays(parseISO(end), parseISO(start)) + 1);
    const count = (f: (i: PlanItem) => boolean) => Array.from({ length: total }, (_, n) => on(addDays(parseISO(start), n)).filter(f).length).reduce((a, b) => a + b, 0);
    const rows = [
        { label: 'Workouts', n: count(i => i.kind === 'workout' || (i.kind === 'video' && i.videoKind === 'workout')) },
        { label: 'Meal plan days', n: count(i => i.kind === 'meals') },
        { label: 'Stretch and meditation', n: count(isCalm) },
    ].filter(r => r.n);
    return (
        <>
            {months.map(m => (
                <div key={iso(m)} className="p-month" aria-hidden="true">
                    <b>{format(m, 'MMMM yyyy')}</b>
                    <div>{WEEK.map((d, i) => <small key={i}>{d[0]}</small>)}
                        {Array.from({ length: (getDay(m) + 6) % 7 }, (_, i) => <span key={`x${i}`} />)}
                        {Array.from({ length: endOfMonth(m).getDate() }, (_, i) => {
                            const d = addDays(m, i);
                            const now = iso(d) >= start && iso(d) <= end ? on(d) : [];
                            const tone = now.some(x => x.kind === 'workout' || x.videoKind === 'workout') ? 'red' : now.some(isCalm) ? 'blue' : now.length ? 'gold' : '';
                            return <i key={i} className={tone}>{i + 1}</i>;
                        })}</div>
                </div>
            ))}
            <div className="p-legend"><span><i className="red" />Workout</span><span><i className="blue" />Stretch or meditation</span><span><i className="gold" />Meals only</span></div>
            {rows.map(r => <div key={r.label} className="w-line p-sum"><span className="w-grow">{r.label}</span><b>{r.n}</b></div>)}
        </>
    );
}

export default function SendPlan({ lib, editing, items: copied, clientId, onReload, onBack, onDone }: {
    lib: Library; editing?: SentPlan; items?: PlanItem[]; clientId?: string; onReload: () => void; onBack: () => void; onDone: () => void;
}) {
    const today = iso(new Date());
    const [items, setItems] = useState<PlanItem[]>(() => editing?.items ?? (copied ?? []).filter(i => [...lib.workouts, ...lib.mealPlans, ...lib.videos].some(x => x.id === i.refId)));
    const [start, setStart] = useState(editing?.startDate ?? today);
    const [end, setEnd] = useState(editing?.endDate ?? weekLater(today, 8));
    const [clients, setClients] = useState<Client[] | null>(null);
    const [chosen, setChosen] = useState<string[]>(clientId ? [clientId] : []);
    const [own, setOwn] = useState<Record<string, Record<string, number[]>>>({});   // client, then item: their own weekdays
    const [ownFor, setOwnFor] = useState<Client | null>(null);
    const [replace, setReplace] = useState(true);
    const [adding, setAdding] = useState(false);
    const [building, setBuilding] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');

    useEffect(() => { if (!editing) api.coaching.clients(today).then((l: ClientList) => setClients(l.clients.filter(c => c.status === 'active'))).catch(e => setProblem(e.message)); }, []);

    const days = differenceInCalendarDays(parseISO(end), parseISO(start)) + 1;
    const weeks = Math.max(1, Math.round(days / 7));
    const patch = (refId: string, p: Partial<PlanItem>) => setItems(list => list.map(i => (i.refId === refId ? { ...i, ...p } : i)));
    const hasPlan = (id: string) => lib.plans.some(p => p.clientId === id && p.endDate >= start);
    const clash = chosen.filter(hasPlan);
    const people = editing ? [editing.clientName] : (clients ?? []).filter(c => chosen.includes(c.id)).map(c => c.name);
    const ready = items.length > 0 && (editing || chosen.length > 0);
    const daysOf = (c: string, i: PlanItem) => own[c]?.[i.refId] ?? i.days;
    const body = useMemo(() => items.map(({ kind, refId, days: d, time }) => ({ kind, refId, days: d, time })), [items]);

    const send = async () => {
        const bare = items.find(i => !i.days.length && (editing || !chosen.some(c => daysOf(c, i).length)));
        if (bare) { setProblem(`Choose the weekdays for ${bare.title}.`); return; }
        setBusy(true); setProblem('');
        try {
            if (editing) await api.coaching.updatePlan(editing.id, { items: body, startDate: start, endDate: end, today });
            else await api.coaching.sendPlan({ items: body, startDate: start, endDate: end, today, replace, clients: chosen.map(id => ({ id, days: own[id] ? items.map(i => daysOf(id, i)) : undefined })) });
            onDone();
            notifyDialog({ title: editing ? 'Plan changed' : 'Plan sent', message: `${people.length === 1 ? first(people[0]) : plural(people.length, 'client')} can see it in HealthWise now.` });
        } catch (e: any) { setProblem(e.message); setBusy(false); }
    };

    return (
        <div className="w-page">
            <button className="w-link c-back" onClick={onBack}><ArrowLeft size={17} /> Back</button>
            <PageHead title={editing ? `${first(editing.clientName)}'s plan` : 'Send a plan'} sub="Pick what, who and which weekdays. HealthWise repeats it for you." />
            <div className="w-grid c-client">
                <div className="w-col">
                    <Card title="What, and on which days" sub="Tap the weekdays for each one" side={items.length > 0 && <button className="w-btn" onClick={() => setAdding(true)}><Plus size={16} /> Add</button>}>
                        {!items.length && <Empty icon={Dumbbell} title="Start with a workout" text="Then add a meal plan or a meditation video if you like."><button className="w-btn primary" onClick={() => setAdding(true)}><Plus size={17} /> Add to the plan</button></Empty>}
                        {items.map(i => {
                            const l = look(i.kind, i.videoKind);
                            return (
                                <div key={i.refId} className="w-line p-item">
                                    <Tile icon={l.icon} tone={l.tone} />
                                    <div className="w-grow"><div className="w-name">{i.title}</div>
                                        <div className="w-sub p-time">{l.label}{i.kind !== 'meals' && (i.time === null ? <button className="w-link" onClick={() => patch(i.refId, { time: i.videoKind === 'meditation' ? '21:00' : '06:30' })}>Add a time</button> : <input type="time" className="input" value={i.time ?? ''} aria-label={`Time for ${i.title}, optional`} title="Time, optional" onChange={e => patch(i.refId, { time: e.target.value || null })} />)}</div></div>
                                    <button className="w-iconbtn plain" aria-label={`Remove ${i.title}`} onClick={() => setItems(list => list.filter(x => x !== i))}><X size={17} /></button>
                                    <DayPicker value={i.days} color={l.color} label={i.title} onChange={d => patch(i.refId, { days: d })} />
                                </div>
                            );
                        })}
                    </Card>

                    {!editing && (
                        <Card title="Who" sub={clients ? `${chosen.length} of ${plural(clients.length, 'client')} chosen` : 'Loading your clients'}
                            side={clients && clients.length > 1 && <button className="w-link" onClick={() => setChosen(chosen.length === clients.length ? [] : clients.map(c => c.id))}>{chosen.length === clients.length ? 'Clear' : 'Choose all'}</button>}>
                            {clients?.length === 0 && <p className="w-text">No clients yet. Add one under Clients first.</p>}
                            <div className="p-people">
                                {clients?.map(c => {
                                    const on = chosen.includes(c.id);
                                    return (
                                        <div key={c.id} className={on ? 'on' : ''}>
                                            <button role="checkbox" aria-checked={on} aria-label={c.name} onClick={() => setChosen(on ? chosen.filter(x => x !== c.id) : [...chosen, c.id])}>
                                                <Face name={c.name} size={38} /><span className="w-grow"><span className="c-strong">{c.name}</span><span className="w-sub" style={{ display: 'block' }}>{hasPlan(c.id) ? 'Has a plan' : 'No plan yet'}</span></span>
                                                <span className={`w-check${on ? ' on' : ''}`}><i><Check size={16} strokeWidth={3} /></i></span>
                                            </button>
                                            {on && items.length > 0 && <button className="w-link" onClick={() => setOwnFor(c)}>{own[c.id] ? 'Own days' : 'Same days'} <ChevronRight size={14} /></button>}
                                        </div>
                                    );
                                })}
                            </div>
                            {clash.length > 0 && <Switch on={replace} label={clash.length === 1 ? 'Replace their current plan' : `Replace ${clash.length} current plans`} sub={replace ? `The old plan ends when this one starts` : 'They follow both plans'} onChange={setReplace} />}
                        </Card>
                    )}

                    <Card title="How long" sub="Repeats on the same weekdays until the end date" className="p-long-card">
                        <div className="p-long">
                            <div><span>Starts</span><DatePicker value={start} onChange={v => { if (v) { setStart(v); setEnd(weekLater(v, weeks)); } }} /></div>
                            <div className="p-weeks"><button className="w-iconbtn" aria-label="One week less" disabled={weeks <= 1} onClick={() => setEnd(weekLater(start, weeks - 1))}><Minus size={17} /></button>
                                <span aria-live="polite"><b>{weeks}</b> {weeks === 1 ? 'week' : 'weeks'}</span>
                                <button className="w-iconbtn" aria-label="One week more" disabled={weeks >= 52} onClick={() => setEnd(weekLater(start, weeks + 1))}><Plus size={17} /></button></div>
                            <div><span>Ends</span><DatePicker value={end} onChange={v => v && setEnd(v)} /></div>
                        </div>
                    </Card>
                </div>

                <Card title="Preview" sub={people.length ? `What ${people.length === 1 ? first(people[0]) : `${plural(people.length, 'client')} each`} will get` : 'What each client will get'} className="p-preview">
                    {days > 0 && <Preview items={items} start={start} end={end} />}
                    <Problem text={problem} />
                    <button className="w-btn primary" style={{ width: '100%', minHeight: 52, marginTop: 16 }} disabled={!ready || busy} onClick={send}><Send size={17} /> {busy ? 'Sending…' : editing ? 'Save changes' : !chosen.length ? 'Send' : chosen.length === 1 ? `Send to ${first(people[0] ?? 'them')}` : `Send to ${plural(chosen.length, 'client')}`}</button>
                    <p className="w-sub" style={{ textAlign: 'center', marginTop: 10 }}>{start > today ? `Starts ${dayMonth(start)}. ` : ''}You can change or stop it at any time.</p>
                </Card>
            </div>

            {adding && <AddItem lib={lib} chosen={items} onClose={() => setAdding(false)} onPick={i => { setItems(list => [...list, i]); setAdding(false); }} onNewWorkout={() => { setAdding(false); setBuilding(true); }} />}
            {building && <WorkoutPlanBuilder forClients onClose={() => { setBuilding(false); setAdding(true); }} onSaved={onReload} />}
            {ownFor && (
                <Sheet title={`${first(ownFor.name)}'s days`} sub="Only for them. No days means they skip it." onClose={() => setOwnFor(null)} onSubmit={() => setOwnFor(null)}
                    foot={<><button type="button" className="w-btn" onClick={() => { setOwn(({ [ownFor.id]: _, ...rest }) => rest); setOwnFor(null); }}>Same as everyone</button><button className="w-btn primary grow">Done</button></>}>
                    {items.map(i => (
                        <div key={i.refId} className="p-own"><div className="w-name">{i.title}</div><div className="w-sub">{daysText(daysOf(ownFor.id, i))}</div>
                            <DayPicker value={daysOf(ownFor.id, i)} color={look(i.kind, i.videoKind).color} label={i.title} onChange={d => setOwn(o => ({ ...o, [ownFor.id]: { ...o[ownFor.id], [i.refId]: d } }))} /></div>
                    ))}
                </Sheet>
            )}
        </div>
    );
}
