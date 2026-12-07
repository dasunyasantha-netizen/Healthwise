import { useState } from 'react';
import { addDays, format, startOfWeek, subWeeks } from 'date-fns';
import { CalendarCheck, Check, Flame, Pencil, Percent, Plus, Trash2, Trophy } from 'lucide-react';
import { Habit, HabitStats, HabitWithCompletion } from '../types';
import { Card, Empty, iso, PageHead, Stat } from './ui';
import { HabitDashes, useHabitStats } from './HomeWide';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const days = (n: number) => (n === 1 ? 'day' : 'days');

function howOften(h: Habit) {
    const often = h.frequency === 'weekly' ? 'Once a week'
        : h.frequency === 'selected_days' && h.selectedDays?.length ? [...h.selectedDays].sort().map(d => DAYS[d]).join(', ') : 'Every day';
    return h.targetValue ? `${often}, ${h.targetValue} ${h.unit ?? ''}`.trim() : often;
}

function Detail({ habit, stats, onEdit, onDelete }: { habit: HabitWithCompletion; stats?: HabitStats; onEdit: () => void; onDelete: () => void }) {
    const from = subWeeks(startOfWeek(new Date(), { weekStartsOn: 1 }), 3);
    const today = iso(new Date());
    return (
        <Card title={habit.name} sub={habit.description || howOften(habit)}>
            <div className="w-big"><b>{stats?.currentStreak ?? 0}</b>{days(stats?.currentStreak ?? 0)} in a row</div>
            <div className="w-trio">
                <div><b>{stats?.longestStreak ?? 0}</b>best streak</div>
                <div><b>{stats?.completionRate7Days ?? 0}%</b>last 7 days</div>
                <div><b>{stats?.completionRate30Days ?? 0}%</b>last 30 days</div>
            </div>
            <div className="w-name" style={{ marginBottom: 10 }}>Last 4 weeks</div>
            <div className="w-month">
                {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i}>{d}</span>)}
                {Array.from({ length: 28 }, (_, i) => {
                    const d = addDays(from, i);
                    const date = iso(d);
                    const done = stats?.recentCompletions.includes(date);
                    return <i key={date} className={`${done ? 'on' : ''}${date === today ? ' now' : ''}`} title={`${format(d, 'd MMMM')}${done ? ': done' : ''}`}
                        style={date > today ? { background: 'none' } : undefined}>{format(d, 'd')}</i>;
                })}
            </div>
            {!!stats?.earnedBadges.length && (
                <div className="w-kv" style={{ marginTop: 18 }}>
                    {stats.earnedBadges.map(n => <span key={n} className="w-chip warn"><Trophy size={13} /> {n} days</span>)}
                </div>
            )}
            {habit.motivationMsg && <p className="w-text" style={{ marginTop: 14 }}>“{habit.motivationMsg}”</p>}
            <div className="w-row-actions" style={{ marginTop: 18 }}>
                <button className="w-btn grow" onClick={onEdit}><Pencil size={16} /> Edit</button>
                <button className="w-btn" onClick={onDelete}><Trash2 size={16} /> Delete</button>
            </div>
        </Card>
    );
}

export default function StreaksWide({ habits, loaded, onToggle, onNew, onEdit, onDelete }: {
    habits: HabitWithCompletion[]; loaded: boolean; onToggle: (h: HabitWithCompletion) => void;
    onNew: () => void; onEdit: (h: Habit) => void; onDelete: (h: Habit) => void;
}) {
    const stats = useHabitStats(habits);
    const [id, setId] = useState<string | null>(null);
    const chosen = habits.find(h => h.id === id) ?? habits[0];
    const done = habits.filter(h => h.completion?.completed).length;
    const top = (key: 'currentStreak' | 'longestStreak') => habits.map(h => ({ name: h.name, n: stats[h.id]?.[key] ?? 0 })).sort((a, b) => b.n - a.n)[0];
    const running = top('currentStreak'), record = top('longestStreak');
    const rate = habits.length ? Math.round(habits.reduce((n, h) => n + (stats[h.id]?.completionRate30Days ?? 0), 0) / habits.length) : 0;
    const left = habits.length - done;

    return (
        <div className="w-page">
            <PageHead title="Streaks" sub={!habits.length ? 'Small things, every day' : left ? `${left} left for today` : 'All done for today'}>
                <button className="w-btn primary" onClick={onNew}><Plus size={18} /> New habit</button>
            </PageHead>

            {!habits.length ? loaded && (
                <Card><Empty icon={Flame} title="No habits yet" text="Pick one small thing to do every day, like drinking water or a short walk.">
                    <button className="w-btn" onClick={onNew}><Plus size={16} /> Add a habit</button></Empty></Card>
            ) : (
                <>
                    <div className="w-stats">
                        <Stat label="Done today" icon={CalendarCheck} tone="green" value={done} unit={`of ${habits.length}`} note={left ? `${left} to go` : 'Nice work'} />
                        <Stat label="Best streak running" icon={Flame} tone="red" value={running.n} unit={days(running.n)} note={running.n ? running.name : 'Tick one off today'} />
                        <Stat label="Longest ever" icon={Trophy} tone="amber" value={record.n} unit={days(record.n)} note={record.n ? record.name : ''} />
                        <Stat label="Last 30 days" icon={Percent} tone="blue" value={`${rate}%`} note="Days ticked, all habits" />
                    </div>
                    <div className="w-grid w-streaks">
                        <Card title="Today" sub={format(new Date(), 'EEEE d MMMM')}>
                            <div style={{ margin: '0 -12px -8px' }}>
                                {habits.map(h => {
                                    const on = !!h.completion?.completed;
                                    const n = stats[h.id]?.currentStreak ?? 0;
                                    return (
                                        <div key={h.id} className={`w-habit${chosen?.id === h.id ? ' on' : ''}`}>
                                            <button className={`w-check${on ? ' on' : ''}`} role="checkbox" aria-checked={on} aria-label={h.name} onClick={() => onToggle(h)}><i><Check size={17} strokeWidth={3} /></i></button>
                                            <button className="w-habit-open" onClick={() => setId(h.id)}>
                                                <div className="w-name" style={{ fontSize: 15 }}>{h.name}</div>
                                                <div className="w-sub">{howOften(h)}</div>
                                            </button>
                                            <HabitDashes stats={stats[h.id]} />
                                            <div className="w-count" style={{ width: 44 }}><b>{n}</b><span>{days(n)}</span></div>
                                        </div>
                                    );
                                })}
                            </div>
                        </Card>
                        {chosen && <Detail habit={chosen} stats={stats[chosen.id]} onEdit={() => onEdit(chosen)} onDelete={() => onDelete(chosen)} />}
                    </div>
                </>
            )}
        </div>
    );
}
