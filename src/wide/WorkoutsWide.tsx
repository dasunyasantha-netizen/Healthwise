import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { format } from 'date-fns';
import { BarChart3, Check, CheckCircle2, ChevronDown, Dumbbell, Flame, Layers, NotebookPen, Pencil, Play, Plus, RotateCcw, Search, Timer as TimerIcon, Trash2, Weight, X } from 'lucide-react';
import { api } from '../services/api';
import { Exercise, WorkoutExerciseLog, WorkoutPlan, WorkoutPlanExercise, WorkoutSession, WorkoutSetLog } from '../types';
import { Card, dayTitle, Empty, HUE, PageHead, plural, Seg, Stat, Tile, TrendChart, Video, WeekBars, WeekStrip } from './ui';
import { targetText, tonnage, weekly } from './HomeWide';

export type WorkoutTab = 'today' | 'plans' | 'library' | 'analytics';

interface Props {
    tab: WorkoutTab; setTab: (t: WorkoutTab) => void;
    date: string; setDate: (d: string) => void;
    plans: WorkoutPlan[]; sessions: WorkoutSession[]; exercises: Exercise[]; allSessions: WorkoutSession[];
    active: WorkoutSession | null;
    openLogId: string | null; setOpenLogId: (id: string | null) => void;
    prevSets: Record<string, WorkoutSetLog[]>;
    finishing: boolean; reopeningId: string | null;
    onSets: (logId: string, sets: WorkoutSetLog[]) => void;
    onToggleLog: (logId: string) => void;
    onFinish: () => void;
    onAddExercise: () => void;
    onReopen: (s: WorkoutSession) => void;
    onDeleteSession: (s: WorkoutSession) => void;
    onStart: (p: WorkoutPlan) => Promise<void>;
    onNewPlan: () => void; onEditPlan: (p: WorkoutPlan) => void; onDeletePlan: (p: WorkoutPlan) => void;
    onNotes: (e: { exerciseId: string; exerciseName: string }) => void;
    newExercise: ReactNode; newExerciseOpen: boolean; setNewExerciseOpen: (v: boolean) => void;
    Timer: ComponentType<{ onSave: (seconds: number) => void }>;
    groupOf: (muscle: string) => string;
    renderPicker: (selectedId: string, onPick: (id: string) => void, onClose: () => void) => ReactNode;
}

const mmss = (ms: number) => {
    const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
};

/** ", with Ruwan" when their trainer logged it */
export const withTrainer = (s: WorkoutSession) => (s.trainerLink ? `, with ${s.trainerLink.trainer.name.split(' ')[0]}` : '');

function useNow(on: boolean) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!on) return;
        setNow(Date.now());
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, [on]);
    return now;
}

// ─── SET TABLE ───────────────────────────────────────────────────────────────

/** Keeps what is typed on screen and saves it half a second later, or when you leave the box. */
function NumberBox({ value, label, done, decimal, onSave }: { value?: number | null; label: string; done: boolean; decimal?: boolean; onSave: (v: number | null) => void }) {
    const [text, setText] = useState(value != null ? String(value) : '');
    const timer = useRef<number | undefined>(undefined);
    const pending = useRef<(() => void) | null>(null);
    const focused = useRef(false);
    const save = useRef(onSave);
    save.current = onSave;
    useEffect(() => { if (!focused.current) setText(value != null ? String(value) : ''); }, [value]);
    const flush = () => { window.clearTimeout(timer.current); const run = pending.current; pending.current = null; run?.(); };
    useEffect(() => flush, []);
    return (
        <input className={`w-num${done ? ' done' : ''}`} type="number" inputMode={decimal ? 'decimal' : 'numeric'} step="any" min="0" aria-label={label} value={text}
            onFocus={e => { focused.current = true; e.currentTarget.select(); }}
            onBlur={() => { focused.current = false; flush(); }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            onChange={e => {
                const t = e.target.value;
                setText(t);
                const n = decimal ? parseFloat(t) : parseInt(t, 10);
                pending.current = () => save.current(Number.isFinite(n) && n > 0 ? n : null);
                window.clearTimeout(timer.current);
                timer.current = window.setTimeout(flush, 500);
            }} />
    );
}

function SetTable({ log, prev, target, onSets, onTick, Timer }: {
    log: WorkoutExerciseLog; prev: WorkoutSetLog[]; target?: WorkoutPlanExercise;
    onSets: (sets: WorkoutSetLog[]) => void; onTick: () => void; Timer: Props['Timer'];
}) {
    const [adding, setAdding] = useState(false);
    const [timing, setTiming] = useState(false);
    const sets = log.sets ?? [];
    const latest = useRef(sets);
    latest.current = sets;
    const put = (next: WorkoutSetLog[]) => { latest.current = next; onSets(next); };

    const kind = log.exercise.trackingType;
    const isTime = kind === 'time';
    const hasWeight = !isTime && kind !== 'reps_only';

    const add = async (seconds?: number) => {
        if (adding) return;
        setAdding(true);
        try {
            const like = prev[sets.length] ?? sets[sets.length - 1];
            const created = await api.workouts.exerciseLogs.addSet(log.id, {
                setNumber: sets.length + 1,
                weight: hasWeight ? like?.weight ?? target?.targetWeight ?? undefined : undefined,
                reps: isTime ? undefined : like?.reps ?? target?.targetReps ?? undefined,
                timeSeconds: isTime ? seconds ?? like?.timeSeconds ?? target?.targetTimeSeconds ?? undefined : undefined,
                completed: seconds != null,
            });
            put([...latest.current, created]);
        } catch { /* the Add button stays, so it can be tried again */ } finally { setAdding(false); }
    };
    const change = (id: string, data: Record<string, number | boolean | null>) => {
        put(latest.current.map(s => (s.id === id ? { ...s, ...data } as WorkoutSetLog : s)));
        api.workouts.setLogs.update(id, data).catch(() => {});
    };

    return (
        <div>
            {sets.length > 0 && (
                <div className={`w-sets${hasWeight ? '' : ' one'}`}>
                    <small>Set</small><small>Last time</small>{hasWeight && <small>Kg</small>}<small>{isTime ? 'Seconds' : 'Reps'}</small><small style={{ textAlign: 'center' }}>Done</small><small />
                    {sets.map((s, i) => {
                        const p = prev[i];
                        return [
                            <b key={`${s.id}n`}>{i + 1}</b>,
                            <span key={`${s.id}p`}>{!p ? '–' : isTime ? `${p.timeSeconds ?? 0} sec` : hasWeight ? `${p.weight ?? 0} × ${p.reps ?? 0}` : p.reps ?? '–'}</span>,
                            hasWeight && <NumberBox key={`${s.id}w`} label={`Set ${i + 1} weight in kg`} value={s.weight} done={s.completed} decimal onSave={v => change(s.id, { weight: v })} />,
                            <NumberBox key={`${s.id}r`} label={`Set ${i + 1} ${isTime ? 'seconds' : 'reps'}`} value={isTime ? s.timeSeconds : s.reps} done={s.completed} onSave={v => change(s.id, { [isTime ? 'timeSeconds' : 'reps']: v })} />,
                            <button key={`${s.id}c`} className={`w-check${s.completed ? ' on' : ''}`} style={{ margin: 0 }} role="checkbox" aria-checked={s.completed} aria-label={`Set ${i + 1} done`}
                                onClick={() => { if (!s.completed) onTick(); change(s.id, { completed: !s.completed }); }}><i><Check size={17} strokeWidth={3} /></i></button>,
                            <button key={`${s.id}d`} className="w-del" aria-label={`Remove set ${i + 1}`}
                                onClick={() => { put(latest.current.filter(x => x.id !== s.id)); api.workouts.setLogs.delete(s.id).catch(() => {}); }}><X size={16} /></button>,
                        ];
                    })}
                </div>
            )}
            <div className="w-row-actions" style={{ marginTop: sets.length ? 12 : 0 }}>
                <button className="w-btn grow" disabled={adding} onClick={() => add()}><Plus size={16} /> {sets.length ? 'Add set' : 'Add the first set'}</button>
                {isTime && <button className="w-btn" aria-expanded={timing} onClick={() => setTiming(t => !t)}><TimerIcon size={16} /> Timer</button>}
            </div>
            {timing && <Timer onSave={sec => { add(sec); setTiming(false); }} />}
        </div>
    );
}

// ─── EXERCISE PANEL ──────────────────────────────────────────────────────────

function useHistory(exerciseId?: string) {
    const [history, setHistory] = useState<any[]>([]);
    useEffect(() => {
        setHistory([]);
        if (!exerciseId) return;
        let live = true;
        api.workouts.history(exerciseId).then(h => { if (live) setHistory(h); }).catch(() => {});
        return () => { live = false; };
    }, [exerciseId]);
    return history;
}

function ProgressChart({ exercise, history, height = 180 }: { exercise: Exercise; history: any[]; height?: number }) {
    const best = (l: any, key: string) => Math.max(0, ...(l.sets ?? []).map((s: any) => s[key] || 0)) || null;
    const data = history.map(l => ({ date: l.workoutSession?.date as string, weight: best(l, 'weight'), reps: best(l, 'reps'), seconds: best(l, 'timeSeconds') }))
        .filter(d => d.date).sort((a, b) => a.date.localeCompare(b.date));
    const key = exercise.trackingType === 'time' ? 'seconds' : data.some(d => d.weight) ? 'weight' : 'reps';
    const unit = key === 'weight' ? 'kg' : key === 'reps' ? 'reps' : 'sec';
    return <TrendChart data={data} unit={unit} height={height} series={[{ key, label: 'Best set', color: HUE.red }]} />;
}

function ExercisePanel({ exercise, groupOf, onNotes }: { exercise: Exercise; groupOf: Props['groupOf']; onNotes: Props['onNotes'] }) {
    const history = useHistory(exercise.id);
    return (
        <>
            <Card title={exercise.name} sub={[exercise.primaryMuscle, ...(exercise.secondaryMuscles ?? [])].filter(Boolean).join(', ')}
                side={<span className="w-chip">{groupOf(exercise.primaryMuscle ?? '')}</span>}>
                <Video url={exercise.demoVideoUrl} title={exercise.name} />
                <div className="w-kv">{[...new Set([exercise.category, exercise.equipment])].filter(t => t && t !== groupOf(exercise.primaryMuscle ?? '')).map(t => <span key={t} className="w-chip">{t[0].toUpperCase() + t.slice(1)}</span>)}</div>
                {exercise.instructions && <p className="w-text">{exercise.instructions}</p>}
                {exercise.safetyNotes && <p className="w-text" style={{ marginTop: 10 }}><b style={{ color: 'var(--color-text)' }}>Stay safe:</b> {exercise.safetyNotes}</p>}
                <button className="w-btn" style={{ width: '100%', marginTop: 16 }} onClick={() => onNotes({ exerciseId: exercise.id, exerciseName: exercise.name })}><NotebookPen size={16} /> My notes</button>
            </Card>
            <Card title="Your best set" sub="From each workout"><ProgressChart exercise={exercise} history={history} /></Card>
        </>
    );
}

function PickText({ name, sub }: { name?: string; sub: string }) {
    return <span className="w-grow"><span className="w-name" style={{ display: 'block' }}>{name}</span><span className="w-sub" style={{ display: 'block' }}>{sub}</span></span>;
}

// ─── MAIN ────────────────────────────────────────────────────────────────────

type Choice = { kind: 'session' | 'plan'; id: string };

export default function WorkoutsWide(p: Props) {
    const { active, plans, sessions, date } = p;
    const tab = p.tab === 'plans' ? 'today' : p.tab;
    const [pick, setPick] = useState<Choice | null>(null);
    const [openId, setOpenId] = useState<string | null>(null);   // open exercise in a plan or a finished workout
    const [starting, setStarting] = useState(false);
    const [tickedAt, setTickedAt] = useState<number | null>(null);

    useEffect(() => { setPick(null); setOpenId(null); }, [date, active?.id]);

    // Open on the plan they did last, the same one Home offers
    const [lastPlanId, setLastPlanId] = useState<string | null>(null);
    useEffect(() => { api.workouts.sessions.list().then(all => setLastPlanId(all.find(s => s.status === 'completed' && s.workoutPlanId)?.workoutPlanId ?? null)).catch(() => {}); }, []);

    const daySessions = sessions.map(s => (active && s.id === active.id ? active : s));
    const plan = pick?.kind === 'plan' ? plans.find(x => x.id === pick.id) : undefined;
    const session = plan ? undefined : (pick && daySessions.find(s => s.id === pick.id)) ?? active ?? daySessions[0];
    const shownPlan = plan ?? (session ? undefined : plans.find(x => x.date === date && !x.isTemplate) ?? plans.find(x => x.id === lastPlanId) ?? plans[0]);
    const live = !!session && session.id === active?.id;

    const now = useNow(live);
    const startedAgo = live && session?.startedAt ? now - new Date(session.startedAt).getTime() : 0;
    const rest = tickedAt && now - tickedAt < 600000 ? Math.max(0, now - tickedAt) : null;

    const sets = session?.exerciseLogs.flatMap(l => l.sets ?? []) ?? [];
    const setsDone = sets.filter(s => s.completed).length;
    const kg = session ? Math.round(tonnage(session)) : 0;
    const targets = new Map((plans.find(x => x.id === session?.workoutPlanId)?.exercises ?? session?.workoutPlan?.exercises ?? []).map(e => [e.exerciseId, e]));

    const openLog = session?.exerciseLogs.find(l => l.id === (live ? p.openLogId : openId)) ?? null;
    const exercise = session ? (openLog ?? session.exerciseLogs[0])?.exercise
        : (shownPlan?.exercises.find(e => e.id === openId) ?? shownPlan?.exercises[0])?.exercise;
    // Finished workouts carry a short copy of the exercise, so use the full one when we have it
    const fullExercise = p.exercises.find(e => e.id === exercise?.id) ?? exercise;
    const choose = (next: Choice) => { setPick(next); setOpenId(null); };

    return (
        <div className="w-page">
            <PageHead title="Workouts" sub={tab === 'today' ? dayTitle(date) : tab === 'library' ? plural(p.exercises.length, 'exercise') : 'How your training is going'}>
                <Seg label="Workouts section" value={tab} onChange={p.setTab} options={[{ id: 'today', label: 'Workouts' }, { id: 'library', label: 'Exercises' }, { id: 'analytics', label: 'Progress' }]} />
                {tab === 'library'
                    ? <button className="w-btn primary" onClick={() => p.setNewExerciseOpen(true)}><Plus size={18} /> New exercise</button>
                    : <button className="w-btn primary" onClick={p.onNewPlan}><Plus size={18} /> New plan</button>}
            </PageHead>

            {tab === 'today' && (
                <>
                    <WeekStrip date={date} onChange={p.setDate} />
                    <div className="w-grid w-work">
                        <Card area="list" className="w-work-list">
                            <div className="w-picks">
                                {daySessions.length > 0 && <h3>{dayTitle(date)}</h3>}
                                {daySessions.map(s => (
                                    <button key={s.id} className={`w-pick${session?.id === s.id ? ' on' : ''}`} onClick={() => choose({ kind: 'session', id: s.id })}>
                                        <Tile icon={s.status === 'completed' ? Check : Play} tone={s.status === 'completed' ? 'green' : 'red'} size={38} />
                                        <PickText name={s.workoutPlan?.name || 'Workout'} sub={`${s.status === 'completed' ? 'Done' : 'In progress'}${withTrainer(s)}`} />
                                    </button>
                                ))}
                                <h3>Your plans</h3>
                                {[...plans].sort((a, b) => Number(b.id === lastPlanId) - Number(a.id === lastPlanId)).map(x => (
                                    <button key={x.id} className={`w-pick${shownPlan?.id === x.id ? ' on' : ''}`} onClick={() => choose({ kind: 'plan', id: x.id })}>
                                        <Tile icon={Dumbbell} size={38} />
                                        <PickText name={x.name} sub={plural(x.exercises.length, 'exercise')} />
                                    </button>
                                ))}
                                {!plans.length && <p className="w-text">No plans yet. Make one and start it any day.</p>}
                            </div>
                        </Card>

                        <Card area="open">
                            {session && (
                                <>
                                    <div className="w-card-head" style={{ marginBottom: live ? 0 : 16 }}>
                                        <div style={{ minWidth: 0 }}>
                                            <h2 style={{ fontSize: 21, fontWeight: 800 }}>{session.workoutPlan?.name || 'Workout'}</h2>
                                            <p>{plural(session.exerciseLogs.length, 'exercise')}{!live && `, ${plural(sets.length, 'set')}`}{!live && kg > 0 && `, ${kg.toLocaleString()} kg lifted`}{withTrainer(session)}</p>
                                        </div>
                                        {live ? (
                                            <div className="w-timer">
                                                {startedAgo > 0 && startedAgo < 4 * 3600000 && <b>{mmss(startedAgo)}</b>}
                                                <span>{sets.length ? `${setsDone} of ${plural(sets.length, 'set')} done` : 'No sets yet'}</span>
                                            </div>
                                        ) : <span className="w-chip ok"><CheckCircle2 size={14} /> Done</span>}
                                    </div>
                                    {live && <div className="w-progress"><i style={{ width: `${sets.length ? (setsDone / sets.length) * 100 : 0}%` }} /></div>}

                                    <div>
                                        {session.exerciseLogs.map(log => {
                                            const open = openLog?.id === log.id;
                                            const target = targets.get(log.exerciseId);
                                            const kind = log.exercise?.trackingType;
                                            const logged = log.sets ?? [];
                                            return (
                                                <div key={log.id} className={`w-ex${open ? ' open' : ''}`}>
                                                    <div className="w-ex-head">
                                                        {live && <button className={`w-check${log.completed ? ' on' : ''}`} role="checkbox" aria-checked={log.completed} aria-label={`${log.exercise?.name} done`}
                                                            onClick={() => p.onToggleLog(log.id)}><i><Check size={17} strokeWidth={3} /></i></button>}
                                                        <button className="w-ex-open" aria-expanded={open} onClick={() => (live ? p.setOpenLogId : setOpenId)(open ? null : log.id)}>
                                                            <PickText name={log.exercise?.name} sub={logged.length ? `${logged.filter(s => s.completed).length} of ${plural(logged.length, 'set')} done` : (target && targetText(target)) || 'No sets yet'} />
                                                            {open && live && rest != null && <span className="w-chip ok">Rest {mmss(rest)}</span>}
                                                            <ChevronDown size={18} style={{ flexShrink: 0, transform: open ? 'rotate(180deg)' : 'none' }} />
                                                        </button>
                                                    </div>
                                                    {open && session.trainerLink && log.notes && <p className="c-price" style={{ margin: '4px 0 12px' }}>{log.notes}</p>}
                                                    {open && live && <SetTable log={log} prev={p.prevSets[log.exerciseId] ?? []} target={target} Timer={p.Timer}
                                                        onSets={s => p.onSets(log.id, s)} onTick={() => setTickedAt(Date.now())} />}
                                                    {open && !live && (logged.length ? (
                                                        <div className="w-sets read">
                                                            {logged.map((s, i) => [
                                                                <b key={`${s.id}n`}>{i + 1}</b>,
                                                                <span key={`${s.id}v`}>{kind === 'time' ? `${s.timeSeconds ?? 0} seconds` : kind === 'reps_only' ? `${s.reps ?? 0} reps` : `${s.weight ?? 0} kg × ${s.reps ?? 0}`}</span>,
                                                                <span key={`${s.id}c`} style={{ color: 'var(--w-ok)' }}>{s.completed && <Check size={17} strokeWidth={3} aria-label="Done" />}</span>,
                                                            ])}
                                                        </div>
                                                    ) : <p className="w-text">No sets were logged.</p>)}
                                                </div>
                                            );
                                        })}
                                    </div>

                                    <div className="w-row-actions" style={{ marginTop: 18 }}>
                                        {live ? (
                                            <>
                                                <button className="w-btn grow" onClick={p.onAddExercise}><Plus size={16} /> Add exercise</button>
                                                <button className="w-btn dark grow" disabled={p.finishing} onClick={p.onFinish}>{p.finishing ? 'Saving…' : 'Finish workout'}</button>
                                            </>
                                        ) : (
                                            <>
                                                <button className="w-btn grow" disabled={p.reopeningId === session.id} onClick={() => p.onReopen(session)}><RotateCcw size={16} /> {p.reopeningId === session.id ? 'Reopening…' : 'Reopen and edit'}</button>
                                                <button className="w-btn" onClick={() => p.onDeleteSession(session)}><Trash2 size={16} /> Delete</button>
                                            </>
                                        )}
                                    </div>
                                </>
                            )}

                            {shownPlan && (
                                <>
                                    <div className="w-card-head">
                                        <div style={{ minWidth: 0 }}><h2 style={{ fontSize: 21, fontWeight: 800 }}>{shownPlan.name}</h2><p>{plural(shownPlan.exercises.length, 'exercise')}</p></div>
                                        <div style={{ display: 'flex', gap: 8 }}>
                                            <button className="w-iconbtn" title="Edit plan" aria-label="Edit plan" onClick={() => p.onEditPlan(shownPlan)}><Pencil size={17} /></button>
                                            <button className="w-iconbtn" title="Delete plan" aria-label="Delete plan" onClick={() => p.onDeletePlan(shownPlan)}><Trash2 size={17} /></button>
                                        </div>
                                    </div>
                                    {shownPlan.notes && <p className="w-text" style={{ marginBottom: 12 }}>{shownPlan.notes}</p>}
                                    <div>
                                        {shownPlan.exercises.map((e, i) => (
                                            <button key={e.id} className={`w-pick${exercise && e.exercise?.id === exercise.id ? ' on' : ''}`} onClick={() => setOpenId(e.id)}>
                                                <span className="w-tile" style={{ width: 34, height: 34, fontSize: 14, fontWeight: 800 }}>{i + 1}</span>
                                                <PickText name={e.exercise?.name} sub={targetText(e)} />
                                            </button>
                                        ))}
                                    </div>
                                    <button className="w-btn primary" style={{ width: '100%', marginTop: 18 }} disabled={starting || !!active}
                                        onClick={async () => { setStarting(true); try { await p.onStart(shownPlan); } finally { setStarting(false); } }}>
                                        <Play size={16} /> {active ? 'Finish the open workout first' : starting ? 'Starting…' : 'Start this workout'}
                                    </button>
                                </>
                            )}

                            {!session && !shownPlan && <Empty icon={Dumbbell} title="Build your first workout" text="Pick your exercises once, then start the same workout any day.">
                                <button className="w-btn primary" onClick={p.onNewPlan}><Plus size={16} /> New plan</button></Empty>}
                        </Card>

                        <div className="w-work-side" style={{ gridArea: 'side' }}>
                            {fullExercise && <ExercisePanel exercise={fullExercise} groupOf={p.groupOf} onNotes={p.onNotes} />}
                        </div>
                    </div>
                </>
            )}

            {tab === 'library' && <Library exercises={p.exercises} groupOf={p.groupOf} onNotes={p.onNotes} />}
            {tab === 'analytics' && <Progress sessions={p.allSessions} exercises={p.exercises} renderPicker={p.renderPicker} />}

            {p.newExerciseOpen && (
                <div className="modal-overlay" onClick={() => p.setNewExerciseOpen(false)}>
                    <div style={{ background: '#fff' }} onClick={e => e.stopPropagation()}>{p.newExercise}</div>
                </div>
            )}
        </div>
    );
}

// ─── EXERCISES ───────────────────────────────────────────────────────────────

function Library({ exercises, groupOf, onNotes }: Pick<Props, 'exercises' | 'groupOf' | 'onNotes'>) {
    const [q, setQ] = useState('');
    const [group, setGroup] = useState('');
    const [id, setId] = useState<string | null>(null);
    const panel = useRef<HTMLDivElement>(null);
    const groups = [...new Set(exercises.map(e => groupOf(e.primaryMuscle ?? '')))].sort();
    const needle = q.trim().toLowerCase();
    const list = exercises.filter(e => (!group || groupOf(e.primaryMuscle ?? '') === group)
        && (!needle || [e.name, e.primaryMuscle, e.equipment].some(t => (t ?? '').toLowerCase().includes(needle))));
    const chosen = exercises.find(e => e.id === id) ?? list[0];
    return (
        <div className="w-grid w-lib">
            <div ref={panel} className="w-lib-side">{chosen && <ExercisePanel exercise={chosen} groupOf={groupOf} onNotes={onNotes} />}</div>
            <div style={{ minWidth: 0 }}>
                <div className="w-search"><Search size={18} /><input className="input" placeholder="Search by name, muscle or equipment" aria-label="Search exercises" value={q} onChange={e => setQ(e.target.value)} /></div>
                <div className="w-filters">
                    {['', ...groups].map(g => <button key={g} className={g === group ? 'on' : ''} aria-pressed={g === group} onClick={() => setGroup(g)}>{g || 'All'}</button>)}
                </div>
                {!list.length && <Empty icon={Search} title="No exercises found" text="Try another word, or add your own exercise." />}
                <div className="w-lib-grid">
                    {list.map(e => (
                        <button key={e.id} className={`w-pick${chosen?.id === e.id ? ' on' : ''}`}
                            onClick={() => { setId(e.id); if (window.innerWidth < 1100) panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
                            <Tile icon={Dumbbell} size={38} />
                            <PickText name={e.name} sub={[e.primaryMuscle, e.equipment?.toLowerCase()].filter(Boolean).join(', ')} />
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
}

// ─── PROGRESS ────────────────────────────────────────────────────────────────

function Progress({ sessions, exercises, renderPicker }: { sessions: WorkoutSession[] } & Pick<Props, 'exercises' | 'renderPicker'>) {
    const done = sessions.filter(s => s.status === 'completed');
    const setCount = (s: WorkoutSession) => s.exerciseLogs.reduce((n, l) => n + (l.sets?.length ?? 0), 0);
    const [chosenId, setChosenId] = useState('');
    const [picking, setPicking] = useState(false);

    // Start on the exercise logged most often
    const counts: Record<string, number> = {};
    done.forEach(s => s.exerciseLogs.forEach(l => { if (l.sets?.length) counts[l.exerciseId] = (counts[l.exerciseId] ?? 0) + 1; }));
    const top = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    const exercise = exercises.find(e => e.id === (chosenId || top));
    const history = useHistory(exercise?.id);
    const month = format(new Date(), 'yyyy-MM');

    return (
        <>
            <div className="w-stats">
                <Stat label="Workouts" icon={Dumbbell} tone="red" value={done.length} note="All time" />
                <Stat label="This month" icon={Flame} tone="green" value={done.filter(s => s.date.startsWith(month)).length} unit="workouts" note={format(new Date(), 'MMMM')} />
                <Stat label="Sets" icon={Layers} tone="gold" value={done.reduce((n, s) => n + setCount(s), 0).toLocaleString()} note="All time" />
                <Stat label="Weight lifted" icon={Weight} tone="blue" value={Math.round(done.reduce((n, s) => n + tonnage(s), 0)).toLocaleString()} unit="kg" note="All time" />
            </div>
            <div className="w-two" style={{ marginBottom: 18 }}>
                <Card title="Workouts a week" sub="Last 12 weeks"><WeekBars data={weekly(sessions, 12, () => 1)} color={HUE.red} unit="workouts" /></Card>
                <Card title="Weight lifted" sub="Kilograms a week"><WeekBars data={weekly(sessions, 12, tonnage)} color={HUE.blue} unit="kg" /></Card>
            </div>
            <Card title={exercise?.name ?? 'Exercise progress'} sub="Your best set in each workout"
                side={<button className="w-btn" onClick={() => setPicking(true)}><Search size={16} /> Choose exercise</button>}>
                {exercise ? <ProgressChart exercise={exercise} history={history} height={280} /> : <Empty icon={BarChart3} title="No sets yet" text="Finish a workout and your progress shows up here." />}
            </Card>
            {picking && renderPicker(exercise?.id ?? '', id => { setChosenId(id); setPicking(false); }, () => setPicking(false))}
        </>
    );
}
