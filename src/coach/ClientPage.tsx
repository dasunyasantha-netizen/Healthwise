import { useCallback, useEffect, useState } from 'react';
import { addDays, format, parseISO, startOfWeek } from 'date-fns';
import { ArrowLeft, Bell, Check, ChevronDown, Dumbbell, Eye, EyeOff, Pencil, Plus, Trash2, TriangleAlert, UserMinus, UtensilsCrossed } from 'lucide-react';
import { api } from '../services/api';
import { confirmDialog, notifyDialog } from '../components/ConfirmDialog';
import { Card, clock, dayTitle, Empty, HUE, iso, PageHead, plural, Seg, TrendChart } from '../wide/ui';
import { Change } from '../wide/HomeWide';
import { remind } from './Clients';
import { EditClient } from './ClientForms';
import { dayMonth, SentPlan } from './planParts';
import { ClientSessions } from './sessionParts';
import { PlanRows, stopPlan } from './Plans';
import { ago, Client, first, lkr, lower, OnTrain, SHARES } from './parts';

interface SetRow { id: string; weight: number | null; reps: number | null; timeSeconds: number | null; completed: boolean }
interface Workout {
    id: string; date: string; workoutPlan: { name: string } | null;
    exerciseLogs: { id: string; exerciseId: string; exercise: { name: string; trackingType: string }; sets: SetRow[] }[];
}
interface Meal { id: string; date: string; time: string | null; mealType: string; foodItems: string; calories: number | null; protein: number | null; carbs: number | null; fat: number | null; waterMl: number | null }
interface Note { id: string; text: string; createdAt: string }
interface Detail {
    client: Client; notes: Note[]; canRemind: boolean; workouts: Workout[] | null; meals: Meal[] | null;
    body: { date: string; weight: number | null; waist: number | null }[] | null;
    habits: { id: string; name: string; days: string[] }[] | null;
    fasts: { id: string; startTime: string; endTime: string; targetHours: number }[] | null;
    vitals: ({ date: string } & Record<string, any>)[] | null;
}

const setText = (s: SetRow, kind: string) => kind === 'time' ? `${s.timeSeconds ?? 0} sec` : kind === 'reps_only' ? `${s.reps ?? 0} reps` : `${s.weight ?? 0} kg × ${s.reps ?? 0}`;

function LastWeek({ d }: { d: Detail }) {
    const monday = addDays(startOfWeek(new Date(), { weekStartsOn: 1 }), -7);
    const days = Array.from({ length: 7 }, (_, i) => iso(addDays(monday, i)));
    const rows = [
        d.workouts && { name: 'Workouts', color: HUE.red, on: new Set(d.workouts.map(w => w.date)) },
        d.meals && { name: 'Meals logged', color: '#8F5D0A', on: new Set(d.meals.filter(m => m.foodItems !== 'Water').map(m => m.date)) },
        d.habits && { name: 'Any habit', color: HUE.blue, on: new Set(d.habits.flatMap(h => h.days)) },
    ].filter(Boolean) as { name: string; color: string; on: Set<string> }[];
    if (!rows.length) return null;
    return (
        <Card title="Last week" sub={`${format(monday, 'd MMMM')} to ${format(addDays(monday, 6), 'd MMMM')}`}>
            <div className="c-week">
                <span />{days.map(x => <small key={x}>{format(parseISO(x), 'EEE')}</small>)}
                {rows.map(r => [
                    <b key={r.name}>{r.name}</b>,
                    ...days.map(x => <i key={r.name + x} style={r.on.has(x) ? { background: r.color } : undefined} title={`${format(parseISO(x), 'EEEE')}: ${r.on.has(x) ? 'done' : 'nothing logged'}`}>{r.on.has(x) && <Check size={16} strokeWidth={3} />}</i>),
                ])}
            </div>
        </Card>
    );
}

function Charts({ d }: { d: Detail }) {
    // The lift they do most, by their heaviest set each day
    const lifts: Record<string, { name: string; best: Record<string, number> }> = {};
    d.workouts?.forEach(w => w.exerciseLogs.forEach(l => {
        const top = Math.max(0, ...l.sets.map(s => s.weight ?? 0));
        if (!top) return;
        const lift = (lifts[l.exerciseId] ??= { name: l.exercise.name, best: {} });
        lift.best[w.date] = Math.max(top, lift.best[w.date] ?? 0);
    }));
    const lift = Object.values(lifts).sort((a, b) => Object.keys(b.best).length - Object.keys(a.best).length)[0];
    const points = lift ? Object.keys(lift.best).sort().map(date => ({ date, top: lift.best[date] })) : [];
    const from = iso(addDays(new Date(), -84));
    const recent = d.body?.filter(b => b.date >= from) ?? [];
    const body = recent.filter(b => b.weight).length >= 2 ? recent : d.body ?? [];
    const weights = body.filter(b => b.weight != null);
    const waists = body.filter(b => b.waist != null);
    return (
        <div className="c-two">
            {d.body && <Card title="Weight" sub="In kg" side={weights.length >= 2 && <Change from={weights[0].weight!} to={weights[weights.length - 1].weight!} unit="kg" />}>
                <TrendChart data={weights} unit="kg" height={190} series={[{ key: 'weight', label: 'Weight', color: HUE.red }]} /></Card>}
            {lift && <Card title={lift.name} sub="Heaviest set each time, in kg" side={points.length >= 2 && <Change from={points[0].top} to={points[points.length - 1].top} unit="kg" />}>
                <TrendChart data={points} unit="kg" height={190} series={[{ key: 'top', label: 'Heaviest set', color: HUE.red }]} /></Card>}
            {waists.length >= 2 && <Card title="Waist" sub="In cm" side={<Change from={waists[0].waist!} to={waists[waists.length - 1].waist!} unit="cm" />}>
                <TrendChart data={waists} unit="cm" height={190} series={[{ key: 'waist', label: 'Waist', color: HUE.amber }]} /></Card>}
        </div>
    );
}

function Workouts({ list, limit }: { list: Workout[]; limit?: number }) {
    const [open, setOpen] = useState<string | null>(null);
    if (!list.length) return <Card title="Workouts"><Empty icon={Dumbbell} title="No workouts yet" text="Finished workouts from the last 12 weeks show up here." /></Card>;
    return (
        <Card title={limit ? 'Latest workouts' : 'Workouts'} sub={limit ? undefined : 'Last 12 weeks'}>
            {list.slice(0, limit).map(w => {
                const sets = w.exerciseLogs.reduce((n, l) => n + l.sets.length, 0);
                const kg = Math.round(w.exerciseLogs.reduce((n, l) => n + l.sets.reduce((a, s) => a + (s.weight || 0) * (s.reps || 0), 0), 0));
                return (
                    <div key={w.id} className="c-item">
                        <button className="c-open" aria-expanded={open === w.id} onClick={() => setOpen(open === w.id ? null : w.id)}>
                            <span className="w-grow"><span className="c-strong">{w.workoutPlan?.name || 'Workout'}</span>
                                <span className="w-sub" style={{ display: 'block' }}>{format(parseISO(w.date), 'EEE d MMM')}, {plural(sets, 'set')}{kg > 0 && `, ${kg.toLocaleString()} kg lifted`}</span></span>
                            <ChevronDown size={18} style={{ transform: open === w.id ? 'rotate(180deg)' : undefined }} />
                        </button>
                        {open === w.id && <div className="c-sets">{w.exerciseLogs.map(l => (
                            <div key={l.id}><b>{l.exercise.name}</b><span>{l.sets.length ? l.sets.map(s => setText(s, l.exercise.trackingType)).join(', ') : 'No sets logged'}</span></div>
                        ))}</div>}
                    </div>
                );
            })}
        </Card>
    );
}

function Meals({ list }: { list: Meal[] }) {
    const days = [...new Set(list.map(m => m.date))];
    if (!days.length) return <Card title="Meals"><Empty icon={UtensilsCrossed} title="No meals logged" text="Meals from the last two weeks show up here." /></Card>;
    return (
        <div className="c-days">
            {days.map(date => {
                const meals = list.filter(m => m.date === date);
                const sum = (k: 'calories' | 'protein' | 'waterMl') => Math.round(meals.reduce((n, m) => n + (m[k] || 0), 0));
                const food = meals.filter(m => m.foodItems !== 'Water');
                return (
                    <Card key={date} title={dayTitle(date)} sub={[sum('calories') && `${sum('calories').toLocaleString()} kcal`, sum('protein') && `${sum('protein')} g protein`, sum('waterMl') && `${sum('waterMl') / 1000} litres of water`].filter(Boolean).join(', ') || undefined}>
                        {food.map(m => (
                            <div key={m.id} className="w-line"><div className="w-grow"><div className="w-name">{m.foodItems}</div>
                                <div className="w-sub">{[m.mealType[0].toUpperCase() + m.mealType.slice(1), clock(m.time), m.calories && `${m.calories} kcal`, m.protein && `${m.protein} g protein`].filter(Boolean).join(', ')}</div></div></div>
                        ))}
                    </Card>
                );
            })}
        </div>
    );
}

function Habits({ d }: { d: Detail }) {
    const days = Array.from({ length: 14 }, (_, i) => iso(addDays(new Date(), i - 13)));
    return (
        <div className="c-two">
            <Card title="Streaks" sub="Last 14 days">
                {!d.habits!.length && <p className="w-text">No habits yet.</p>}
                {d.habits!.map(h => (
                    <div key={h.id} className="w-line"><div className="w-grow"><div className="w-name">{h.name}</div>
                        <div className="w-dashes c-fit">{days.map(x => <i key={x} className={h.days.includes(x) ? 'on' : ''} />)}</div></div>
                        <div className="w-count"><b>{days.filter(x => h.days.includes(x)).length}</b><span>of 14</span></div></div>
                ))}
            </Card>
            <Card title="Fasting" sub="Last 5 finished">
                {!d.fasts!.length && <p className="w-text">No finished fasts yet.</p>}
                {d.fasts!.map(f => (
                    <div key={f.id} className="w-line"><div className="w-grow w-name">{format(new Date(f.startTime), 'EEE d MMM')}</div>
                        <div className="w-sub" style={{ margin: 0 }}>{((new Date(f.endTime).getTime() - new Date(f.startTime).getTime()) / 3600000).toFixed(1)} of {f.targetHours} hours</div></div>
                ))}
            </Card>
        </div>
    );
}

function Vitals({ rows }: { rows: Detail['vitals'] }) {
    const list = rows ?? [];
    return (
        <div className="c-two">
            <Card title="Blood pressure" sub="In mmHg"><TrendChart data={list} unit="mmHg" height={190} series={[{ key: 'systolicBp', label: 'Upper', color: HUE.red }, { key: 'diastolicBp', label: 'Lower', color: HUE.blue }]} /></Card>
            <Card title="Resting heart rate" sub="Beats a minute"><TrendChart data={list} unit="bpm" height={190} series={[{ key: 'restingHeartRate', label: 'Heart rate', color: HUE.blue }]} /></Card>
            <Card title="Fasting glucose" sub="In mmol/L"><TrendChart data={list} unit="mmol/L" height={190} series={[{ key: 'fastingGlucose', label: 'Glucose', color: HUE.amber }]} /></Card>
        </div>
    );
}

function Notes({ clientId, notes, onChange }: { clientId: string; notes: Note[]; onChange: (n: Note[]) => void }) {
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const add = async () => {
        if (!text.trim() || busy) return;
        setBusy(true);
        try { const note = await api.coaching.addNote(clientId, text); onChange([note, ...notes]); setText(''); }
        catch (e: any) { notifyDialog({ title: "Couldn't save the note", message: e.message }); } finally { setBusy(false); }
    };
    const remove = async (n: Note) => {
        if (!await confirmDialog({ title: 'Delete this note?', message: "This can't be undone.", confirmLabel: 'Delete', tone: 'danger', icon: <Trash2 size={22} /> })) return;
        try { await api.coaching.deleteNote(clientId, n.id); onChange(notes.filter(x => x.id !== n.id)); } catch (e: any) { notifyDialog({ title: "Couldn't delete the note", message: e.message }); }
    };
    return (
        <Card title="Private notes" sub="Your client can't see these">
            <textarea className="input" rows={2} maxLength={1000} value={text} placeholder="Left knee felt tight on lunges" aria-label="New note" onChange={e => setText(e.target.value)} />
            <button className="w-btn" style={{ width: '100%', marginTop: 10 }} disabled={busy || !text.trim()} onClick={add}><Plus size={16} /> Add note</button>
            {notes.map(n => (
                <div key={n.id} className="c-note"><div className="w-grow"><b>{format(new Date(n.createdAt), 'd MMM yyyy')}</b><p>{n.text}</p></div>
                    <button className="w-del" aria-label="Delete note" onClick={() => remove(n)}><Trash2 size={15} /></button></div>
            ))}
        </Card>
    );
}

type Tab = 'overview' | 'workouts' | 'meals' | 'habits' | 'vitals';

type OnPlan = (start: { clientId?: string; planId?: string }) => void;
interface Progress { plans: SentPlan[]; days: { date: string; due: number; done: number }[]; feelings: { date: string; title: string; feeling: string }[]; hidden: string[] }

/** What they are following, and how the last two weeks went. */
function PlanCard({ clientId, name, onPlan }: { clientId: string; name: string; onPlan: OnPlan }) {
    const [p, setP] = useState<Progress | null>(null);
    const load = () => { api.coaching.progress(clientId, iso(new Date())).then(setP).catch(() => {}); };
    useEffect(load, [clientId]);
    if (!p) return null;
    const due = p.days.reduce((n, d) => n + d.due, 0);
    const done = p.days.reduce((n, d) => n + d.done, 0);
    return (
        <Card title="Plan" sub={p.plans.map(x => (x.startDate > iso(new Date()) ? `Starts ${dayMonth(x.startDate)}` : `Until ${dayMonth(x.endDate)}`)).join('. ') || 'Nothing sent yet'}>
            {p.plans.map(x => (
                <div key={x.id} className="p-plan"><PlanRows items={x.items} />
                    <div className="p-foot"><button className="w-btn grow" onClick={() => onPlan({ planId: x.id })}>Change</button><button className="w-btn c-quiet" onClick={() => stopPlan(x).then(ok => ok && load())}>Stop</button></div></div>
            ))}
            {!p.plans.length && <button className="w-btn primary" style={{ width: '100%' }} onClick={() => onPlan({ clientId })}>Send a plan</button>}
            {due > 0 && (
                <div className="p-fortnight"><div><span>Last 14 days</span><b>{done} of {due} done</b></div>
                    <div className="p-bars">{p.days.map(d => <i key={d.date} title={`${format(parseISO(d.date), 'EEEE d MMMM')}: ${d.due ? `${d.done} of ${d.due}` : 'nothing planned'}`} className={d.due ? '' : 'off'}><u style={{ height: `${d.due ? (d.done / d.due) * 100 : 0}%` }} /></i>)}</div></div>
            )}
            {p.feelings.length > 0 && <div className="p-felt">{p.feelings.slice(0, 3).map(f => <p key={f.date + f.title} className="w-sub">Felt {f.feeling} after {f.title}, {lower(ago(f.date))}</p>)}</div>}
            {p.plans.length > 0 && p.hidden.length > 0 && <p className="w-sub" style={{ marginTop: 12 }}>{first(name)} doesn't share {p.hidden.join(' or ')}, so those aren't counted.</p>}
        </Card>
    );
}

export default function ClientPage({ id, onBack, onPlan, onPayments, onTrain, onChanged }: { onTrain: OnTrain; onChanged: () => void; id: string; onBack: () => void; onPlan: OnPlan; onPayments: () => void }) {
    const [d, setD] = useState<Detail | null>(null);
    const [problem, setProblem] = useState('');
    const [tab, setTab] = useState<Tab>('overview');
    const [editing, setEditing] = useState(false);
    const load = useCallback(() => { api.coaching.client(id, iso(new Date())).then(x => { setD(x); setProblem(''); }).catch(e => setProblem(e.message)); }, [id]);
    useEffect(load, [load]);

    const back = <button className="w-link c-back" onClick={onBack}><ArrowLeft size={17} /> Clients</button>;
    if (!d) return (
        <div className="w-page">{back}
            {problem ? <Card><Empty icon={TriangleAlert} title="Couldn't open this client" text={problem}><button className="w-btn" onClick={load}>Try again</button></Empty></Card>
                : <div className="loading-full" style={{ minHeight: 240 }}><div className="spinner" /></div>}
        </div>
    );

    const c = d.client;
    const tabs = ([
        { id: 'overview', label: 'Overview' }, c.shares.workouts && { id: 'workouts', label: 'Workouts' }, c.shares.meals && { id: 'meals', label: 'Meals' },
        c.shares.habits && { id: 'habits', label: 'Streaks' }, c.shares.vitals && { id: 'vitals', label: 'Vitals' },
    ].filter(Boolean)) as { id: Tab; label: string }[];
    const at = tabs.some(t => t.id === tab) ? tab : 'overview';
    const nothing = !SHARES.some(s => c.shares[s.key]);

    const remove = async () => {
        if (!await confirmDialog({ title: `Stop training ${first(c.name)}?`, message: "You won't see their records any more, and coming sessions are cancelled. You can invite them again later.", confirmLabel: 'Stop training', tone: 'danger', icon: <UserMinus size={22} /> })) return;
        try { await api.coaching.removeClient(c.id); onBack(); } catch (e: any) { notifyDialog({ title: "Couldn't do that", message: e.message }); }
    };

    return (
        <div className="w-page">
            {back}
            <PageHead title={c.name} sub={`Client since ${format(new Date(c.since!), 'd MMMM yyyy')}${c.goal ? `. Goal: ${c.goal}` : ''}`}>
                {d.canRemind && <button className="w-btn" onClick={() => remind(c)}><Bell size={16} /> Send reminder</button>}
                <button className="w-btn" onClick={() => setEditing(true)}><Pencil size={16} /> Edit</button>
                <button className="w-btn primary" onClick={() => onTrain(c.id, c.name)}><Dumbbell size={16} /> Train now</button>
            </PageHead>
            <div className="c-tools">
                {tabs.length > 1 && <div className="c-scroll"><Seg label="Client section" value={at} onChange={setTab} options={tabs} /></div>}
                {!nothing && <div className="c-shares"><span>{first(c.name)} shares</span>{SHARES.map(s => <span key={s.key} className={`w-chip${c.shares[s.key] ? ' ok' : ''}`}>{c.shares[s.key] ? <Eye size={13} /> : <EyeOff size={13} />}{s.label}<span className="c-sr">{c.shares[s.key] ? ', shared' : ', hidden'}</span></span>)}</div>}
            </div>

            {at === 'workouts' && <Workouts list={d.workouts!} />}
            {at === 'meals' && <Meals list={d.meals!} />}
            {at === 'habits' && <Habits d={d} />}
            {at === 'vitals' && <Vitals rows={d.vitals} />}
            {at === 'overview' && (
                <div className="w-grid c-client">
                    <div className="w-col">
                        {c.workouts?.attention && <div className="c-alert"><Bell size={18} /> {c.workouts.attention}</div>}
                        {nothing && <Card><Empty icon={EyeOff} title="Nothing shared yet" text={`${first(c.name)} can choose what you see by tapping their photo in HealthWise.`} /></Card>}
                        <LastWeek d={d} />
                        <Charts d={d} />
                        {d.workouts && <Workouts list={d.workouts} limit={4} />}
                    </div>
                    <div className="w-col">
                        <ClientSessions clientId={id} name={c.name} onChanged={onChanged} />
                        <PlanCard clientId={id} name={c.name} onPlan={onPlan} />
                        <Card title="Details" side={<button className="w-link" onClick={() => setEditing(true)}>Edit</button>}>
                            <div className="w-line"><div className="w-grow w-sub" style={{ margin: 0 }}>Workouts a week</div><div className="c-strong">{c.workoutsPerWeek ?? 'Not set'}</div></div>
                            <div className="w-line"><div className="w-grow w-sub" style={{ margin: 0 }}>Fee a month</div><div className="c-strong">{c.monthlyFee ? lkr(c.monthlyFee) : 'Not set'}</div></div>
                            {c.monthlyFee && <button className="w-btn" style={{ width: '100%', marginTop: 6 }} onClick={onPayments}>See payments</button>}
                        </Card>
                        <Notes clientId={c.id} notes={d.notes} onChange={notes => setD({ ...d, notes })} />
                        <button className="w-btn c-quiet" onClick={remove}><UserMinus size={16} /> Stop training {first(c.name)}</button>
                    </div>
                </div>
            )}
            {editing && <EditClient client={c} onClose={() => setEditing(false)} onDone={() => { setEditing(false); load(); }} />}
        </div>
    );
}
