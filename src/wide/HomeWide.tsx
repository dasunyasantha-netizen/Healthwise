import { useEffect, useMemo, useState } from 'react';
import { addDays, differenceInCalendarDays, format, parseISO, startOfWeek, subWeeks } from 'date-fns';
import { Check, Dumbbell, Flame, Play, Plus, Ruler, Scale, Timer, TrendingDown, TrendingUp, UtensilsCrossed } from 'lucide-react';
import { api } from '../services/api';
import { notifyDialog } from '../components/ConfirmDialog';
import { startWorkout } from '../lib/startWorkout';
import { DashboardData, HabitStats, HabitWithCompletion, HealthMeasurement, MealLog, ViewMode, WorkoutPlan, WorkoutPlanExercise, WorkoutSession } from '../types';
import { Card, clock, Empty, HUE, iso, Menu, PageHead, plural, round1, Stat, TrendChart, WeekBars } from './ui';
import { FastingCard } from './FastingCard';
import { useFasting } from './useFasting';

export type Navigate = (v: ViewMode, action?: string) => void;

export function targetText(p: WorkoutPlanExercise): string {
    if (p.exercise?.trackingType === 'time') return p.targetTimeSeconds ? `${p.targetTimeSeconds} sec` : '';
    const sets = p.targetSets ? `${plural(p.targetSets, 'set')}${p.targetReps ? ` of ${p.targetReps}` : ''}` : '';
    return p.targetWeight ? `${sets}${sets && ', '}${p.targetWeight} kg` : sets;
}

export const tonnage = (s: WorkoutSession) =>
    (s.exerciseLogs ?? []).reduce((n, l) => n + (l.sets ?? []).reduce((a, x) => a + (x.weight || 0) * (x.reps || 0), 0), 0);

export function weekly(sessions: WorkoutSession[], weeks: number, value: (s: WorkoutSession) => number) {
    const monday = startOfWeek(new Date(), { weekStartsOn: 1 });
    return Array.from({ length: weeks }, (_, i) => {
        const from = subWeeks(monday, weeks - 1 - i);
        const a = iso(from), b = iso(addDays(from, 7));
        return { week: format(from, 'd MMM'), value: Math.round(sessions.filter(s => s.status === 'completed' && s.date >= a && s.date < b).reduce((n, s) => n + value(s), 0)) };
    });
}

export function useHabitStats(habits: HabitWithCompletion[]) {
    const [stats, setStats] = useState<Record<string, HabitStats>>({});
    const key = habits.map(h => `${h.id}:${h.completion?.completed ? 1 : 0}`).join();
    useEffect(() => {
        let live = true;
        Promise.all(habits.map(h => api.habits.stats(h.id).then(s => [h.id, s] as const).catch(() => null)))
            .then(all => { if (live) setStats(Object.fromEntries(all.filter((x): x is readonly [string, HabitStats] => !!x))); });
        return () => { live = false; };
    }, [key]);
    return stats;
}

export function HabitDashes({ stats }: { stats?: HabitStats }) {
    return (
        <div className="w-dashes" aria-hidden="true">
            {Array.from({ length: 7 }, (_, i) => <i key={i} className={stats?.recentCompletions.includes(iso(addDays(new Date(), i - 6))) ? 'on' : ''} />)}
        </div>
    );
}

function Hero({ sessions, plans, ready, onNavigate }: { sessions: WorkoutSession[]; plans: WorkoutPlan[]; ready: boolean; onNavigate: Navigate }) {
    const [starting, setStarting] = useState(false);
    const today = iso(new Date());
    const todays = sessions.filter(s => s.date === today);
    const open = todays.find(s => s.status === 'in_progress');
    const done = todays.find(s => s.status === 'completed');
    const last = sessions.find(s => s.status === 'completed' && s.workoutPlanId && plans.some(p => p.id === s.workoutPlanId));
    const dated = plans.find(p => p.date === today && !p.isTemplate);
    const plan = dated ?? plans.find(p => p.id === last?.workoutPlanId) ?? plans[0];

    if (!ready) return <section className="w-hero" aria-busy="true" />;

    const session = open ?? done;
    if (session) {
        const sets = session.exerciseLogs.reduce((n, l) => n + (l.sets?.length ?? 0), 0);
        const kg = tonnage(session);
        return (
            <section className="w-hero">
                <div className="w-hero-text">
                    <span className="w-chip">{open ? <><Play size={13} /> In progress</> : <><Check size={13} /> Done today</>}</span>
                    <h2>{session.workoutPlan?.name || 'Workout'}</h2>
                    <p>{plural(session.exerciseLogs.length, 'exercise')}, {plural(sets, 'set')}{kg > 0 && `, ${Math.round(kg).toLocaleString()} kg lifted`}</p>
                    <div className="w-row-actions">
                        <button className={`w-btn ${open ? 'primary' : 'onhero'}`} onClick={() => onNavigate('workouts')}>{open ? <><Play size={16} /> Continue</> : 'See the workout'}</button>
                    </div>
                </div>
                <ol>{session.exerciseLogs.slice(0, 6).map((l, i) => <li key={l.id}><i>{i + 1}</i><b>{l.exercise?.name}</b><span>{plural(l.sets?.length ?? 0, 'set')}</span></li>)}</ol>
            </section>
        );
    }

    if (!plan) return (
        <section className="w-hero">
            <div className="w-hero-text">
                <span className="w-chip"><Dumbbell size={13} /> Workouts</span>
                <h2>Build your first workout</h2>
                <p>Pick your exercises once, then start the same workout any day with one tap.</p>
                <div className="w-row-actions"><button className="w-btn primary" onClick={() => onNavigate('workouts', 'new')}><Plus size={16} /> Make a plan</button></div>
            </div>
        </section>
    );

    const start = async () => {
        setStarting(true);
        try { await startWorkout(plan); onNavigate('workouts'); }
        catch { setStarting(false); notifyDialog({ title: "Couldn't start the workout", message: 'Please check your connection and try again.' }); }
    };
    return (
        <section className="w-hero">
            <div className="w-hero-text">
                <span className="w-chip"><Dumbbell size={13} /> {dated ? 'Planned for today' : last ? 'Your last workout' : 'Ready when you are'}</span>
                <h2>{plan.name}</h2>
                <p>{plural(plan.exercises.length, 'exercise')}{!dated && last && `. Last done ${format(parseISO(last.date), 'EEEE d MMMM')}.`}</p>
                <div className="w-row-actions">
                    <button className="w-btn primary" disabled={starting} onClick={start}><Play size={16} /> {starting ? 'Starting…' : 'Start workout'}</button>
                    <button className="w-btn onhero" onClick={() => onNavigate('workouts')}>Choose another</button>
                </div>
            </div>
            <ol>
                {plan.exercises.slice(0, 6).map((p, i) => <li key={p.id}><i>{i + 1}</i><b>{p.exercise?.name}</b><span>{targetText(p)}</span></li>)}
                {plan.exercises.length > 6 && <li><i /><span>and {plan.exercises.length - 6} more</span></li>}
            </ol>
        </section>
    );
}

function Heatmap({ sessions }: { sessions: WorkoutSession[] }) {
    const monday = subWeeks(startOfWeek(new Date(), { weekStartsOn: 1 }), 11);
    const today = iso(new Date());
    const days = useMemo(() => {
        const map: Record<string, number> = {};
        sessions.filter(s => s.status === 'completed').forEach(s => { map[s.date] = (map[s.date] ?? 0) + s.exerciseLogs.reduce((n, l) => n + (l.sets?.length ?? 0), 0) + 0.1; });
        return map;
    }, [sessions]);
    return (
        <>
            <div className="w-heat">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((name, d) => [
                    <span key={name}>{d % 2 ? '' : name}</span>,
                    ...Array.from({ length: 12 }, (_, w) => {
                        const date = iso(addDays(monday, w * 7 + d));
                        const sets = days[date] ?? 0;
                        return <i key={date} className={date > today ? 'later' : sets >= 12 ? 'l2' : sets ? 'l1' : ''}
                            title={`${format(parseISO(date), 'd MMMM')}: ${sets ? plural(Math.floor(sets), 'set') : 'no workout'}`} />;
                    }),
                ])}
            </div>
            <div className="w-heat-foot"><span>{format(monday, 'd MMM')}</span><span>This week</span></div>
        </>
    );
}

export function Change({ from, to, unit }: { from: number; to: number; unit: string }) {
    const diff = round1(to - from);
    if (!diff) return <span className="w-chip">No change</span>;
    return <span className="w-chip">{diff < 0 ? <TrendingDown size={14} /> : <TrendingUp size={14} />} {Math.abs(diff)} {unit} {diff < 0 ? 'down' : 'up'}</span>;
}

export default function HomeWide({ data, userName, onRefresh, onNavigate }: {
    data: DashboardData | null; userName: string; onRefresh: () => void; onNavigate: Navigate;
}) {
    const today = iso(new Date());
    const [sessions, setSessions] = useState<WorkoutSession[]>([]);
    const [plans, setPlans] = useState<WorkoutPlan[]>([]);
    const [meals, setMeals] = useState<MealLog[]>([]);
    const [body, setBody] = useState<HealthMeasurement[]>([]);
    const [ready, setReady] = useState(false);
    const [pending, setPending] = useState<string | null>(null);
    const fasting = useFasting();

    useEffect(() => {
        Promise.allSettled([
            api.workouts.sessions.list().then(setSessions),
            api.workouts.plans.list().then(setPlans),
            api.meals.byDate(today).then(setMeals),
            api.measurements.list().then(setBody),
        ]).then(() => setReady(true));
    }, []);

    const habits = data?.habits.list ?? [];
    const stats = useHabitStats(habits);
    const best = habits.map(h => ({ h, n: stats[h.id]?.currentStreak ?? 0 })).sort((a, b) => b.n - a.n)[0];

    const toggle = async (h: HabitWithCompletion) => {
        if (pending) return;
        setPending(h.id);
        try { await (h.completion?.completed ? api.habits.uncomplete : api.habits.complete)(h.id, { date: today }); onRefresh(); }
        catch { /* the tick stays as it was */ } finally { setPending(null); }
    };

    const cutoff = iso(addDays(new Date(), -84));
    const weights = body.filter(m => m.weight != null).slice().reverse();
    const recent = weights.filter(m => m.date >= cutoff);
    const shown = recent.length >= 2 ? recent : weights.slice(-12);
    const lastWeight = weights[weights.length - 1];

    const monday = iso(startOfWeek(new Date(), { weekStartsOn: 1 }));
    const doneCount = (from: string, to: string) => sessions.filter(s => s.status === 'completed' && s.date >= from && s.date < to).length;
    const thisWeek = doneCount(monday, '9999');
    const lastWeek = doneCount(iso(subWeeks(parseISO(monday), 1)), monday);
    const food = meals.filter(m => m.foodItems !== 'Water');
    const kcal = Math.round(meals.reduce((n, m) => n + (m.calories || 0), 0));
    const lifted = weekly(sessions, 8, tonnage);

    const hour = new Date().getHours();
    const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

    return (
        <div className="w-page">
            <PageHead title={`${hello}, ${userName.split(' ')[0]}`} sub={format(new Date(), 'EEEE d MMMM')}>
                <Menu button={<><Plus size={18} /> Log something</>} items={[
                    { label: 'Meal', icon: UtensilsCrossed, onClick: () => onNavigate('meals', 'new') },
                    { label: 'Workout', icon: Dumbbell, onClick: () => onNavigate('workouts') },
                    { label: 'Fast', icon: Timer, onClick: () => onNavigate('meals', 'fasting') },
                    { label: 'Body measurement', icon: Ruler, onClick: () => onNavigate('measurements', 'new') },
                ]} />
            </PageHead>

            <div className="w-stats">
                <Stat label="Weight" icon={Scale} tone="gold" value={lastWeight ? lastWeight.weight : '–'} unit={lastWeight ? 'kg' : ''}
                    note={lastWeight ? `Measured ${ago(lastWeight.date)}` : ready ? 'Not measured yet' : ''} />
                <Stat label="Workouts this week" icon={Dumbbell} tone="red" value={ready ? thisWeek : '–'} note={ready ? `${lastWeek} last week` : ''} />
                <Stat label="Best streak running" icon={Flame} tone="green" value={best?.n ?? 0} unit={best?.n === 1 ? 'day' : 'days'}
                    note={best?.n ? best.h.name : habits.length ? 'Tick one off today' : 'No habits yet'} />
                <Stat label="Eaten today" icon={UtensilsCrossed} tone="amber" value={ready ? kcal.toLocaleString() : '–'} unit="kcal" note={food.length ? plural(food.length, 'meal') : ready ? 'Nothing logged yet' : ''} />
            </div>

            <div className="w-grid w-home">
                <div style={{ gridArea: 'hero', minWidth: 0 }}>
                    <Hero sessions={sessions} plans={plans} ready={ready} onNavigate={onNavigate} />
                </div>
                <div className="w-col" style={{ gridArea: 'charts' }}>
                    <div className="w-two">
                        <Card title="Weight" sub={recent.length >= 2 ? 'Last 12 weeks, in kg' : 'In kg'}
                            side={shown.length >= 2 && <Change from={shown[0].weight!} to={shown[shown.length - 1].weight!} unit="kg" />}>
                            <TrendChart data={shown} unit="kg" height={196} series={[{ key: 'weight', label: 'Weight', color: HUE.red }]} />
                        </Card>
                        <Card title="Workout days" sub="Darker means more sets"><Heatmap sessions={sessions} /></Card>
                    </div>
                    <Card title="Weight lifted" sub="Kilograms a week">
                        {lifted.some(w => w.value) ? <WeekBars data={lifted} color={HUE.blue} unit="kg" height={196} />
                            : <div className="w-chart-empty" style={{ height: 196 }}>{ready && 'Log sets with a weight to see this.'}</div>}
                    </Card>
                </div>

                <div className="w-home-side" style={{ gridArea: 'side' }}>
                    <FastingCard fasting={fasting} onOpen={() => onNavigate('meals', 'fasting')} />
                    <Card title="Today’s meals" side={<button className="w-link" onClick={() => onNavigate('meals')}>Open meals</button>}>
                        {!food.length && ready && <Empty icon={UtensilsCrossed} title="Nothing logged yet">
                            <button className="w-btn" onClick={() => onNavigate('meals', 'new')}><Plus size={16} /> Log a meal</button></Empty>}
                        {food.map(m => (
                            <div key={m.id} className="w-line">
                                <div className="w-grow">
                                    <div className="w-name">{m.foodItems}</div>
                                    <div className="w-sub">{[m.mealType[0].toUpperCase() + m.mealType.slice(1), clock(m.time), m.calories ? `${m.calories} kcal` : ''].filter(Boolean).join(', ')}</div>
                                </div>
                            </div>
                        ))}
                    </Card>
                    <Card title="Streaks" side={<button className="w-link" onClick={() => onNavigate('habits')}>All streaks</button>}>
                        {!habits.length && data && <Empty icon={Flame} title="No habits yet" text="Pick one small thing to do every day.">
                            <button className="w-btn" onClick={() => onNavigate('habits', 'new')}><Plus size={16} /> Add a habit</button></Empty>}
                        {habits.slice(0, 5).map(h => {
                            const on = !!h.completion?.completed;
                            const n = stats[h.id]?.currentStreak ?? 0;
                            return (
                                <div key={h.id} className="w-line">
                                    <button className={`w-check${on ? ' on' : ''}`} role="checkbox" aria-checked={on} aria-label={h.name} disabled={pending === h.id} onClick={() => toggle(h)}><i><Check size={17} strokeWidth={3} /></i></button>
                                    <div className="w-grow"><div className="w-name">{h.name}</div><HabitDashes stats={stats[h.id]} /></div>
                                    <div className="w-count"><b>{n}</b><span>{n === 1 ? 'day' : 'days'}</span></div>
                                </div>
                            );
                        })}
                    </Card>
                </div>
            </div>
        </div>
    );
}

export function ago(date: string): string {
    const n = differenceInCalendarDays(new Date(), parseISO(date));
    return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 15 ? `${n} days ago` : `on ${format(parseISO(date), 'd MMMM')}`;
}
