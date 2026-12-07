import { useEffect, useState, type ReactNode } from 'react';
import { addDays, addMonths, format, isSameMonth, parseISO, startOfMonth, startOfWeek } from 'date-fns';
import { CalendarDays, ChevronLeft, ChevronRight, Dumbbell, Flame, Ruler, Timer, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import { api } from '../services/api';
import { Card, clock, Empty, HUE, iso, PageHead, plural, Tile, type Tone } from './ui';

const KINDS: { key: string; label: string; color: string }[] = [
    { key: 'hasWorkout', label: 'Workout', color: HUE.red },
    { key: 'hasFasting', label: 'Fasting', color: HUE.green },
    { key: 'hasMeal', label: 'Meals', color: HUE.amber },
    { key: 'hasHabit', label: 'Habits', color: HUE.blue },
    { key: 'hasMeasurement', label: 'Body', color: '#8A7C61' },
];

function Box({ icon, tone, title, children }: { icon: LucideIcon; tone: Tone; title: string; children: ReactNode }) {
    return <div className="w-daybox"><Tile icon={icon} tone={tone} /><div className="w-grow"><div className="w-name" style={{ fontSize: 15 }}>{title}</div>{children}</div></div>;
}

function DayPanel({ date }: { date: string }) {
    const [day, setDay] = useState<any>(null);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        let live = true;
        setFailed(false);
        api.calendar.day(date).then(d => { if (live) setDay(d); }).catch(() => { if (live) setFailed(true); });
        return () => { live = false; };
    }, [date]);

    const ready = day?.date === date;
    const done = (day?.habitCompletions ?? []).filter((c: any) => c.completed);
    const food = (day?.mealLogs ?? []).filter((m: any) => m.foodItems !== 'Water');
    const water = day?.mealSummary?.totalWater || 0;
    const empty = ready && !day.workoutSessions?.length && !day.mealLogs?.length && !day.fastingSessions?.length && !done.length && !day.measurements?.length;

    return (
        <Card title={format(parseISO(date), 'EEEE d MMMM')} className="w-stick">
            {!ready && !failed && <div style={{ padding: 30, display: 'flex', justifyContent: 'center' }}><div className="spinner" /></div>}
            {failed && <p className="w-text">This day couldn’t be loaded. Please check your connection.</p>}
            {empty && <Empty icon={CalendarDays} title="Nothing logged" text="Workouts, meals and habits from this day show up here." />}
            {ready && !empty && (
                <div>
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

export default function CalendarWide() {
    const today = iso(new Date());
    const [month, setMonth] = useState(() => startOfMonth(new Date()));
    const [chosen, setChosen] = useState(today);
    const [days, setDays] = useState<Record<string, any>>({});

    useEffect(() => {
        let live = true;
        api.calendar.month(month.getFullYear(), month.getMonth() + 1).then(r => { if (live) setDays(r.days || {}); }).catch(() => {});
        return () => { live = false; };
    }, [month]);

    const first = startOfWeek(month, { weekStartsOn: 1 });
    const weeks = Math.ceil((addMonths(month, 1).getTime() - first.getTime()) / (7 * 86400000));

    return (
        <div className="w-page">
            <PageHead title={format(month, 'MMMM yyyy')} sub="Everything you’ve logged, day by day">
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
                            const events = KINDS.filter(k => days[date]?.[k.key]);
                            const shown = events.length > 3 ? events.slice(0, 2) : events;
                            return (
                                <button key={date} className={`w-cal-day${date === chosen ? ' on' : ''}${date === today ? ' today' : ''}`} aria-pressed={date === chosen}
                                    aria-label={`${format(d, 'd MMMM')}${events.length ? `: ${events.map(e => e.label).join(', ')}` : ''}`} onClick={() => setChosen(date)}>
                                    <b>{format(d, 'd')}</b>
                                    {shown.map(e => <span key={e.key} className="w-ev"><i style={{ background: e.color }} /><span>{e.label}</span></span>)}
                                    {events.length > shown.length && <span className="w-sub" style={{ fontSize: 12, margin: 0, paddingLeft: 6 }}>+{events.length - shown.length} more</span>}
                                </button>
                            );
                        })}
                    </div>
                </Card>
                <DayPanel date={chosen} />
            </div>
        </div>
    );
}
