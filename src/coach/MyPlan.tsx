import { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import { ArrowLeft, CalendarCheck, Check, ChevronRight, ClipboardList, Frown, Meh, Play, Smile, TriangleAlert } from 'lucide-react';
import { api } from '../services/api';
import { notifyDialog } from '../components/ConfirmDialog';
import { startWorkout } from '../lib/startWorkout';
import type { WorkoutPlan } from '../types';
import { Card, clock, dayTitle, Empty, iso, PageHead, plural, Tile, Video, WeekStrip } from '../wide/ui';
import { targetText } from '../wide/HomeWide';
import { first } from './parts';
import { dayMonth, Feeling, look, MEAL, MyPlan, Task, youtubeUrl } from './planParts';

/** My plan for the week holding `date`, kept on screen while another week loads. */
export function useMyPlan(date: string) {
    const [plan, setPlan] = useState<MyPlan | null>(null);
    const [problem, setProblem] = useState('');
    const load = useCallback(() => api.coaching.myPlan(date, iso(new Date())).then((p: MyPlan) => { setPlan(p); setProblem(''); }).catch((e: Error) => setProblem(e.message)), [date]);
    useEffect(() => { load(); }, [load]);
    const tick = async (t: Task, done: boolean, feeling?: Feeling) => {
        setPlan(p => p && { ...p, tasks: p.tasks.map(x => (x.key === t.key ? { ...x, done, feeling: done ? feeling ?? x.feeling : null } : x)) });
        try { await api.coaching.tick({ itemId: t.itemId, date: t.date, mealType: t.mealType, done, feeling, today: iso(new Date()), time: format(new Date(), 'HH:mm') }); } catch (e: any) { notifyDialog({ title: "Couldn't save that", message: e.message }); load(); }
    };
    return { plan, problem, load, tick };
}

const taskLook = (t: Task) => (t.kind === 'meal' ? { ...look('meals'), icon: MEAL[t.mealType!].icon, label: MEAL[t.mealType!].label } : look(t.kind, t.video?.kind));

function TaskRow({ t, onOpen, onTick }: { t: Task; onOpen: () => void; onTick: (done: boolean) => void }) {
    const l = taskLook(t);
    const later = t.date > iso(new Date());
    const name = t.kind === 'meal' ? l.label : t.title;
    const sub = t.kind === 'meal' ? [t.title, t.calories && `${t.calories} kcal`] : [l.label, t.video?.minutes && `${t.video.minutes} min`, clock(t.time)];
    const text = <><Tile icon={l.icon} tone={l.tone} /><span className="w-grow"><span className="c-strong">{name}</span><span className="w-sub" style={{ display: 'block' }}>{sub.filter(Boolean).join(', ')}</span></span></>;
    return (
        <div className={`w-line p-task${t.done ? ' done' : ''}`}>
            {t.kind === 'meal' ? <span className="c-open" style={{ cursor: 'default' }}>{text}</span> : <button className="c-open" onClick={onOpen}>{text}<ChevronRight size={18} className="p-go" /></button>}
            <button className={`w-check${t.done ? ' on' : ''}`} role="checkbox" aria-checked={t.done} aria-label={`${name} done`} disabled={later || t.logged} onClick={() => onTick(!t.done)}><i><Check size={16} strokeWidth={3} /></i></button>
        </div>
    );
}

// ─── HOME ────────────────────────────────────────────────────────────────────

/** "Today from Nuwan", at the top of Home. Nothing at all for people without a plan. */
export function TodayPlan({ onOpen }: { onOpen: (task?: Task) => void }) {
    const today = iso(new Date());
    const { plan, tick } = useMyPlan(today);
    if (!plan?.plans.length) return null;
    const tasks = plan.tasks.filter(t => t.date === today);
    const done = tasks.filter(t => t.done).length;
    const names = [...new Set(plan.plans.map(p => first(p.trainerName)))].join(' and ');
    const starts = plan.plans.map(p => p.startDate).sort()[0];
    // What is left comes first, so the next thing to do is always in view
    const shown = [...tasks.filter(t => !t.done), ...tasks.filter(t => t.done)].slice(0, 4);
    return (
        <div className="c-invites"><section className="p-today">
            <div className="p-hero"><span>Today from {names}</span>
                <b>{!tasks.length ? (starts > today ? `Starts ${dayMonth(starts)}` : 'Rest day') : done === tasks.length ? 'All done' : `${done} of ${tasks.length} done`}</b>
                {tasks.length > 0 && <div className="p-dots" aria-hidden="true">{tasks.map((t, i) => <i key={t.key} className={i < done ? 'on' : ''} />)}</div>}</div>
            <div className="p-list">
                <div>{shown.map(t => <TaskRow key={t.key} t={t} onOpen={() => onOpen(t)} onTick={d => tick(t, d)} />)}</div>
                <button className="w-link" onClick={() => onOpen()}>{tasks.length > 4 ? `See all ${tasks.length}` : 'See the week'}</button>
            </div>
        </section></div>
    );
}

// ─── ONE TASK ────────────────────────────────────────────────────────────────

const FEELINGS = [{ id: 'tense', label: 'Tense', icon: Frown }, { id: 'okay', label: 'Okay', icon: Meh }, { id: 'calm', label: 'Calm', icon: Smile }] as const;

function TaskPage({ t, workout, onTick, onBack, onStarted }: { t: Task; workout?: WorkoutPlan; onTick: (done: boolean, feeling?: Feeling) => Promise<void>; onBack: () => void; onStarted: () => void }) {
    const [feeling, setFeeling] = useState<Feeling | undefined>(t.feeling ?? undefined);
    const [busy, setBusy] = useState(false);
    const today = iso(new Date());
    const trainer = first(t.trainerName);
    const back = <button className="w-link c-back" onClick={onBack}><ArrowLeft size={17} /> Back</button>;
    const sub = [`From ${trainer}`, t.video?.minutes && `${t.video.minutes} minutes`, dayTitle(t.date) !== 'Today' && dayTitle(t.date), clock(t.time)].filter(Boolean).join(', ');

    if (t.kind === 'workout') {
        const start = async () => { setBusy(true); try { await startWorkout(workout!); onStarted(); } catch (e: any) { notifyDialog({ title: "Couldn't start it", message: e.message }); setBusy(false); } };
        return (
            <div className="w-page c-narrow">{back}<PageHead title={t.title} sub={sub} />
                <div className="w-col">
                    {t.note && <div className="c-price">{t.note}</div>}
                    <div className="p-moves">{workout?.exercises.map((e, n) => (
                        <Card key={e.id} title={<>{n + 1}. {e.exercise?.name}</>} sub={[targetText(e), e.restSeconds && `${e.restSeconds} sec rest`].filter(Boolean).join(', ')}>
                            {e.notes && <p className="w-text" style={{ marginBottom: 12 }}>{e.notes}</p>}
                            <Video url={e.exercise?.demoVideoUrl} title={e.exercise?.name ?? 'exercise'} />
                        </Card>
                    ))}</div>
                    <div className="p-bar">
                        {!t.logged && t.date <= today && <button className="w-btn" onClick={() => onTick(!t.done)}>{t.done ? 'Not done' : 'Mark as done'}</button>}
                        <button className="w-btn primary grow" disabled={busy || !workout?.exercises.length} onClick={start}><Play size={17} /> {busy ? 'Starting…' : t.done ? 'Do it again' : 'Start workout'}</button>
                    </div>
                </div>
            </div>
        );
    }
    return (
        <div className="w-page c-narrow">{back}<PageHead title={t.title} sub={sub} />
            <div className="w-col">
                <Video url={youtubeUrl(t.video!.youtubeId)} title={t.title} />
                {t.video!.note && <Card title="Before you press play"><p className="w-text">{t.video!.note}</p></Card>}
                {t.video!.kind !== 'workout' && t.date <= today && (
                    <Card title="How do you feel now?" sub="Optional">
                        <div className="p-feel" role="group" aria-label="How do you feel now?">{FEELINGS.map(f => <button key={f.id} aria-pressed={feeling === f.id} onClick={() => { setFeeling(f.id); if (t.done) onTick(true, f.id); }}><f.icon size={26} />{f.label}</button>)}</div>
                    </Card>
                )}
                <p className="w-sub" style={{ textAlign: 'center' }}>{t.date > today ? 'You can tick this off when the day comes.' : t.video!.kind === 'workout' ? `${trainer} sees that you finished.` : `${trainer} sees that you finished, and how you felt.`}</p>
                {t.date <= today && <div className="p-bar">{t.done ? <button className="w-btn grow" onClick={() => onTick(false)}>Not done</button> : <button className="w-btn primary grow" onClick={() => onTick(true, feeling).then(onBack)}><Check size={17} /> Mark as done</button>}</div>}
            </div>
        </div>
    );
}

// ─── THE WEEK ────────────────────────────────────────────────────────────────

export default function MyPlanPage({ open, onBack, onStarted }: { open?: Task | null; onBack: () => void; onStarted: () => void }) {
    const [date, setDate] = useState(open?.date ?? iso(new Date()));
    const { plan, problem, load, tick } = useMyPlan(date);
    const [key, setKey] = useState(open?.key ?? '');
    const task = plan?.tasks.find(t => t.key === key);
    const go = (k: string) => { setKey(k); window.scrollTo(0, 0); };
    if (task) return <TaskPage key={task.key} t={task} workout={plan!.workouts.find(w => w.id === task.workoutPlanId)} onTick={(d, f) => tick(task, d, f)} onStarted={onStarted} onBack={() => (open ? onBack() : go(''))} />;

    const tasks = plan?.tasks.filter(t => t.date === date) ?? [];
    const note = tasks.find(t => t.kind === 'meal' && t.note)?.note;
    const kcal = tasks.reduce((n, t) => n + (t.calories || 0), 0);
    return (
        <div className="w-page c-narrow">
            <button className="w-link c-back" onClick={onBack}><ArrowLeft size={17} /> Home</button>
            <PageHead title="Your plan" sub={plan?.plans.map(p => `From ${p.trainerName}, ${p.startDate > iso(new Date()) ? `starts ${dayMonth(p.startDate)}` : `until ${dayMonth(p.endDate)}`}`).join('. ') || ' '} />
            <div className="p-strip"><WeekStrip date={date} onChange={setDate} /></div>
            {problem && <Card><Empty icon={TriangleAlert} title="Couldn't load your plan" text={problem}><button className="w-btn" onClick={load}>Try again</button></Empty></Card>}
            {!plan && !problem && <div className="loading-full" style={{ minHeight: 200 }}><div className="spinner" /></div>}
            {plan && !problem && (
                <div className="w-col">
                    <Card title={dayTitle(date)} sub={tasks.length ? [`${tasks.filter(t => t.done).length} of ${plural(tasks.length, 'thing')} done`, kcal && `${kcal.toLocaleString()} kcal planned`].filter(Boolean).join(', ') : undefined}>
                        {!tasks.length && (plan.plans.length ? <Empty icon={CalendarCheck} title="Nothing planned" text="Enjoy the day off." /> : <Empty icon={ClipboardList} title="No plan right now" text="When your trainer sends one, it shows up here and on Home." />)}
                        {tasks.map(t => <TaskRow key={t.key} t={t} onOpen={() => go(t.key)} onTick={d => tick(t, d)} />)}
                    </Card>
                    {note && <div className="c-price">{note}</div>}
                    {tasks.some(t => t.kind === 'meal') && <p className="w-sub" style={{ textAlign: 'center' }}>Meals you tick off are added to your Meals log.</p>}
                </div>
            )}
        </div>
    );
}
