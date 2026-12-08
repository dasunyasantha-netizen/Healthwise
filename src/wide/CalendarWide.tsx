import { useEffect, useState, type ReactNode } from 'react';
import { addDays, addMonths, format, isSameMonth, parseISO, startOfMonth, startOfWeek } from 'date-fns';
import { CalendarCheck, CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Dumbbell, Flame, Ruler, Timer, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import { api } from '../services/api';
import type { CalendarProps } from '../components/CalendarView';
import { first as firstName } from '../coach/parts';
import { look } from '../coach/planParts';
import { MySession, MySessionRow, useMySessions } from '../coach/MySessions';
import { Card, clock, Empty, HUE, iso, PageHead, plural, Tile, type Tone } from './ui';

const COMING: Record<string, string> = { workout: 'Workout', stretch: 'Stretch', meditation: 'Meditation' };
const KINDS: { key: string; label: string; color: string }[] = [
    { key: 'hasSession', label: 'Session', color: '#241C12' },
    { key: 'hasWorkout', label: 'Workout', color: HUE.red },
    { key: 'hasFasting', label: 'Fasting', color: HUE.green },
    { key: 'hasMeal', label: 'Meals', color: HUE.amber },
    { key: 'hasHabit', label: 'Habits', color: HUE.blue },
    { key: 'hasMeasurement', label: 'Body', color: '#8A7C61' },
];

function Box({ icon, tone, title, children }: { icon: LucideIcon; tone: Tone; title: string; children: ReactNode }) {
    return <div className="w-daybox"><Tile icon={icon} tone={tone} /><div className="w-grow"><div className="w-name" style={{ fontSize: 15 }}>{title}</div>{children}</div></div>;
}

/** Sessions with my trainer, and what my plan still has for the day. `mine` rows come with their buttons, so they are left out here. */
export function PlannedBoxes({ day, mine = [] }: { day: any; mine?: MySession[] }) {
    const planned: any[] = day.planned ?? [];
    const meals = planned.filter(p => p.kind === 'meal');
    return (
        <>
            {(day.sessions ?? []).filter((s: any) => !mine.some(m => m.id === s.id)).map((s: any) => (
                <Box key={s.id} icon={CalendarCheck} tone="green" title={`Session with ${firstName(s.trainerName)}`}><div className="w-sub">{[clock(s.time), `${s.minutes} minutes`, s.place, s.status === 'requested' && 'waiting for an answer', s.status === 'offered' && 'suggested time'].filter(Boolean).join(', ')}</div></Box>
            ))}
            {planned.filter(p => p.kind !== 'meal').map(p => {
                const l = look(p.kind, p.videoKind);
                return <Box key={p.key} icon={l.icon} tone={l.tone} title={p.title}><div className="w-sub">{['To do', clock(p.time)].filter(Boolean).join(', ')}</div></Box>;
            })}
            {meals.length > 0 && <Box icon={UtensilsCrossed} tone="amber" title="Meal plan"><div className="w-sub">{meals.map(m => m.title).join(', ')}</div></Box>}
        </>
    );
}

function DayPanel({ date, mine, children }: { date: string; mine: MySession[]; children?: ReactNode }) {
    const [day, setDay] = useState<any>(null);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        let live = true;
        setFailed(false);
        api.calendar.day(date).then(d => { if (live) setDay(d); }).catch(() => { if (live) setFailed(true); });
        return () => { live = false; };
    }, [date, mine.length]);

    const ready = day?.date === date;
    const done = (day?.habitCompletions ?? []).filter((c: any) => c.completed);
    const food = (day?.mealLogs ?? []).filter((m: any) => m.foodItems !== 'Water');
    const water = day?.mealSummary?.totalWater || 0;
    const empty = ready && !children && !day.sessions?.length && !day.planned?.length && !day.workoutSessions?.length && !day.mealLogs?.length && !day.fastingSessions?.length && !done.length && !day.measurements?.length;

    return (
        <Card title={format(parseISO(date), 'EEEE d MMMM')}>
            {children}
            {!ready && !failed && <div style={{ padding: 30, display: 'flex', justifyContent: 'center' }}><div className="spinner" /></div>}
            {failed && <p className="w-text">This day couldn’t be loaded. Please check your connection.</p>}
            {empty && <Empty icon={CalendarDays} title={date > iso(new Date()) ? 'Nothing planned' : 'Nothing logged'} text="Sessions, workouts, meals and habits show up here." />}
            {ready && !empty && (
                <div>
                    <PlannedBoxes day={day} mine={mine} />
                    {day.workoutSessions.map((s: any) => (
                        <Box key={s.id} icon={Dumbbell} tone="red" title={s.workoutPlan?.name || 'Workout'}>
                            <div className="w-sub">{s.status === 'completed' ? '' : 'In progress. '}{s.exerciseLogs?.map((l: any) => l.exercise?.name).filter(Boolean).join(', ')}</div>
                        </Box>
                    ))}
                    {(food.length > 0 || water > 0) && (
                        <Box icon={UtensilsCrossed} tone="amber" title={food.length ? plural(food.length, 'meal') : 'Water'}>
                            <div className="w-sub">{[day.mealSummary.totalCalories > 0 && `${Math.round(day.mealSummary.totalCalories).toLocaleString()} kcal`, day.mealSummary.totalProtein > 0 && `${Math.round(day.mealSummary.totalProtein)} g protein`, water > 0 && `${water / 1000} litres of water`].filter(Boolean).join(', ')}</div>
                            {food.map((m: any) => <div key={m.id} style={{ marginTop: 10 }}><div className="w-name" style={{ fontWeight: 500 }}>{m.foodItems}</div>
                                <div className="w-sub"><span style={{ textTransform: 'capitalize' }}>{m.mealType}</span>{m.time && `, ${clock(m.time)}`}{m.calories ? `, ${m.calories} kcal` : ''}</div></div>)}
                        </Box>
                    )}
                    {day.fastingSessions.map((s: any) => (
                        <Box key={s.id} icon={Timer} tone="green" title="Fasting">
                            <div className="w-sub">{s.endTime ? `${((new Date(s.endTime).getTime() - new Date(s.startTime).getTime()) / 3600000).toFixed(1)} of ${s.targetHours} hours` : `${s.targetHours} hour goal, still going`}{s.status === 'cancelled' && ', cancelled'}</div>
                        </Box>
                    ))}
                    {done.length > 0 && <Box icon={Flame} tone="blue" title={`${plural(done.length, 'habit')} done`}><div className="w-sub">{done.map((c: any) => c.habit?.name).join(', ')}</div></Box>}
                    {day.measurements.map((m: any) => (
                        <Box key={m.id} icon={Ruler} tone="gold" title="Body measurements">
                            <div className="w-sub">{[m.weight && `${m.weight} kg`, m.waist && `${m.waist} cm waist`, m.systolicBp && `${m.systolicBp} / ${m.diastolicBp ?? '–'} blood pressure`, m.restingHeartRate && `${m.restingHeartRate} bpm`].filter(Boolean).join(', ') || 'Logged'}</div>
                        </Box>
                    ))}
                </div>
            )}
        </Card>
    );
}

export default function CalendarWide({ trainers, onBook }: CalendarProps) {
    const { list, load } = useMySessions(trainers.length > 0);
    const mine = list ?? [];
    const today = iso(new Date());
    const [month, setMonth] = useState(() => startOfMonth(new Date()));
    const [chosen, setChosen] = useState(today);
    const [days, setDays] = useState<Record<string, any>>({});

    useEffect(() => {
        let live = true;
        api.calendar.month(month.getFullYear(), month.getMonth() + 1).then(r => { if (live) setDays(r.days || {}); }).catch(() => {});
        return () => { live = false; };
    }, [month, list]);

    const first = startOfWeek(month, { weekStartsOn: 1 });
    const row = (s: MySession) => <MySessionRow key={s.id} s={s} all={mine} trainers={trainers} onBook={onBook} onDone={load} />;
    const here = mine.filter(s => s.date === chosen && s.status === 'booked');
    const waiting = mine.filter(s => s.status !== 'booked');
    const weeks = Math.ceil((addMonths(month, 1).getTime() - first.getTime()) / (7 * 86400000));

    return (
        <div className="w-page">
            <PageHead title={format(month, 'MMMM yyyy')} sub={trainers.length ? 'What’s coming up and everything you’ve logged' : 'Everything you’ve logged, day by day'}>
                {trainers.some(t => t.booking) && <button className="w-btn primary" onClick={() => onBook({})}><CalendarPlus size={17} /> Request a session</button>}
                <button className="w-btn" onClick={() => { setMonth(startOfMonth(new Date())); setChosen(today); }}>Today</button>
                <button className="w-iconbtn" aria-label="Previous month" onClick={() => setMonth(m => addMonths(m, -1))}><ChevronLeft size={19} /></button>
                <button className="w-iconbtn" aria-label="Next month" onClick={() => setMonth(m => addMonths(m, 1))}><ChevronRight size={19} /></button>
            </PageHead>
            <div className="w-grid w-cal">
                <Card>
                    <div className="w-cal-grid">
                        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <small key={d}>{d}</small>)}
                        {Array.from({ length: weeks * 7 }, (_, i) => {
                            const d = addDays(first, i);
                            const date = iso(d);
                            if (!isSameMonth(d, month)) return <div key={date} className="w-cal-day off"><b>{format(d, 'd')}</b></div>;
                            const info = days[date];
                            const events: { key: string; label: string; color: string; open?: boolean }[] = [
                                ...KINDS.filter(k => k.key === 'hasSession' && info?.hasSession), ...(info?.hasAsked ? [{ key: 'asked', label: 'Requested', color: '#B87A14', open: true }] : []),
                                ...(info?.planned ?? []).map((k: keyof typeof COMING) => ({ key: `p-${k}`, label: COMING[k], color: look('video', k as any).color, open: true })), ...KINDS.filter(k => k.key !== 'hasSession' && info?.[k.key]),
                            ];
                            const shown = events.length > 3 ? events.slice(0, 2) : events;
                            return (
                                <button key={date} className={`w-cal-day${date === chosen ? ' on' : ''}${date === today ? ' today' : ''}`} aria-pressed={date === chosen}
                                    aria-label={`${format(d, 'd MMMM')}${events.length ? `: ${events.map(e => e.label).join(', ')}` : ''}`} onClick={() => setChosen(date)}>
                                    <b>{format(d, 'd')}</b>
                                    {shown.map(e => <span key={e.key} className="w-ev"><i style={e.open ? { boxShadow: `inset 0 0 0 2px ${e.color}` } : { background: e.color }} /><span>{e.label}</span></span>)}
                                    {events.length > shown.length && <span className="w-sub" style={{ fontSize: 12, margin: 0, paddingLeft: 6 }}>+{events.length - shown.length} more</span>}
                                </button>
                            );
                        })}
                    </div>
                    {trainers.length > 0 && <div className="p-legend s-key"><span><i className="full" /> Booked or done</span><span><i /> Planned or requested</span></div>}
                </Card>
                <div className="w-col w-stick">
                    {waiting.length > 0 && <Card title="Waiting">{waiting.map(row)}</Card>}
                    <DayPanel date={chosen} mine={here}>{here.length > 0 && here.map(row)}</DayPanel>
                </div>
            </div>
        </div>
    );
}
