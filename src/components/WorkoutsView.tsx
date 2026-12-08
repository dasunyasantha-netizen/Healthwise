import { useState, useEffect, useRef, useLayoutEffect } from 'react';
import { Plus, Dumbbell, Search, ChevronRight, X, Play, CheckCircle2, ExternalLink, Trash2, Timer, RotateCcw, Pencil, ChevronDown, BarChart2, TrendingUp, Link, AlertTriangle } from 'lucide-react';
import { format, startOfWeek, parseISO, addDays, isSameDay } from 'date-fns';
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { api } from '../services/api';
import { Exercise, WorkoutPlan, WorkoutPlanExercise, WorkoutSession } from '../types';
import { DatePicker } from './DatePicker';
import { confirmDialog, notifyDialog } from './ConfirmDialog';
import { startWorkout } from '../lib/startWorkout';
import { useWide } from '../wide/useWide';
import WorkoutsWide from '../wide/WorkoutsWide';
import { targetText } from '../wide/HomeWide';

type Tab = 'today' | 'plans' | 'library' | 'analytics';

const MUSCLE_LABELS: Record<string, string> = {
    'Anterior Deltoid':   'Front shoulder',
    'Biceps Brachii':     'Upper arm (front)',
    'Brachialis':         'Under bicep',
    'Calves':             'Lower leg (back)',
    'Chest':              'Pectorals',
    'Core':               'Abs & stability',
    'Erector Spinae':     'Lower back',
    'Full Body':          'Multiple muscles',
    'Glutes':             'Buttocks',
    'Hamstrings':         'Back of thigh',
    'Infraspinatus':      'Rear shoulder (rotator)',
    'Latissimus Dorsi':   'Side back (lats)',
    'Lateral Deltoid':    'Side shoulder',
    'Posterior Deltoid':  'Rear shoulder',
    'Quads':              'Front of thigh',
    'Rhomboids':          'Upper mid-back',
    'Shoulders':          'Deltoids',
    'Back':               'Upper & mid back',
    'Biceps':             'Upper arm (front)',
    'Triceps':            'Upper arm (back)',
    'Trapezius':          'Upper back & neck',
    'Tibialis Anterior':  'Front of shin',
    'Soleus':             'Deep calf',
    'Rectus Femoris':     'Front thigh (quad)',
    'Neck':               'Cervical muscles',
};

// Maps any specific primaryMuscle value → one of 9 major groups for the filter dropdown
const MUSCLE_GROUP: Record<string, string> = {
    // Chest
    'Chest': 'Chest', 'Pectoralis Major': 'Chest', 'Pectoralis Major (Upper)': 'Chest',
    'Pectoralis Minor': 'Chest', 'Serratus Anterior': 'Chest',
    // Back
    'Back': 'Back', 'Latissimus Dorsi': 'Back', 'Rhomboids': 'Back',
    'Trapezius': 'Back', 'Erector Spinae': 'Back', 'Teres Major': 'Back',
    'Teres Minor': 'Back', 'Infraspinatus': 'Back', 'Rear Deltoid': 'Back',
    // Shoulders
    'Shoulders': 'Shoulders', 'Anterior Deltoid': 'Shoulders', 'Lateral Deltoid': 'Shoulders',
    'Posterior Deltoid': 'Shoulders', 'Rotator Cuff': 'Shoulders',
    // Arms
    'Biceps': 'Arms', 'Biceps Brachii': 'Arms', 'Brachialis': 'Arms', 'Brachioradialis': 'Arms',
    'Triceps': 'Arms', 'Triceps Brachii': 'Arms', 'Triceps Brachii (Long Head)': 'Arms',
    'Forearms': 'Arms', 'Wrist Flexors': 'Arms', 'Wrist Extensors': 'Arms',
    // Core
    'Core': 'Core', 'Rectus Abdominis': 'Core', 'Rectus Abdominis (Lower)': 'Core',
    'Obliques': 'Core', 'Transverse Abdominis': 'Core', 'Hip Flexors': 'Core',
    // Legs
    'Quads': 'Legs', 'Quadriceps': 'Legs', 'Rectus Femoris': 'Legs',
    'Hamstrings': 'Legs', 'Glutes': 'Legs', 'Gluteus Maximus': 'Legs',
    'Gluteus Medius': 'Legs', 'Hip Abductors': 'Legs', 'Hip Adductors': 'Legs',
    'Calves': 'Legs', 'Gastrocnemius': 'Legs', 'Soleus': 'Legs',
    'Tibialis Anterior': 'Legs', 'Neck': 'Legs',
    // Full Body
    'Full Body': 'Full Body',
};

const MAJOR_GROUPS = ['Chest', 'Back', 'Shoulders', 'Arms', 'Core', 'Legs', 'Full Body'];

/** ", with Ruwan" when their trainer logged it */
const withTrainer = (s: WorkoutSession) => (s.trainerLink ? `, with ${s.trainerLink.trainer.name.split(' ')[0]}` : '');

function getMajorGroup(muscle: string): string {
    return MUSCLE_GROUP[muscle] ?? 'Other';
}

function CustomSelect({ label, value, options, onChange }: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onChange: (v: string) => void;
}) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const selectedLabel = options.find(o => o.value === value)?.label ?? value;

    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    return (
        <div className="form-group" style={{ margin: 0 }} ref={ref}>
            <label className="label">{label}</label>
            <div style={{ position: 'relative' }}>
                <button
                    type="button"
                    onClick={() => setOpen(v => !v)}
                    style={{
                        width: '100%', padding: '11px 14px',
                        border: `1.5px solid ${open ? 'var(--color-primary)' : 'var(--color-border)'}`,
                        borderRadius: 'var(--radius-lg)', fontFamily: 'var(--font)',
                        fontSize: '0.9375rem', color: 'var(--color-text)',
                        background: 'var(--color-surface)', cursor: 'pointer',
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        textAlign: 'left', transition: 'border-color .15s',
                    }}
                >
                    <span>{selectedLabel}</span>
                    <ChevronDown size={16} color="var(--color-text-3)"
                        style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .15s', flexShrink: 0 }} />
                </button>
                {open && (
                    <div style={{
                        position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0,
                        background: 'var(--color-surface)', border: '1.5px solid var(--color-border)',
                        borderRadius: 'var(--radius-lg)', zIndex: 999,
                        boxShadow: '0 8px 24px rgba(0,0,0,.12)', overflow: 'hidden',
                    }}>
                        {options.map(o => (
                            <button
                                key={o.value}
                                type="button"
                                onClick={() => { onChange(o.value); setOpen(false); }}
                                style={{
                                    width: '100%', padding: '10px 14px', border: 'none',
                                    background: o.value === value ? 'var(--color-primary-bg)' : 'transparent',
                                    color: o.value === value ? 'var(--color-primary)' : 'var(--color-text)',
                                    fontFamily: 'var(--font)', fontSize: '0.9375rem',
                                    fontWeight: o.value === value ? 700 : 400,
                                    cursor: 'pointer', textAlign: 'left',
                                    borderBottom: '1px solid var(--color-border-light)',
                                    display: 'block',
                                }}
                            >
                                {o.label}
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

// ─── EXERCISE TIMER ─────────────────────────────────────────────────────────

function ExerciseTimer({ onSave }: { onSave: (seconds: number) => void }) {
    const [running, setRunning] = useState(false);
    const [elapsed, setElapsed] = useState(0);
    const [manualInput, setManualInput] = useState('');

    useEffect(() => {
        if (!running) return;
        const id = setInterval(() => setElapsed(e => e + 1), 1000);
        return () => clearInterval(id);
    }, [running]);

    const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2,'0')}:${String(s % 60).padStart(2,'0')}`;

    return (
        <div style={{ background: 'var(--color-surface-2)', borderRadius: 'var(--radius-xl)', padding: 16, marginTop: 12 }}>
            <div className="timer-display" style={{ fontSize: '2.5rem', marginBottom: 12 }}>{fmt(elapsed)}</div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginBottom: 12 }}>
                <button className="btn btn-primary btn-sm" onClick={() => setRunning(r => !r)}>
                    {running ? 'Pause' : elapsed > 0 ? 'Resume' : <><Play size={13} /> Start</>}
                </button>
                {elapsed > 0 && (
                    <>
                        <button className="btn btn-secondary btn-sm" onClick={() => { setRunning(false); onSave(elapsed); }}>
                            <CheckCircle2 size={13} /> Save
                        </button>
                        <button className="btn btn-ghost btn-sm" onClick={() => { setRunning(false); setElapsed(0); }}>
                            <RotateCcw size={13} />
                        </button>
                    </>
                )}
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input className="input" placeholder="Manual (seconds)" value={manualInput}
                    onChange={e => setManualInput(e.target.value)} type="number"
                    style={{ flex: 1, padding: '8px 12px', fontSize: '0.875rem' }} />
                <button className="btn btn-ghost btn-sm" onClick={() => {
                    const v = parseInt(manualInput);
                    if (!isNaN(v) && v > 0) { onSave(v); setManualInput(''); }
                }}>Set</button>
            </div>
        </div>
    );
}

// ─── SET LOGGER ──────────────────────────────────────────────────────────────

function SetLogger({ logId, sets, trackingType, exerciseName, prevSets, target, onNotes, onSetsChange }: {
    target?: WorkoutPlanExercise;
    logId: string; sets: any[]; trackingType: string;
    exerciseName: string; prevSets: any[]; onNotes?: () => void;
    onSetsChange?: (sets: any[]) => void;
}) {
    const [localSets, setLocalSets] = useState(sets);
    const [saving, setSaving] = useState(false);
    const [showTimer, setShowTimer] = useState(false);

    // Keep the parent in sync so a collapsed exercise card still shows (and restores) its sets
    const onSetsChangeRef = useRef(onSetsChange);
    onSetsChangeRef.current = onSetsChange;
    const firstSync = useRef(true);
    useEffect(() => {
        if (firstSync.current) { firstSync.current = false; return; }
        onSetsChangeRef.current?.(localSets);
    }, [localSets]);

    const isTime = trackingType === 'time';

    const addSet = async () => {
        setSaving(true);
        try {
            const setNum = localSets.length + 1;
            const prev = prevSets[localSets.length];
            const newSet = await api.workouts.exerciseLogs.addSet(logId, {
                setNumber: setNum,
                weight: prev?.weight ?? target?.targetWeight ?? undefined,
                reps: prev?.reps ?? target?.targetReps ?? undefined,
                timeSeconds: prev?.timeSeconds ?? (isTime ? target?.targetTimeSeconds : undefined) ?? undefined,
                completed: false
            });
            setLocalSets(s => [...s, newSet]);
        } finally { setSaving(false); }
    };

    const updateSet = async (setId: string, field: string, value: any) => {
        setLocalSets(s => s.map(x => x.id === setId ? { ...x, [field]: value } : x));
        try { await api.workouts.setLogs.update(setId, { [field]: value }); } catch {}
    };

    const removeSet = async (setId: string) => {
        setLocalSets(s => s.filter(x => x.id !== setId));
        try { await api.workouts.setLogs.delete(setId); } catch {}
    };

    const saveTimer = async (seconds: number) => {
        const last = localSets[localSets.length - 1];
        if (last) { updateSet(last.id, 'timeSeconds', seconds); }
        setShowTimer(false);
    };

    return (
        <div>
            {target && targetText(target) && <div style={{ fontSize: '0.8125rem', fontWeight: 600, marginBottom: 8 }}>Plan: {targetText(target)}</div>}
            {prevSets.length > 0 && (
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-3)', marginBottom: 8, padding: '4px 8px', background: 'var(--color-surface-2)', borderRadius: 'var(--radius-md)' }}>
                    Last: {prevSets.slice(0,3).map(s => isTime ? `${s.timeSeconds}s` : `${s.weight}kg × ${s.reps}`).join(', ')}
                </div>
            )}

            {localSets.map((set, i) => (
                <div key={set.id} className="set-row">
                    <div className="set-num">{set.setNumber}</div>
                    {isTime ? (
                        <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8 }}>
                            <input className="set-input" style={{ flex: 1 }}
                                type="number" placeholder="Sec"
                                value={set.timeSeconds || ''}
                                onChange={e => updateSet(set.id, 'timeSeconds', parseInt(e.target.value) || null)} />
                            <span style={{ fontSize: '0.75rem', color: 'var(--color-text-3)' }}>sec</span>
                        </div>
                    ) : (
                        <>
                            {trackingType !== 'reps_only' && (
                                <>
                                    <input className="set-input" type="number" placeholder="kg"
                                        value={set.weight || ''}
                                        onChange={e => updateSet(set.id, 'weight', parseFloat(e.target.value) || null)} />
                                    <span style={{ fontSize: '0.75rem', color: 'var(--color-text-3)' }}>×</span>
                                </>
                            )}
                            <input className="set-input" type="number" placeholder="reps"
                                value={set.reps || ''}
                                onChange={e => updateSet(set.id, 'reps', parseInt(e.target.value) || null)} />
                        </>
                    )}
                    <button className="btn btn-ghost btn-icon" style={{ padding: 4 }}
                        onClick={() => updateSet(set.id, 'completed', !set.completed)}>
                        <CheckCircle2 size={18} color={set.completed ? 'var(--color-primary)' : 'var(--color-border)'} />
                    </button>
                    <button className="btn btn-ghost btn-icon" style={{ padding: 4 }}
                        onClick={() => removeSet(set.id)}>
                        <Trash2 size={14} color="var(--color-text-3)" />
                    </button>
                </div>
            ))}

            <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
                {onNotes && (
                    <button className="btn btn-secondary btn-sm" onClick={onNotes}>
                        Notes
                    </button>
                )}
                <div style={{ flex: 1 }} />
                {isTime && (
                    <button className="btn btn-ghost btn-sm" onClick={() => setShowTimer(v => !v)}>
                        <Timer size={13} /> Timer
                    </button>
                )}
                <button className="btn btn-secondary btn-sm" onClick={addSet} disabled={saving}>
                    <Plus size={13} /> Add Set
                </button>
            </div>

            {showTimer && <ExerciseTimer onSave={saveTimer} />}
        </div>
    );
}

// ─── EXPANDABLE EXERCISE CARD ────────────────────────────────────────────────

function summarizeSets(sets: any[], trackingType: string): string {
    if (!sets || sets.length === 0) return 'No sets yet';
    const parts = [`${sets.length} set${sets.length === 1 ? '' : 's'}`];
    if (trackingType === 'time') {
        const total = sets.reduce((a, s) => a + (Number(s.timeSeconds) || 0), 0);
        if (total) parts.push(`${total}s`);
    } else {
        const reps = sets.reduce((a, s) => a + (Number(s.reps) || 0), 0);
        if (reps) parts.push(`${reps} reps`);
        if (trackingType !== 'reps_only') {
            const top = sets.reduce((a, s) => Math.max(a, Number(s.weight) || 0), 0);
            if (top) parts.push(`top ${top} kg`);
        }
    }
    return parts.join(' · ');
}

function formatSet(set: any, trackingType: string): string {
    if (trackingType === 'time') return `${set.timeSeconds ?? 0} sec`;
    if (trackingType === 'reps_only') return `${set.reps ?? '–'} reps`;
    return `${set.weight ?? 0} kg × ${set.reps ?? '–'}`;
}

function ExerciseLogCard({ log, index, expanded, onToggle, onToggleComplete, children }: {
    log: any; index: number; expanded: boolean; onToggle: () => void;
    onToggleComplete?: () => void; children: React.ReactNode;
}) {
    const trackingType = log.exercise?.trackingType ?? 'reps_weight';
    return (
        <div style={{
            marginBottom: 10, borderRadius: 'var(--radius-xl)', background: 'var(--color-surface)',
            border: `1.5px solid ${expanded ? 'var(--color-primary)' : 'var(--color-border-light)'}`,
            boxShadow: expanded ? 'var(--shadow-md)' : 'none', transition: 'border-color .15s, box-shadow .15s',
        }}>
            <div role="button" aria-expanded={expanded} onClick={onToggle}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 12px 12px 14px', cursor: 'pointer' }}>
                <div className="set-num" style={log.completed ? { background: 'var(--color-primary)', color: '#fff' } : undefined}>
                    {index + 1}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.9375rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: log.completed && !expanded ? 'var(--color-text-3)' : undefined }}>
                        {log.exercise?.name}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-3)' }}>
                        {getMajorGroup(log.exercise?.primaryMuscle ?? '')} · {summarizeSets(log.sets ?? [], trackingType)}
                    </div>
                </div>
                {onToggleComplete ? (
                    <button className="btn btn-ghost btn-icon" style={{ padding: 4 }} aria-label={log.completed ? 'Mark exercise not done' : 'Mark exercise done'}
                        onClick={e => { e.stopPropagation(); onToggleComplete(); }}>
                        <CheckCircle2 size={20} color={log.completed ? 'var(--color-primary)' : 'var(--color-border)'} />
                    </button>
                ) : log.completed ? (
                    <CheckCircle2 size={18} color="var(--color-primary)" />
                ) : null}
                <ChevronDown size={16} color="var(--color-text-3)" style={{ flexShrink: 0, transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }} />
            </div>
            {expanded && <div style={{ padding: '0 14px 14px' }}>{children}</div>}
        </div>
    );
}

const EMPTY_NEW_EXERCISE = {
    name: '',
    category: 'Strength',
    trackingType: 'reps_weight' as Exercise['trackingType'],
    equipment: 'Bodyweight',
    primaryMuscle: 'Chest',
    demoVideoUrl: '',
};

function ExercisePickerModal({ exercises, existingIds, onPick, onCreated, onClose }: {
    exercises: Exercise[]; existingIds: string[];
    onPick: (ex: Exercise) => Promise<void>; onCreated: (ex: Exercise) => void; onClose: () => void;
}) {
    const [q, setQ] = useState('');
    const [busyId, setBusyId] = useState<string | null>(null);
    const [showNew, setShowNew] = useState(false);
    const [newEx, setNewEx] = useState(EMPTY_NEW_EXERCISE);
    const [creating, setCreating] = useState(false);
    const [createError, setCreateError] = useState('');

    const openCreate = () => {
        setNewEx({ ...EMPTY_NEW_EXERCISE, name: q.trim() });
        setCreateError('');
        setShowNew(true);
    };

    const createAndAdd = async () => {
        if (!newEx.name.trim() || creating) return;
        setCreating(true);
        setCreateError('');
        try {
            const created: Exercise = await api.exercises.create({
                name: newEx.name.trim(),
                category: newEx.category,
                trackingType: newEx.trackingType,
                equipment: newEx.equipment,
                primaryMuscle: newEx.primaryMuscle,
                secondaryMuscles: [],
                bodyPartFocus: newEx.primaryMuscle,
                demoVideoUrl: newEx.demoVideoUrl.trim() || null,
                isSystem: false,
            });
            onCreated(created);
            await onPick(created);
        } catch {
            setCreateError("Couldn't create the exercise. Please try again.");
        } finally { setCreating(false); }
    };
    const needle = q.trim().toLowerCase();
    const list = exercises.filter(e => !needle
        || e.name.toLowerCase().includes(needle)
        || (e.primaryMuscle ?? '').toLowerCase().includes(needle)
        || getMajorGroup(e.primaryMuscle ?? '').toLowerCase().includes(needle));

    return (
        <div className="modal-overlay" onClick={onClose} style={{ alignItems: 'flex-end' }}>
            <div className="modal-sheet" onClick={e => e.stopPropagation()} style={{ maxHeight: '85dvh', display: 'flex', flexDirection: 'column' }}>
                <div className="modal-handle" />
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                    <h2 style={{ fontSize: '1rem' }}>Add Exercise</h2>
                    <button className="btn btn-ghost btn-icon" onClick={onClose}><X size={18} /></button>
                </div>
                {!showNew && (
                    <div style={{ position: 'relative', marginBottom: 10 }}>
                        <Search size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-3)' }} />
                        <input className="input" placeholder="Search exercises..." value={q}
                            onChange={e => setQ(e.target.value)} style={{ paddingLeft: 36 }} />
                    </div>
                )}
                <div style={{ overflowY: 'auto', flex: 1 }}>
                    {showNew ? (
                        <div style={{
                            background: 'var(--color-primary-bg)', borderRadius: 'var(--radius-xl)',
                            padding: '14px', marginBottom: 10,
                            border: '1.5px solid var(--color-primary)', display: 'flex', flexDirection: 'column', gap: 12
                        }}>
                            <div style={{ fontWeight: 700, fontSize: '0.8125rem', color: 'var(--color-primary)' }}>Create new exercise</div>
                            <input className="input" placeholder="Exercise name" value={newEx.name}
                                onChange={e => setNewEx(n => ({ ...n, name: e.target.value }))}
                                onKeyDown={e => e.key === 'Enter' && createAndAdd()} autoFocus />
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                                <CustomSelect label="Category" value={newEx.category}
                                    options={['Strength','Cardio','Flexibility','Balance','Sports','Other'].map(c => ({ value: c, label: c }))}
                                    onChange={v => setNewEx(n => ({ ...n, category: v }))} />
                                <CustomSelect label="Muscle Target" value={newEx.primaryMuscle}
                                    options={['Chest','Back','Shoulders','Biceps','Triceps','Core','Quads','Hamstrings','Glutes','Calves','Full Body'].map(m => ({ value: m, label: m }))}
                                    onChange={v => setNewEx(n => ({ ...n, primaryMuscle: v }))} />
                                <CustomSelect label="Tracking" value={newEx.trackingType}
                                    options={[
                                        { value: 'reps_weight', label: 'Reps + Weight' },
                                        { value: 'reps_only',   label: 'Reps only' },
                                        { value: 'time',        label: 'Time' },
                                        { value: 'distance',    label: 'Distance' },
                                    ]}
                                    onChange={v => setNewEx(n => ({ ...n, trackingType: v as Exercise['trackingType'] }))} />
                                <CustomSelect label="Equipment" value={newEx.equipment}
                                    options={['Bodyweight','Barbell','Dumbbell','Machine','Cable','Resistance Band','Kettlebell','Other'].map(eq => ({ value: eq, label: eq }))}
                                    onChange={v => setNewEx(n => ({ ...n, equipment: v }))} />
                            </div>

                            <div style={{ position: 'relative' }}>
                                <Link size={14} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-3)', pointerEvents: 'none' }} />
                                <input className="input" placeholder="Demo video URL (optional)" value={newEx.demoVideoUrl}
                                    onChange={e => setNewEx(n => ({ ...n, demoVideoUrl: e.target.value }))}
                                    style={{ paddingLeft: 34 }} />
                            </div>

                            {createError && <div style={{ fontSize: '0.8rem', color: 'var(--color-danger)' }}>{createError}</div>}

                            <div style={{ display: 'flex', gap: 8 }}>
                                <button className="btn btn-ghost btn-sm" onClick={() => setShowNew(false)} disabled={creating}>Cancel</button>
                                <button className="btn btn-primary btn-sm" style={{ flex: 1, justifyContent: 'center' }}
                                    onClick={createAndAdd} disabled={creating || !newEx.name.trim()}>
                                    {creating ? 'Adding...' : 'Create & add to workout'}
                                </button>
                            </div>
                        </div>
                    ) : (
                        <button className="btn btn-secondary" style={{ width: '100%', justifyContent: 'center', marginBottom: 6 }}
                            onClick={openCreate}>
                            <Plus size={15} /> {q.trim() ? `Create "${q.trim()}"` : 'Create new exercise'}
                        </button>
                    )}
                    {!showNew && list.length === 0 && (
                        <div style={{ textAlign: 'center', padding: '20px 0', color: 'var(--color-text-3)', fontSize: '0.875rem' }}>
                            No exercises match "{q.trim()}". Create it above.
                        </div>
                    )}
                    {!showNew && list.map(ex => (
                        <button key={ex.id} disabled={busyId !== null}
                            onClick={async () => { setBusyId(ex.id); try { await onPick(ex); } finally { setBusyId(null); } }}
                            style={{ display: 'flex', width: '100%', alignItems: 'center', gap: 10, padding: '10px 2px', background: 'none', border: 'none', borderBottom: '1px solid var(--color-border-light)', textAlign: 'left', cursor: 'pointer', font: 'inherit', color: 'inherit' }}>
                            <div className="exercise-icon" style={{ width: 36, height: 36, borderRadius: 10 }}><Dumbbell size={16} /></div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{ex.name}</div>
                                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-3)' }}>
                                    {getMajorGroup(ex.primaryMuscle ?? '')}{existingIds.includes(ex.id) ? ' · already in this workout' : ''}
                                </div>
                            </div>
                            {busyId === ex.id
                                ? <span style={{ fontSize: '0.75rem', color: 'var(--color-text-3)' }}>Adding…</span>
                                : <Plus size={18} color="var(--color-primary)" />}
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
}

// ─── EXERCISE DETAIL MODAL ───────────────────────────────────────────────────

function ExerciseDetailModal({ exercise, onClose }: { exercise: Exercise; onClose: () => void }) {
    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-sheet" onClick={e => e.stopPropagation()}>
                <div className="modal-handle" />
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 16 }}>
                    <div>
                        <h2>{exercise.name}</h2>
                        <span className="badge badge-green" style={{ marginTop: 4 }}>{exercise.category}</span>
                    </div>
                    <button className="btn btn-ghost btn-icon" onClick={onClose}><X size={18} /></button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                        <div className="stat-box">
                            <span className="stat-label">Primary</span>
                            <span style={{ fontSize: '0.875rem', fontWeight: 600 }}>{exercise.primaryMuscle}</span>
                        </div>
                        <div className="stat-box">
                            <span className="stat-label">Equipment</span>
                            <span style={{ fontSize: '0.875rem', fontWeight: 600 }}>{exercise.equipment}</span>
                        </div>
                    </div>

                    {exercise.secondaryMuscles.length > 0 && (
                        <div>
                            <div className="label">Secondary Muscles</div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                {exercise.secondaryMuscles.map(m => (
                                    <span key={m} className="badge badge-gray">{m}</span>
                                ))}
                            </div>
                        </div>
                    )}

                    {exercise.instructions && (
                        <div>
                            <div className="label">Instructions</div>
                            <p style={{ fontSize: '0.9rem', color: 'var(--color-text-2)', lineHeight: 1.6 }}>{exercise.instructions}</p>
                        </div>
                    )}

                    {exercise.safetyNotes && (
                        <div style={{ padding: 12, background: '#fef3c7', borderRadius: 'var(--radius-lg)', border: '1px solid #fde68a' }}>
                            <div style={{ fontSize: '0.8125rem', fontWeight: 700, color: '#92400e', marginBottom: 4 }}>Safety</div>
                            <p style={{ fontSize: '0.8125rem', color: '#92400e' }}>{exercise.safetyNotes}</p>
                        </div>
                    )}

                    {exercise.demoVideoUrl && (
                        <a href={exercise.demoVideoUrl} target="_blank" rel="noopener noreferrer"
                            className="btn btn-secondary w-full" style={{ justifyContent: 'center' }}>
                            <ExternalLink size={15} /> Watch Demo Video
                        </a>
                    )}

                    {exercise.sourceUrl && exercise.sourceUrl !== exercise.demoVideoUrl && (
                        <a href={exercise.sourceUrl} target="_blank" rel="noopener noreferrer"
                            className="btn btn-ghost w-full" style={{ justifyContent: 'center', fontSize: '0.8125rem' }}>
                            <ExternalLink size={14} /> View Source
                        </a>
                    )}
                </div>
            </div>
        </div>
    );
}

// ─── WORKOUT PLAN BUILDER ─────────────────────────────────────────────────────

/** `forClients`: opened from a trainer's Plans, where the weekdays are chosen later. */
export function WorkoutPlanBuilder({ onClose, onSaved, editing, forClients }: { onClose: () => void; onSaved: () => void; editing?: WorkoutPlan; forClients?: boolean }) {
    const [exercises, setExercises] = useState<Exercise[]>([]);
    const [selected, setSelected] = useState<{ exercise: Exercise; targetSets: number; targetReps: number; targetWeight: number; targetTimeSeconds: number; restSeconds: number }[]>([]);
    const [name, setName] = useState(editing?.name ?? '');
    const [date, setDate] = useState(editing?.date ?? format(new Date(), 'yyyy-MM-dd'));
    const [isTemplate, setIsTemplate] = useState(editing?.isTemplate ?? !!forClients);
    const [search, setSearch] = useState('');
    const [saving, setSaving] = useState(false);
    const [step, setStep] = useState<'info' | 'exercises'>('info');
    const [showNewEx, setShowNewEx] = useState(false);
    const [newEx, setNewEx] = useState({
        name: '',
        category: 'Strength',
        trackingType: 'reps_weight' as Exercise['trackingType'],
        equipment: 'Bodyweight',
        primaryMuscle: 'Chest',
        demoVideoUrl: '',
    });
    const [creatingEx, setCreatingEx] = useState(false);
    const [muscleFilter, setMuscleFilter] = useState('');

    useEffect(() => {
        api.exercises.list().then(exList => {
            setExercises(exList);
            if (editing?.exercises?.length) {
                setSelected(editing.exercises.map((pe: any) => ({
                    exercise: pe.exercise,
                    targetSets: pe.targetSets ?? 3,
                    targetReps: pe.targetReps ?? 10,
                    targetWeight: pe.targetWeight ?? 0,
                    targetTimeSeconds: pe.targetTimeSeconds ?? 0,
                    restSeconds: pe.restSeconds ?? 90,
                })));
            }
        }).catch(() => {});
    }, []);

    const filtered = exercises.filter(e =>
        (e.name.toLowerCase().includes(search.toLowerCase()) ||
         e.category.toLowerCase().includes(search.toLowerCase()) ||
         (e.primaryMuscle ?? '').toLowerCase().includes(search.toLowerCase())) &&
        (!muscleFilter || getMajorGroup(e.primaryMuscle ?? '') === muscleFilter)
    );
    const grouped = filtered.reduce<Record<string, Exercise[]>>((acc, ex) => {
        const key = getMajorGroup(ex.primaryMuscle ?? '');
        if (!acc[key]) acc[key] = [];
        acc[key].push(ex);
        return acc;
    }, {});

    const addExercise = (ex: Exercise) => {
        if (selected.find(s => s.exercise.id === ex.id)) return;
        setSelected(s => [...s, {
            exercise: ex,
            targetSets: ex.trackingType === 'time' ? 1 : 3,
            targetReps: ex.trackingType === 'time' ? 0 : 10,
            targetWeight: 0,
            targetTimeSeconds: ex.trackingType === 'time' ? 60 : 0,
            restSeconds: 90
        }]);
    };

    const remove = (id: string) => setSelected(s => s.filter(x => x.exercise.id !== id));

    const createAndAdd = async () => {
        if (!newEx.name.trim()) return;
        setCreatingEx(true);
        try {
            const created: Exercise = await api.exercises.create({
                name: newEx.name.trim(),
                category: newEx.category,
                trackingType: newEx.trackingType,
                equipment: newEx.equipment,
                primaryMuscle: newEx.primaryMuscle,
                secondaryMuscles: [],
                bodyPartFocus: newEx.primaryMuscle,
                demoVideoUrl: newEx.demoVideoUrl.trim() || null,
                isSystem: false,
            });
            setExercises(prev => [...prev, created]);
            addExercise(created);
            setShowNewEx(false);
            setNewEx({ name: '', category: 'Strength', trackingType: 'reps_weight', equipment: 'Bodyweight', primaryMuscle: 'Chest', demoVideoUrl: '' });
            setSearch('');
        } catch {} finally { setCreatingEx(false); }
    };

    const save = async () => {
        if (!name.trim()) return;
        setSaving(true);
        try {
            const payload = {
                name,
                date: isTemplate ? null : date,
                isTemplate,
                exercises: selected.map(s => ({
                    exerciseId: s.exercise.id,
                    targetSets: s.targetSets,
                    targetReps: s.targetReps,
                    targetWeight: s.targetWeight || null,
                    targetTimeSeconds: s.targetTimeSeconds || null,
                    restSeconds: s.restSeconds
                }))
            };
            if (editing) {
                await api.workouts.plans.update(editing.id, payload);
            } else {
                await api.workouts.plans.create(payload);
            }
            onSaved();
            onClose();
        } finally { setSaving(false); }
    };

    return (
        <div className="modal-overlay" style={{ alignItems: 'flex-start', overflowY: 'auto' }}>
            <div className="modal-sheet" style={{ maxHeight: 'none', borderRadius: 0, minHeight: '100%', flexShrink: 0 }} onClick={e => e.stopPropagation()}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
                    <h2>{editing ? 'Edit Plan' : 'New Workout Plan'}</h2>
                    <button className="btn btn-ghost btn-icon" onClick={onClose}><X size={18} /></button>
                </div>

                {step === 'info' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                        <div className="form-group">
                            <label className="label">Plan Name</label>
                            <input className="input" placeholder="e.g. Push Day, Leg Day" value={name} onChange={e => setName(e.target.value)} />
                        </div>
                        {!forClients && <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                            <input type="checkbox" id="tmpl" checked={isTemplate} onChange={e => setIsTemplate(e.target.checked)} style={{ width: 16, height: 16 }} />
                            <label htmlFor="tmpl" style={{ fontSize: '0.9rem', fontWeight: 600 }}>Save as template (reusable)</label>
                        </div>}
                        {!isTemplate && !forClients && (
                            <div className="form-group">
                                <label className="label">Workout Date</label>
                                <DatePicker value={date} onChange={v => v && setDate(v)} />
                            </div>
                        )}
                        <button className="btn btn-primary w-full" style={{ justifyContent: 'center', marginTop: 8 }}
                            onClick={() => setStep('exercises')} disabled={!name.trim()}>
                            Choose Exercises →
                        </button>
                    </div>
                ) : (
                    <div>
                        {selected.length > 0 && (
                            <div style={{ marginBottom: 14 }}>
                                <div className="section-title">Selected ({selected.length})</div>
                                {selected.map(s => (
                                    <div key={s.exercise.id} style={{
                                        display: 'flex', alignItems: 'center', gap: 10,
                                        padding: '8px 10px', borderRadius: 'var(--radius-lg)',
                                        background: 'var(--color-primary-bg)', marginBottom: 6
                                    }}>
                                        <span style={{ flex: 1, fontSize: '0.875rem', fontWeight: 600 }}>{s.exercise.name}</span>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                            {s.exercise.trackingType === 'time' ? (
                                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                                                    <span style={{ fontSize: '0.625rem', fontWeight: 700, color: 'var(--color-text-3)', textTransform: 'uppercase' }}>sec</span>
                                                    <input className="set-input" type="number"
                                                        value={s.targetTimeSeconds || ''} style={{ width: 60, padding: '6px 2px' }}
                                                        onChange={e => setSelected(prev => prev.map(x => x.exercise.id === s.exercise.id ? { ...x, targetTimeSeconds: parseInt(e.target.value) || 0 } : x))} />
                                                </div>
                                            ) : (
                                                <>
                                                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                                                        <span style={{ fontSize: '0.625rem', fontWeight: 700, color: 'var(--color-text-3)', textTransform: 'uppercase' }}>sets</span>
                                                        <input className="set-input" type="number"
                                                            value={s.targetSets || ''} style={{ width: 52, padding: '6px 2px' }}
                                                            onChange={e => setSelected(prev => prev.map(x => x.exercise.id === s.exercise.id ? { ...x, targetSets: parseInt(e.target.value) || 0 } : x))} />
                                                    </div>
                                                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                                                        <span style={{ fontSize: '0.625rem', fontWeight: 700, color: 'var(--color-text-3)', textTransform: 'uppercase' }}>reps</span>
                                                        <input className="set-input" type="number"
                                                            value={s.targetReps || ''} style={{ width: 52, padding: '6px 2px' }}
                                                            onChange={e => setSelected(prev => prev.map(x => x.exercise.id === s.exercise.id ? { ...x, targetReps: parseInt(e.target.value) || 0 } : x))} />
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                        <button className="btn btn-ghost btn-icon" onClick={() => remove(s.exercise.id)}>
                                            <X size={14} />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}

                        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                            <div style={{ position: 'relative', flex: 1 }}>
                                <Search size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-3)' }} />
                                <input className="input" placeholder="Search exercises..." value={search}
                                    onChange={e => { setSearch(e.target.value); setShowNewEx(false); }} style={{ paddingLeft: 36 }} />
                            </div>
                            <button className="btn btn-secondary btn-sm" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                                onClick={() => { setShowNewEx(v => !v); setNewEx(n => ({ ...n, name: search })); }}>
                                <Plus size={14} /> New
                            </button>
                        </div>

                        {showNewEx && (
                            <div style={{
                                background: 'var(--color-primary-bg)', borderRadius: 'var(--radius-xl)',
                                padding: '14px', marginBottom: 10,
                                border: '1.5px solid var(--color-primary)', display: 'flex', flexDirection: 'column', gap: 12
                            }}>
                                <div style={{ fontWeight: 700, fontSize: '0.8125rem', color: 'var(--color-primary)' }}>Create new exercise</div>
                                <input className="input" placeholder="Exercise name" value={newEx.name}
                                    onChange={e => setNewEx(n => ({ ...n, name: e.target.value }))}
                                    onKeyDown={e => e.key === 'Enter' && createAndAdd()} autoFocus />
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                                    <CustomSelect label="Category" value={newEx.category}
                                        options={['Strength','Cardio','Flexibility','Balance','Sports','Other'].map(c => ({ value: c, label: c }))}
                                        onChange={v => setNewEx(n => ({ ...n, category: v }))} />
                                    <CustomSelect label="Muscle Target" value={newEx.primaryMuscle}
                                        options={['Chest','Back','Shoulders','Biceps','Triceps','Core','Quads','Hamstrings','Glutes','Calves','Full Body'].map(m => ({ value: m, label: m }))}
                                        onChange={v => setNewEx(n => ({ ...n, primaryMuscle: v }))} />
                                    <CustomSelect label="Tracking" value={newEx.trackingType}
                                        options={[
                                            { value: 'reps_weight', label: 'Reps + Weight' },
                                            { value: 'reps_only',   label: 'Reps only' },
                                            { value: 'time',        label: 'Time' },
                                            { value: 'distance',    label: 'Distance' },
                                        ]}
                                        onChange={v => setNewEx(n => ({ ...n, trackingType: v as Exercise['trackingType'] }))} />
                                    <CustomSelect label="Equipment" value={newEx.equipment}
                                        options={['Bodyweight','Barbell','Dumbbell','Machine','Cable','Resistance Band','Kettlebell','Other'].map(eq => ({ value: eq, label: eq }))}
                                        onChange={v => setNewEx(n => ({ ...n, equipment: v }))} />
                                </div>

                                <div style={{ position: 'relative' }}>
                                    <Link size={14} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-3)', pointerEvents: 'none' }} />
                                    <input className="input" placeholder="Demo video URL (optional)" value={newEx.demoVideoUrl}
                                        onChange={e => setNewEx(n => ({ ...n, demoVideoUrl: e.target.value }))}
                                        style={{ paddingLeft: 34 }} />
                                </div>

                                <div style={{ display: 'flex', gap: 8 }}>
                                    <button className="btn btn-ghost btn-sm" onClick={() => setShowNewEx(false)}>Cancel</button>
                                    <button className="btn btn-primary btn-sm" style={{ flex: 1, justifyContent: 'center' }}
                                        onClick={createAndAdd} disabled={creatingEx || !newEx.name.trim()}>
                                        {creatingEx ? 'Adding...' : 'Add to plan'}
                                    </button>
                                </div>
                            </div>
                        )}

                        {/* Muscle group filter dropdown */}
                        <div style={{ marginBottom: 10 }}>
                            <CustomSelect
                                label=""
                                value={muscleFilter}
                                options={[
                                    { value: '', label: 'All muscle groups' },
                                    ...MAJOR_GROUPS.map(g => ({ value: g, label: g }))
                                ]}
                                onChange={v => setMuscleFilter(v)}
                            />
                        </div>

                        {/* Action buttons */}
                        <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
                            <button className="btn btn-ghost btn-sm" onClick={() => setStep('info')}>← Back</button>
                            <button className="btn btn-primary btn-sm" style={{ flex: 1, justifyContent: 'center' }}
                                onClick={save} disabled={saving || selected.length === 0}>
                                {saving ? 'Saving...' : editing ? 'Save Changes' : 'Save Plan'}
                            </button>
                        </div>

                        {/* Grouped exercise list */}
                        {filtered.length === 0 && !showNewEx ? (
                            <div style={{ textAlign: 'center', padding: '20px 0', color: 'var(--color-text-3)', fontSize: '0.875rem' }}>
                                No exercises found.{' '}
                                <button style={{ color: 'var(--color-primary)', fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer' }}
                                    onClick={() => { setShowNewEx(true); setNewEx(n => ({ ...n, name: search })); }}>
                                    Create "{search}"
                                </button>
                            </div>
                        ) : (
                            MAJOR_GROUPS.filter(g => grouped[g]?.length).map(group => (
                                <div key={group} style={{ marginBottom: 10 }}>
                                    <div style={{
                                        fontSize: '0.6875rem', fontWeight: 800, color: 'var(--color-primary)',
                                        textTransform: 'uppercase', letterSpacing: '.07em',
                                        padding: '3px 2px 3px', marginBottom: 3,
                                        borderBottom: '1.5px solid var(--color-primary-bg)',
                                    }}>{group}</div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                        {(grouped[group] ?? []).map(ex => {
                                            const isAdded = selected.some(s => s.exercise.id === ex.id);
                                            return (
                                                <div key={ex.id} onClick={() => addExercise(ex)}
                                                    style={{
                                                        display: 'flex', alignItems: 'center', gap: 10,
                                                        padding: '7px 10px', borderRadius: 'var(--radius-lg)',
                                                        background: isAdded ? 'var(--color-primary-bg)' : 'var(--color-surface-2)',
                                                        cursor: 'pointer', transition: 'background .12s',
                                                        border: isAdded ? '1px solid var(--color-primary)' : '1px solid transparent',
                                                    }}>
                                                    <div style={{ flex: 1, minWidth: 0 }}>
                                                        <div style={{ fontWeight: 600, fontSize: '0.8125rem', color: isAdded ? 'var(--color-primary)' : 'var(--color-text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{ex.name}</div>
                                                        <div style={{ fontSize: '0.6875rem', color: 'var(--color-text-3)' }}>{ex.equipment}</div>
                                                    </div>
                                                    {isAdded
                                                        ? <CheckCircle2 size={16} color="var(--color-primary)" strokeWidth={2.5} />
                                                        : <Plus size={15} color="var(--color-text-3)" />}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))
                        )}

                    </div>
                )}
            </div>
        </div>
    );
}

// ─── EXERCISE NOTES MODAL ────────────────────────────────────────────────────

function ExerciseNotesModal({ exerciseId, exerciseName, onClose }: {
    exerciseId: string; exerciseName: string; onClose: () => void;
}) {
    const [notes, setNotes] = useState<any[]>([]);
    const [newNote, setNewNote] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const today = format(new Date(), 'yyyy-MM-dd');

    useEffect(() => {
        if (!exerciseId) return;
        api.exercises.notes.list(exerciseId).then(setNotes).catch(() => {});
    }, [exerciseId]);

    const addNote = async () => {
        if (!newNote.trim() || !exerciseId) return;
        setSaving(true);
        setError('');
        try {
            const created = await api.exercises.notes.create(exerciseId, { note: newNote.trim(), date: today });
            setNotes(prev => [created, ...prev]);
            setNewNote('');
        } catch (e: any) {
            setError(e.message || 'Failed to save note');
        } finally { setSaving(false); }
    };

    const deleteNote = async (noteId: string) => {
        await api.exercises.notes.delete(exerciseId, noteId);
        setNotes(prev => prev.filter(n => n.id !== noteId));
    };

    return (
        <div className="modal-overlay" onClick={onClose} style={{ alignItems: 'flex-end' }}>
            <div className="modal-sheet" onClick={e => e.stopPropagation()} style={{ maxHeight: '80dvh', display: 'flex', flexDirection: 'column' }}>
                <div className="modal-handle" />
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
                    <div>
                        <h2 style={{ fontSize: '1rem', marginBottom: 2 }}>Notes</h2>
                        <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-3)' }}>{exerciseName}</div>
                    </div>
                    <button className="btn btn-ghost btn-icon" onClick={onClose}><X size={18} /></button>
                </div>

                {/* Add note input */}
                <div style={{ display: 'flex', gap: 8, marginBottom: error ? 8 : 16 }}>
                    <textarea
                        className="input"
                        placeholder="Add a note..."
                        value={newNote}
                        onChange={e => setNewNote(e.target.value)}
                        rows={2}
                        style={{ flex: 1, resize: 'none', fontSize: '0.9rem', padding: '10px 12px' }}
                        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addNote(); } }}
                    />
                    <button className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-end' }}
                        onClick={addNote} disabled={saving || !newNote.trim()}>
                        {saving ? '...' : <Plus size={14} />}
                    </button>
                </div>
                {error && <div style={{ fontSize: '0.8rem', color: '#ef4444', marginBottom: 12 }}>{error}</div>}

                {/* Notes list */}
                <div style={{ overflowY: 'auto', flex: 1 }}>
                    {notes.length === 0 ? (
                        <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--color-text-3)', fontSize: '0.875rem' }}>
                            No notes yet. Add your first note above.
                        </div>
                    ) : (
                        notes.map(n => (
                            <div key={n.id} style={{ marginBottom: 10, padding: '10px 12px', background: 'var(--color-surface-2)', borderRadius: 'var(--radius-lg)', position: 'relative' }}>
                                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-3)', marginBottom: 4 }}>{n.date}</div>
                                <div style={{ fontSize: '0.9rem', color: 'var(--color-text)', lineHeight: 1.5, paddingRight: 28 }}>{n.note}</div>
                                <button className="btn btn-ghost btn-icon" style={{ position: 'absolute', top: 8, right: 8, padding: 4 }}
                                    onClick={() => deleteNote(n.id)}>
                                    <Trash2 size={13} color="var(--color-text-3)" />
                                </button>
                            </div>
                        ))
                    )}
                </div>
            </div>
        </div>
    );
}

// ─── WORKOUT SESSION RUNNER ───────────────────────────────────────────────────

function SessionRunner({ session, onClose, onComplete }: {
    session: WorkoutSession; onClose: () => void; onComplete: () => void;
}) {
    const [current, setCurrent] = useState(session);
    const [prevSetsMap, setPrevSetsMap] = useState<Record<string, any[]>>({});
    const [notesModal, setNotesModal] = useState<{ exerciseId: string; exerciseName: string } | null>(null);

    useEffect(() => {
        // Load previous sets for each exercise
        const load = async () => {
            const map: Record<string, any[]> = {};
            for (const log of current.exerciseLogs) {
                try {
                    const history = await api.workouts.history(log.exerciseId);
                    if (history.length > 0) map[log.exerciseId] = history[0].sets || [];
                } catch {}
            }
            setPrevSetsMap(map);
        };
        load();
    }, []);

    const addExercise = async (exerciseId: string) => {
        try {
            const log = await api.workouts.sessions.addLog(current.id, { exerciseId, orderIndex: current.exerciseLogs.length });
            setCurrent(s => ({ ...s, exerciseLogs: [...s.exerciseLogs, log] }));
        } catch {}
    };

    const completeSession = async () => {
        try {
            await api.workouts.sessions.complete(current.id);
            onComplete();
            onClose();
        } catch {}
    };

    return (
        <div className="modal-overlay" style={{ alignItems: 'flex-start', overflowY: 'auto' }}>
            <div style={{ background: 'var(--color-surface)', width: '100%', minHeight: '100%', padding: '20px 16px 40px', flexShrink: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
                    <button className="btn btn-ghost btn-icon" onClick={onClose}><X size={20} /></button>
                    <div style={{ flex: 1 }}>
                        <h2>{current.workoutPlan?.name || 'Workout'}</h2>
                        <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-3)' }}>{current.exerciseLogs.length} exercises{withTrainer(current)}</div>
                    </div>
                    <button className="btn btn-primary btn-sm" onClick={completeSession}>
                        <CheckCircle2 size={14} /> Finish
                    </button>
                </div>

                {current.exerciseLogs.map((log, i) => (
                    <div key={log.id} className="card card-compact" style={{ marginBottom: 12 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                            <div className="exercise-icon" style={{ width: 36, height: 36, borderRadius: 10 }}>
                                <Dumbbell size={16} />
                            </div>
                            <div style={{ flex: 1 }}>
                                <div style={{ fontWeight: 700 }}>{log.exercise.name}</div>
                                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-3)' }}>
                                    {log.exercise.trackingType === 'time' ? 'Time-based' : log.exercise.trackingType}
                                </div>
                            </div>
                            <button className="btn btn-ghost btn-icon" onClick={async () => {
                                await api.workouts.exerciseLogs.update(log.id, { completed: !log.completed });
                                setCurrent(s => ({ ...s, exerciseLogs: s.exerciseLogs.map(l => l.id === log.id ? { ...l, completed: !l.completed } : l) }));
                            }}>
                                <CheckCircle2 size={20} color={log.completed ? 'var(--color-primary)' : 'var(--color-border)'} />
                            </button>
                        </div>
                        <SetLogger
                            logId={log.id}
                            sets={log.sets}
                            trackingType={log.exercise.trackingType}
                            exerciseName={log.exercise.name}
                            prevSets={prevSetsMap[log.exerciseId] || []}
                            onNotes={() => setNotesModal({ exerciseId: log.exerciseId, exerciseName: log.exercise.name })}
                        />
                    </div>
                ))}
            </div>
            {notesModal && <ExerciseNotesModal exerciseId={notesModal.exerciseId} exerciseName={notesModal.exerciseName} onClose={() => setNotesModal(null)} />}
        </div>
    );
}

// ─── WORKOUT ANALYTICS ────────────────────────────────────────────────────────

// Grouped, searchable exercise chooser for the analytics progression chart.
function ProgressionExercisePicker({ exercises, sessions, selectedId, onPick, onClose }: {
    exercises: Exercise[];
    sessions: WorkoutSession[];
    selectedId: string;
    onPick: (id: string) => void;
    onClose: () => void;
}) {
    const [q, setQ] = useState('');
    const [group, setGroup] = useState('');

    // Exercises with logged sets, most recently trained first.
    const recentIds = (() => {
        const last = new Map<string, string>();
        for (const s of sessions) {
            for (const l of s.exerciseLogs ?? []) {
                if (!(l.sets?.length)) continue;
                const prev = last.get(l.exerciseId);
                if (!prev || s.date > prev) last.set(l.exerciseId, s.date);
            }
        }
        return [...last.entries()].sort((a, b) => b[1].localeCompare(a[1])).map(([id]) => id);
    })();
    const loggedSet = new Set(recentIds);

    const needle = q.trim().toLowerCase();
    const matches = exercises.filter(e =>
        (!group || getMajorGroup(e.primaryMuscle ?? '') === group) &&
        (!needle
            || e.name.toLowerCase().includes(needle)
            || (e.primaryMuscle ?? '').toLowerCase().includes(needle)
            || (e.category ?? '').toLowerCase().includes(needle)
            || getMajorGroup(e.primaryMuscle ?? '').toLowerCase().includes(needle)));

    const sections: { title: string; items: Exercise[] }[] = [];
    if (!needle && !group) {
        const byId = new Map(exercises.map(e => [e.id, e]));
        const recent = recentIds.slice(0, 6).map(id => byId.get(id)).filter(Boolean) as Exercise[];
        if (recent.length) sections.push({ title: 'Recently trained', items: recent });
    }
    for (const g of [...MAJOR_GROUPS, 'Other']) {
        const items = matches
            .filter(e => getMajorGroup(e.primaryMuscle ?? '') === g)
            .sort((a, b) => Number(loggedSet.has(b.id)) - Number(loggedSet.has(a.id)) || a.name.localeCompare(b.name));
        if (items.length) sections.push({ title: g, items });
    }
    const presentGroups = [...MAJOR_GROUPS, 'Other'].filter(g => exercises.some(e => getMajorGroup(e.primaryMuscle ?? '') === g));

    return (
        <div className="modal-overlay" onClick={onClose} style={{ alignItems: 'flex-end' }}>
            <div className="modal-sheet" onClick={e => e.stopPropagation()} style={{ height: '85dvh', maxHeight: '85dvh', display: 'flex', flexDirection: 'column' }}>
                <div className="modal-handle" />
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                    <h2 style={{ fontSize: '1rem' }}>Choose Exercise</h2>
                    <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
                </div>
                <div style={{ position: 'relative', marginBottom: 10 }}>
                    <Search size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-3)', pointerEvents: 'none' }} />
                    <input className="input" placeholder="Search exercises or muscles..." value={q}
                        onChange={e => setQ(e.target.value)} style={{ paddingLeft: 36, paddingRight: q ? 36 : undefined }} />
                    {q && (
                        <button onClick={() => setQ('')} aria-label="Clear search"
                            style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', padding: 4, cursor: 'pointer', color: 'var(--color-text-3)', display: 'flex' }}>
                            <X size={16} />
                        </button>
                    )}
                </div>
                <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 10, marginBottom: 4, flexShrink: 0, scrollbarWidth: 'none' }}>
                    {['', ...presentGroups].map(g => {
                        const active = group === g;
                        return (
                            <button key={g || 'all'} onClick={() => setGroup(g)}
                                style={{
                                    flexShrink: 0, padding: '6px 12px', borderRadius: 999, cursor: 'pointer',
                                    border: `1.5px solid ${active ? 'var(--color-primary)' : 'var(--color-border)'}`,
                                    background: active ? 'var(--color-primary-bg)' : 'var(--color-surface)',
                                    color: active ? 'var(--color-primary)' : 'var(--color-text-2, var(--color-text))',
                                    fontFamily: 'var(--font)', fontSize: '0.8125rem', fontWeight: active ? 700 : 500,
                                }}>
                                {g || 'All'}
                            </button>
                        );
                    })}
                </div>
                <div style={{ overflowY: 'auto', flex: 1, margin: '0 -4px', padding: '0 4px' }}>
                    {sections.length === 0 && (
                        <div style={{ textAlign: 'center', padding: '28px 0', color: 'var(--color-text-3)', fontSize: '0.875rem' }}>
                            No exercises match{q.trim() ? ` "${q.trim()}"` : ''}.
                        </div>
                    )}
                    {sections.map(sec => (
                        <div key={sec.title} style={{ marginBottom: 8 }}>
                            <div style={{
                                position: 'sticky', top: 0, zIndex: 1, background: 'var(--color-surface)',
                                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                padding: '8px 2px 6px', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '.04em',
                                textTransform: 'uppercase', color: 'var(--color-text-3)',
                                borderBottom: '1px solid var(--color-border-light)',
                            }}>
                                <span>{sec.title}</span>
                                <span style={{ fontWeight: 600 }}>{sec.items.length}</span>
                            </div>
                            {sec.items.map(ex => {
                                const active = ex.id === selectedId;
                                return (
                                    <button key={`${sec.title}-${ex.id}`} onClick={() => onPick(ex.id)}
                                        style={{
                                            display: 'flex', width: '100%', alignItems: 'center', gap: 10, padding: '10px 6px',
                                            background: active ? 'var(--color-primary-bg)' : 'none', border: 'none',
                                            borderBottom: '1px solid var(--color-border-light)', borderRadius: active ? 10 : 0,
                                            textAlign: 'left', cursor: 'pointer', font: 'inherit', color: 'inherit',
                                        }}>
                                        <div className="exercise-icon" style={{ width: 34, height: 34, borderRadius: 10, flexShrink: 0 }}><Dumbbell size={15} /></div>
                                        <div style={{ flex: 1, minWidth: 0 }}>
                                            <div style={{ fontWeight: active ? 700 : 600, fontSize: '0.9rem', color: active ? 'var(--color-primary)' : 'var(--color-text)' }}>{ex.name}</div>
                                            <div style={{ fontSize: '0.75rem', color: 'var(--color-text-3)' }}>
                                                {ex.primaryMuscle}{loggedSet.has(ex.id) ? ' · has history' : ''}
                                            </div>
                                        </div>
                                        {active && <CheckCircle2 size={18} color="var(--color-primary)" style={{ flexShrink: 0 }} />}
                                    </button>
                                );
                            })}
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

function WorkoutAnalytics({ sessions, exercises }: { sessions: WorkoutSession[]; exercises: Exercise[] }) {
    const [selectedExId, setSelectedExId] = useState<string>('');
    const [exHistory, setExHistory] = useState<any[]>([]);
    const [loadingEx, setLoadingEx] = useState(false);
    const [exPickerOpen, setExPickerOpen] = useState(false);

    useEffect(() => {
        if (!selectedExId) return;
        setLoadingEx(true);
        api.workouts.history(selectedExId).then(h => setExHistory(h)).catch(() => {}).finally(() => setLoadingEx(false));
    }, [selectedExId]);

    // Weekly volume: sessions per week
    const weeklyData = (() => {
        const map: Record<string, { week: string; sessions: number; sets: number }> = {};
        sessions.filter(s => s.status === 'completed').sort((a, b) => a.date.localeCompare(b.date)).forEach(s => {
            const w = format(startOfWeek(parseISO(s.date), { weekStartsOn: 1 }), 'MMM d');
            if (!map[w]) map[w] = { week: w, sessions: 0, sets: 0 };
            map[w].sessions++;
            map[w].sets += s.exerciseLogs.reduce((acc, l) => acc + (l.sets?.length ?? 0), 0);
        });
        return Object.values(map).slice(-8);
    })();

    // Per-exercise: max weight per session date
    const exProgressData = exHistory.map(log => {
        const maxWeight = Math.max(0, ...(log.sets ?? []).filter((s: any) => s.weight).map((s: any) => s.weight));
        const totalReps = (log.sets ?? []).reduce((acc: number, s: any) => acc + (s.reps ?? 0), 0);
        const totalSets = log.sets?.length ?? 0;
        return {
            date: log.workoutSession?.date ?? '',
            maxWeight: maxWeight || null,
            totalReps,
            totalSets,
        };
    }).filter(d => d.date).reverse();

    const selectedEx = exercises.find(e => e.id === selectedExId);
    const isWeightBased = selectedEx?.trackingType === 'reps_weight';
    const hasHistory = exProgressData.length > 0;

    // Best lifts
    const allCompleted = sessions.filter(s => s.status === 'completed');
    const totalSessions = allCompleted.length;
    const totalSets = allCompleted.reduce((acc, s) => acc + s.exerciseLogs.reduce((a, l) => a + (l.sets?.length ?? 0), 0), 0);
    const streak = (() => {
        const dates = [...new Set(allCompleted.map(s => s.date))].sort().reverse();
        let count = 0;
        let cur = new Date();
        for (const d of dates) {
            const diff = Math.floor((cur.getTime() - parseISO(d).getTime()) / 86400000);
            if (diff <= 1) { count++; cur = parseISO(d); } else break;
        }
        return count;
    })();

    return (
        <div>
            {/* Summary stats */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8, marginBottom: 20 }}>
                {[
                    { label: 'Total Sessions', value: totalSessions, color: 'var(--color-primary)' },
                    { label: 'Total Sets', value: totalSets, color: '#3b82f6' },
                    { label: 'Day Streak', value: streak, color: '#f59e0b' },
                ].map(s => (
                    <div key={s.label} className="stat-box">
                        <span className="stat-label">{s.label}</span>
                        <span className="stat-value" style={{ color: s.color }}>{s.value}</span>
                    </div>
                ))}
            </div>

            {/* Weekly volume */}
            {weeklyData.length > 0 ? (
                <div className="card" style={{ marginBottom: 16 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                        <BarChart2 size={16} color="var(--color-primary)" />
                        <span style={{ fontWeight: 700, fontSize: '0.9375rem' }}>Weekly Volume</span>
                    </div>
                    <ResponsiveContainer width="100%" height={140}>
                        <BarChart data={weeklyData} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-light)" vertical={false} />
                            <XAxis dataKey="week" tick={{ fontSize: 10, fill: 'var(--color-text-3)' }} />
                            <YAxis tick={{ fontSize: 10, fill: 'var(--color-text-3)' }} />
                            <Tooltip
                                contentStyle={{ fontSize: 12, borderRadius: 10, border: '1px solid var(--color-border-light)' }}
                                formatter={(v: any, name: any) => [v, name === 'sets' ? 'Sets' : 'Sessions']}
                            />
                            <Bar dataKey="sessions" fill="var(--color-primary)" radius={[4,4,0,0]} name="sessions" />
                            <Bar dataKey="sets" fill="#93c5fd" radius={[4,4,0,0]} name="sets" />
                        </BarChart>
                    </ResponsiveContainer>
                    <div style={{ display: 'flex', gap: 14, marginTop: 8, justifyContent: 'center' }}>
                        {[{ color: 'var(--color-primary)', label: 'Sessions' }, { color: '#93c5fd', label: 'Sets' }].map(l => (
                            <div key={l.label} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                <div style={{ width: 10, height: 10, borderRadius: 2, background: l.color }} />
                                <span style={{ fontSize: '0.75rem', color: 'var(--color-text-3)' }}>{l.label}</span>
                            </div>
                        ))}
                    </div>
                </div>
            ) : (
                <div className="card" style={{ marginBottom: 16, textAlign: 'center', padding: '24px 16px' }}>
                    <BarChart2 size={28} color="var(--color-border)" style={{ margin: '0 auto 8px' }} />
                    <p style={{ fontSize: '0.875rem', color: 'var(--color-text-3)' }}>Complete workouts to see weekly volume.</p>
                </div>
            )}

            {/* Exercise progression */}
            <div className="card" style={{ marginBottom: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
                    <TrendingUp size={16} color="#3b82f6" />
                    <span style={{ fontWeight: 700, fontSize: '0.9375rem' }}>Exercise Progression</span>
                </div>

                {/* Exercise picker */}
                <div style={{ marginBottom: 12 }}>
                    <button
                        onClick={() => setExPickerOpen(true)}
                        style={{
                            width: '100%', padding: '11px 14px',
                            border: '1.5px solid var(--color-border)',
                            borderRadius: 'var(--radius-lg)', background: 'var(--color-surface)',
                            fontFamily: 'var(--font)', fontSize: '0.9375rem', color: selectedEx ? 'var(--color-text)' : 'var(--color-text-3)',
                            cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
                        }}
                    >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                            <Search size={15} color="var(--color-text-3)" style={{ flexShrink: 0 }} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {selectedEx?.name ?? 'Select an exercise...'}
                            </span>
                        </span>
                        <ChevronDown size={16} color="var(--color-text-3)" style={{ flexShrink: 0 }} />
                    </button>
                    {exPickerOpen && (
                        <ProgressionExercisePicker
                            exercises={exercises}
                            sessions={sessions}
                            selectedId={selectedExId}
                            onPick={id => { setSelectedExId(id); setExPickerOpen(false); }}
                            onClose={() => setExPickerOpen(false)}
                        />
                    )}
                </div>

                {!selectedExId && (
                    <p style={{ fontSize: '0.875rem', color: 'var(--color-text-3)', textAlign: 'center', padding: '12px 0' }}>
                        Pick an exercise to see your progression chart.
                    </p>
                )}
                {selectedExId && loadingEx && (
                    <div style={{ textAlign: 'center', padding: '20px 0', color: 'var(--color-text-3)', fontSize: '0.875rem' }}>Loading...</div>
                )}
                {selectedExId && !loadingEx && !hasHistory && (
                    <p style={{ fontSize: '0.875rem', color: 'var(--color-text-3)', textAlign: 'center', padding: '12px 0' }}>
                        No logged sets for {selectedEx?.name} yet.
                    </p>
                )}
                {selectedExId && !loadingEx && hasHistory && (
                    <>
                        {/* Best stats row */}
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8, marginBottom: 14 }}>
                            {isWeightBased && (
                                <div className="stat-box">
                                    <span className="stat-label">Best Weight</span>
                                    <span className="stat-value" style={{ color: 'var(--color-primary)' }}>
                                        {Math.max(...exProgressData.map(d => d.maxWeight ?? 0))}
                                    </span>
                                    <span className="stat-unit">kg</span>
                                </div>
                            )}
                            <div className="stat-box">
                                <span className="stat-label">Sessions</span>
                                <span className="stat-value" style={{ color: '#3b82f6' }}>{exProgressData.length}</span>
                            </div>
                            <div className="stat-box">
                                <span className="stat-label">Total Reps</span>
                                <span className="stat-value" style={{ color: '#f59e0b' }}>
                                    {exProgressData.reduce((a, d) => a + d.totalReps, 0)}
                                </span>
                            </div>
                        </div>

                        {/* Max weight chart */}
                        {isWeightBased && exProgressData.some(d => d.maxWeight) && (
                            <div style={{ marginBottom: 14 }}>
                                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-text-3)', textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 8 }}>
                                    Max Weight per Session (kg)
                                </div>
                                <ResponsiveContainer width="100%" height={130}>
                                    <LineChart data={exProgressData} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                                        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-light)" vertical={false} />
                                        <XAxis dataKey="date" tick={{ fontSize: 9, fill: 'var(--color-text-3)' }}
                                            tickFormatter={d => d ? d.slice(5) : ''} interval="preserveStartEnd" />
                                        <YAxis tick={{ fontSize: 9, fill: 'var(--color-text-3)' }} domain={['auto', 'auto']} />
                                        <Tooltip contentStyle={{ fontSize: 11, borderRadius: 10, border: '1px solid var(--color-border-light)' }}
                                            formatter={(v: any) => [`${v} kg`, 'Max Weight']} labelFormatter={l => String(l)} />
                                        <Line type="monotone" dataKey="maxWeight" stroke="var(--color-primary)" strokeWidth={2.5}
                                            dot={{ r: 3, fill: 'var(--color-primary)', strokeWidth: 0 }} activeDot={{ r: 5 }} connectNulls />
                                    </LineChart>
                                </ResponsiveContainer>
                            </div>
                        )}

                        {/* Reps chart */}
                        <div>
                            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-text-3)', textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 8 }}>
                                Total Reps per Session
                            </div>
                            <ResponsiveContainer width="100%" height={110}>
                                <BarChart data={exProgressData} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-light)" vertical={false} />
                                    <XAxis dataKey="date" tick={{ fontSize: 9, fill: 'var(--color-text-3)' }}
                                        tickFormatter={d => d ? d.slice(5) : ''} interval="preserveStartEnd" />
                                    <YAxis tick={{ fontSize: 9, fill: 'var(--color-text-3)' }} />
                                    <Tooltip contentStyle={{ fontSize: 11, borderRadius: 10, border: '1px solid var(--color-border-light)' }}
                                        formatter={(v: any) => [v, 'Total Reps']} labelFormatter={l => String(l)} />
                                    <Bar dataKey="totalReps" fill="#3b82f6" radius={[4,4,0,0]} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}

// ─── DAY STRIP ───────────────────────────────────────────────────────────────

function DayStrip({ selectedDate, onSelect }: { selectedDate: string; onSelect: (d: string) => void }) {
    const todayDate = new Date();
    const todayStr = format(todayDate, 'yyyy-MM-dd');
    const dates = Array.from({ length: 61 }, (_, i) => addDays(todayDate, i - 30));
    const stripRef = useRef<HTMLDivElement>(null);
    const hasScrolled = useRef(false);

    useLayoutEffect(() => {
        if (!hasScrolled.current && stripRef.current) {
            const el = stripRef.current.querySelector(`[data-date="${selectedDate}"]`) as HTMLElement | null;
            if (el) { el.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'center' }); hasScrolled.current = true; }
        }
    }, [selectedDate]);

    useEffect(() => {
        if (hasScrolled.current) {
            const el = stripRef.current?.querySelector(`[data-date="${selectedDate}"]`) as HTMLElement | null;
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        }
    }, [selectedDate]);

    const btnBase: React.CSSProperties = {
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4,
        padding: '4px 10px', borderRadius: 20, cursor: 'pointer',
        fontSize: '0.72rem', fontWeight: 700, fontFamily: 'var(--font)',
        transition: 'all .15s', border: '1.5px solid var(--color-border)',
        background: 'var(--color-surface)', color: 'var(--color-text-2)',
    };

    return (
        <div style={{ marginBottom: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                <button
                    onClick={() => onSelect(todayStr)}
                    style={{ ...btnBase, ...(selectedDate === todayStr ? { background: '#0073ea', color: '#fff', border: '1.5px solid #0073ea' } : {}) }}
                >
                    Today
                </button>
                <DatePicker value={selectedDate} onChange={v => v && onSelect(v)} iconOnly />
            </div>
            <div ref={stripRef} style={{ display: 'flex', overflowX: 'auto', overflowY: 'visible', gap: 6, paddingTop: 5, paddingBottom: 10, scrollbarWidth: 'none' }}>
                {dates.map(dateObj => {
                    const d = format(dateObj, 'yyyy-MM-dd');
                    const isSelected = d === selectedDate;
                    const isToday = d === todayStr;

                    let bg = 'var(--color-surface-2)';
                    let color = 'var(--color-text-3)';
                    let border = '1px solid var(--color-border)';
                    let shadow = 'none';
                    let transform = 'none';

                    if (isSelected && isToday) {
                        bg = '#0073ea'; color = '#fff'; border = '1px solid #0073ea'; shadow = '0 3px 10px rgba(0,115,234,0.35)'; transform = 'scale(1.08)';
                    } else if (isSelected) {
                        bg = 'var(--color-text)'; color = 'var(--color-surface)'; border = '1px solid var(--color-text)'; shadow = '0 3px 10px rgba(0,0,0,0.15)'; transform = 'scale(1.08)';
                    } else if (isToday) {
                        bg = 'var(--color-surface)'; color = '#0073ea'; border = '2px solid #0073ea';
                    }

                    return (
                        <button key={d} data-date={d} onClick={() => onSelect(d)} style={{
                            flexShrink: 0, width: 42, height: 54,
                            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2,
                            borderRadius: 12, border, background: bg, color, cursor: 'pointer',
                            boxShadow: shadow, transform, transition: 'all .15s', fontFamily: 'var(--font)',
                        }}>
                            <span style={{ fontSize: '0.55rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', opacity: 0.75 }}>
                                {format(dateObj, 'EEE')}
                            </span>
                            <span style={{ fontSize: '1rem', fontWeight: 800, lineHeight: 1 }}>
                                {format(dateObj, 'd')}
                            </span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

// ─── MAIN WORKOUTS VIEW ───────────────────────────────────────────────────────

export default function WorkoutsView({ action }: { action?: string }) {
    // A trainer can't delete a workout their clients are following
    const deletePlan = (id: string) => api.workouts.plans.delete(id).then(() => load()).catch((e: Error) => notifyDialog({ title: "Can't delete it yet", message: e.message }));
    const wide = useWide();
    const [tab, setTab] = useState<Tab>('today');
    const [plans, setPlans] = useState<WorkoutPlan[]>([]);
    const [sessions, setSessions] = useState<WorkoutSession[]>([]);
    const [exercises, setExercises] = useState<Exercise[]>([]);
    const [showBuilder, setShowBuilder] = useState(action === 'new');
    const [editingPlan, setEditingPlan] = useState<WorkoutPlan | undefined>();
    const [selectedExercise, setSelectedExercise] = useState<Exercise | null>(null);
    const [activeSession, setActiveSession] = useState<WorkoutSession | null>(null);
    const [search, setSearch] = useState('');
    const [catFilter, setCatFilter] = useState('');
    const [showLibraryNewEx, setShowLibraryNewEx] = useState(false);
    const [libNewEx, setLibNewEx] = useState({ name: '', category: 'Strength', trackingType: 'reps_weight' as Exercise['trackingType'], equipment: 'Bodyweight', primaryMuscle: 'Chest', demoVideoUrl: '' });
    const [libCreating, setLibCreating] = useState(false);
    const [prevSetsMap, setPrevSetsMap] = useState<Record<string, any[]>>({});
    const [finishing, setFinishing] = useState(false);
    const [collapsedSessionIds, setCollapsedSessionIds] = useState<Set<string>>(new Set());
    const [notesModal, setNotesModal] = useState<{ exerciseId: string; exerciseName: string } | null>(null);
    const [selectedDate, setSelectedDate] = useState(format(new Date(), 'yyyy-MM-dd'));
    const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
    const [expandedDoneLogId, setExpandedDoneLogId] = useState<string | null>(null);
    const [showExercisePicker, setShowExercisePicker] = useState(false);
    const [reopeningId, setReopeningId] = useState<string | null>(null);
    const [allSessions, setAllSessions] = useState<WorkoutSession[]>([]);
    const today = format(new Date(), 'yyyy-MM-dd');

    // Sessions for the selected day; an in-progress one becomes the active (editable) workout
    const applySessions = (list: WorkoutSession[]) => {
        const sorted = list.map(s => ({
            ...s,
            exerciseLogs: [...(s.exerciseLogs ?? [])].sort((a: any, b: any) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)),
        }));
        setSessions(sorted);
        setActiveSession(sorted.find(s => s.status === 'in_progress') ?? null);
    };

    const load = async () => {
        try {
            const [p, s, e] = await Promise.all([
                api.workouts.plans.list(),
                api.workouts.sessions.byDate(selectedDate),
                api.exercises.list()
            ]);
            setPlans(p);
            applySessions(s);
            setExercises(e);
        } catch {}
    };

    useEffect(() => { load(); }, []);

    // Progress looks at every workout, not just the day on screen
    useEffect(() => {
        if (tab === 'analytics') api.workouts.sessions.list().then(setAllSessions).catch(() => {});
    }, [tab]);

    useEffect(() => {
        api.workouts.sessions.byDate(selectedDate).then(applySessions).catch(() => {});
        setCollapsedSessionIds(new Set());
        setExpandedDoneLogId(null);
    }, [selectedDate]);

    // Open the first exercise that isn't done yet whenever a workout becomes active
    useEffect(() => {
        if (!activeSession) { setExpandedLogId(null); return; }
        const next = activeSession.exerciseLogs.find(l => !l.completed) ?? activeSession.exerciseLogs[0];
        setExpandedLogId(next ? next.id : null);
    }, [activeSession?.id]);

    useEffect(() => {
        if (!activeSession) return;
        const loadPrev = async () => {
            const map: Record<string, any[]> = {};
            for (const log of activeSession.exerciseLogs) {
                try {
                    const history = await api.workouts.history(log.exerciseId);
                    const prev = history.find((h: any) => h.workoutSessionId !== activeSession.id);
                    if (prev) map[log.exerciseId] = prev.sets || [];
                } catch {}
            }
            setPrevSetsMap(map);
        };
        loadPrev();
    }, [activeSession?.id]);

    const toggleLogComplete = async (logId: string) => {
        if (!activeSession) return;
        const log = activeSession.exerciseLogs.find(l => l.id === logId);
        if (!log) return;
        const completed = !log.completed;
        setActiveSession(s => s ? { ...s, exerciseLogs: s.exerciseLogs.map(l => l.id === logId ? { ...l, completed } : l) } : s);
        // Marking the open exercise done moves you on to the next unfinished one
        if (completed && expandedLogId === logId) {
            const next = activeSession.exerciseLogs.find(l => l.id !== logId && !l.completed);
            setExpandedLogId(next ? next.id : null);
        }
        try { await api.workouts.exerciseLogs.update(logId, { completed }); } catch {}
    };

    const updateActiveLogSets = (logId: string, sets: any[]) => {
        setActiveSession(s => s ? { ...s, exerciseLogs: s.exerciseLogs.map(l => l.id === logId ? { ...l, sets } : l) } : s);
    };

    const addExerciseToActive = async (ex: Exercise) => {
        if (!activeSession) return;
        try {
            const log = await api.workouts.sessions.addLog(activeSession.id, {
                exerciseId: ex.id,
                orderIndex: activeSession.exerciseLogs.length,
            });
            const full = { ...log, exercise: log.exercise ?? ex, sets: log.sets ?? [] };
            setActiveSession(s => s ? { ...s, exerciseLogs: [...s.exerciseLogs, full] } : s);
            setExpandedLogId(full.id);
            setShowExercisePicker(false);
            const sessionId = activeSession.id;
            api.workouts.history(ex.id).then(history => {
                const prev = history.find((h: any) => h.workoutSessionId !== sessionId);
                if (prev) setPrevSetsMap(m => ({ ...m, [ex.id]: prev.sets || [] }));
            }).catch(() => {});
        } catch {
            notifyDialog({ title: "Couldn't add exercise", message: 'Please check your connection and try again.', icon: <AlertTriangle size={22} /> });
        }
    };

    // Undo "Done": put a finished workout back in progress so it can be edited again
    const reopenSession = async (s: WorkoutSession) => {
        if (activeSession && activeSession.id !== s.id) {
            notifyDialog({ title: 'Another workout is in progress', message: 'Finish the workout that is in progress before reopening this one.', icon: <AlertTriangle size={22} /> });
            return;
        }
        setReopeningId(s.id);
        try {
            await api.workouts.sessions.update(s.id, { status: 'in_progress', endedAt: null });
            applySessions(await api.workouts.sessions.byDate(s.date));
        } catch {
            notifyDialog({ title: "Couldn't reopen workout", message: 'Please check your connection and try again.', icon: <AlertTriangle size={22} /> });
        } finally { setReopeningId(null); }
    };

    const finishSession = async () => {
        if (!activeSession) return;
        setFinishing(true);
        try {
            await api.workouts.sessions.complete(activeSession.id);
            await load();
            setActiveSession(null);
        } catch {} finally { setFinishing(false); }
    };

    const createLibraryExercise = async () => {
        if (!libNewEx.name.trim()) return;
        setLibCreating(true);
        try {
            await api.exercises.create({
                name: libNewEx.name.trim(),
                category: libNewEx.category,
                trackingType: libNewEx.trackingType,
                equipment: libNewEx.equipment,
                primaryMuscle: libNewEx.primaryMuscle,
                secondaryMuscles: [],
                bodyPartFocus: libNewEx.primaryMuscle,
                demoVideoUrl: libNewEx.demoVideoUrl.trim() || null,
                isSystem: false,
            });
            await load();
            setShowLibraryNewEx(false);
            setLibNewEx({ name: '', category: 'Strength', trackingType: 'reps_weight', equipment: 'Bodyweight', primaryMuscle: 'Chest', demoVideoUrl: '' });
        } catch {} finally { setLibCreating(false); }
    };

    const startSession = async (plan: WorkoutPlan) => {
        try {
            const session = await startWorkout(plan);
            setSelectedDate(today);
            setSessions(prev => [...(selectedDate === today ? prev : []), session]);
            setActiveSession(session);
            setTab('today');
        } catch {}
    };

    const cats = [...new Set(exercises.map(e => e.category))].sort();
    const filtered = exercises.filter(e =>
        (!catFilter || e.category === catFilter) &&
        (!search || e.name.toLowerCase().includes(search.toLowerCase()) || e.primaryMuscle.toLowerCase().includes(search.toLowerCase()))
    );

    const newExerciseForm = (
        <div className={wide ? '' : 'card'} style={{ display: 'flex', flexDirection: 'column', gap: 12, ...(wide ? {} : { marginBottom: 12, border: '1.5px solid var(--color-primary)' }) }}>
            {wide ? <h2>New exercise</h2> : <div style={{ fontWeight: 700, fontSize: '0.875rem', color: 'var(--color-primary)' }}>New Exercise</div>}
            <input className="input" placeholder="Exercise name" value={libNewEx.name}
                onChange={e => setLibNewEx(n => ({ ...n, name: e.target.value }))}
                onKeyDown={e => e.key === 'Enter' && createLibraryExercise()} autoFocus />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <CustomSelect label="Category" value={libNewEx.category}
                    options={['Strength','Cardio','Flexibility','Balance','Sports','Other'].map(c => ({ value: c, label: c }))}
                    onChange={v => setLibNewEx(n => ({ ...n, category: v }))} />
                <CustomSelect label="Muscle Target" value={libNewEx.primaryMuscle}
                    options={['Chest','Back','Shoulders','Biceps','Triceps','Core','Quads','Hamstrings','Glutes','Calves','Full Body'].map(m => ({ value: m, label: m }))}
                    onChange={v => setLibNewEx(n => ({ ...n, primaryMuscle: v }))} />
                <CustomSelect label="Tracking" value={libNewEx.trackingType}
                    options={[
                        { value: 'reps_weight', label: 'Reps + Weight' },
                        { value: 'reps_only',   label: 'Reps only' },
                        { value: 'time',        label: 'Time' },
                        { value: 'distance',    label: 'Distance' },
                    ]}
                    onChange={v => setLibNewEx(n => ({ ...n, trackingType: v as Exercise['trackingType'] }))} />
                <CustomSelect label="Equipment" value={libNewEx.equipment}
                    options={['Bodyweight','Barbell','Dumbbell','Machine','Cable','Resistance Band','Kettlebell','Other'].map(eq => ({ value: eq, label: eq }))}
                    onChange={v => setLibNewEx(n => ({ ...n, equipment: v }))} />
            </div>

            <div style={{ position: 'relative' }}>
                <Link size={14} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-3)', pointerEvents: 'none' }} />
                <input className="input" placeholder="Demo video URL (optional)" value={libNewEx.demoVideoUrl}
                    onChange={e => setLibNewEx(n => ({ ...n, demoVideoUrl: e.target.value }))}
                    style={{ paddingLeft: 34 }} />
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-ghost btn-sm" onClick={() => setShowLibraryNewEx(false)}>Cancel</button>
                <button className="btn btn-primary btn-sm" style={{ flex: 1, justifyContent: 'center' }}
                    onClick={createLibraryExercise} disabled={libCreating || !libNewEx.name.trim()}>
                    {libCreating ? 'Saving...' : 'Save Exercise'}
                </button>
            </div>
        </div>
    );

    const modals = (
        <>
            {showBuilder && <WorkoutPlanBuilder onClose={() => { setShowBuilder(false); setEditingPlan(undefined); }} onSaved={load} editing={editingPlan} />}
            {selectedExercise && <ExerciseDetailModal exercise={selectedExercise} onClose={() => setSelectedExercise(null)} />}
            {notesModal && <ExerciseNotesModal exerciseId={notesModal.exerciseId} exerciseName={notesModal.exerciseName} onClose={() => setNotesModal(null)} />}
            {showExercisePicker && activeSession && (
                <ExercisePickerModal
                    exercises={exercises}
                    existingIds={activeSession.exerciseLogs.map(l => l.exerciseId)}
                    onPick={addExerciseToActive}
                    onCreated={ex => setExercises(prev => [...prev, ex])}
                    onClose={() => setShowExercisePicker(false)}
                />
            )}
        </>
    );

    if (wide) return (
        <>
            <WorkoutsWide
                tab={tab} setTab={setTab} date={selectedDate} setDate={setSelectedDate}
                plans={plans} sessions={sessions} exercises={exercises} allSessions={allSessions} active={activeSession}
                openLogId={expandedLogId} setOpenLogId={setExpandedLogId} prevSets={prevSetsMap}
                finishing={finishing} reopeningId={reopeningId}
                onSets={updateActiveLogSets} onToggleLog={toggleLogComplete} onFinish={finishSession}
                onAddExercise={() => setShowExercisePicker(true)} onReopen={reopenSession} onStart={startSession}
                onDeleteSession={async s => {
                    if (!await confirmDialog({ title: 'Delete this workout?', message: 'All exercises and sets logged in it will be removed.', confirmLabel: 'Delete', tone: 'danger', icon: <Trash2 size={22} /> })) return;
                    await api.workouts.sessions.delete(s.id);
                    setSessions(prev => prev.filter(x => x.id !== s.id));
                }}
                onNewPlan={() => setShowBuilder(true)}
                onEditPlan={p => { setEditingPlan(p); setShowBuilder(true); }}
                onDeletePlan={async p => {
                    if (!await confirmDialog({ title: 'Delete this plan?', message: "This can't be undone.", confirmLabel: 'Delete', tone: 'danger', icon: <Trash2 size={22} /> })) return;
                    deletePlan(p.id);
                }}
                onNotes={setNotesModal} newExercise={newExerciseForm} newExerciseOpen={showLibraryNewEx} setNewExerciseOpen={setShowLibraryNewEx}
                Timer={ExerciseTimer} groupOf={getMajorGroup}
                renderPicker={(selectedId, onPick, onClose) => (
                    <ProgressionExercisePicker exercises={exercises} sessions={allSessions} selectedId={selectedId} onPick={onPick} onClose={onClose} />
                )}
            />
            {modals}
        </>
    );

    return (
        <div className="page">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
                <h2>Workouts</h2>
                <button className="btn btn-primary btn-sm" onClick={() => setShowBuilder(true)}>
                    <Plus size={15} /> New Plan
                </button>
            </div>

            <div className="tab-bar" style={{ marginBottom: 16 }}>
                {(['today', 'plans', 'library', 'analytics'] as Tab[]).map(t => (
                    <button key={t} className={`tab-item${tab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
                        {t === 'today' ? 'Today' : t === 'plans' ? 'Plans' : t === 'library' ? 'Library' : 'Analytics'}
                    </button>
                ))}
            </div>

            {tab === 'today' && (
                <div>
                    {/* Day slider */}
                    <DayStrip selectedDate={selectedDate} onSelect={setSelectedDate} />

                    {/* Active in-progress session */}
                    {activeSession && (
                        <div className="card" style={{ marginBottom: 16, border: '2px solid var(--color-primary)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                                <div className="exercise-icon" style={{ background: 'var(--color-primary)', color: '#fff' }}>
                                    <Dumbbell size={18} />
                                </div>
                                <div style={{ flex: 1 }}>
                                    <div style={{ fontWeight: 700, fontSize: '1rem' }}>{activeSession.workoutPlan?.name || 'Workout'}</div>
                                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-3)' }}>
                                        {activeSession.exerciseLogs.length} {activeSession.exerciseLogs.length === 1 ? 'exercise' : 'exercises'} · In progress{withTrainer(activeSession)}
                                    </div>
                                </div>
                                <button className="btn btn-primary btn-sm" onClick={finishSession} disabled={finishing}>
                                    <CheckCircle2 size={14} /> {finishing ? 'Saving...' : 'Finish'}
                                </button>
                            </div>

                            {activeSession.exerciseLogs.map((log, i) => (
                                <ExerciseLogCard
                                    key={log.id}
                                    log={log}
                                    index={i}
                                    expanded={expandedLogId === log.id}
                                    onToggle={() => setExpandedLogId(id => id === log.id ? null : log.id)}
                                    onToggleComplete={() => toggleLogComplete(log.id)}>
                                    {activeSession.trainerLink && log.notes && <div style={{ padding: '10px 12px', marginBottom: 10, borderRadius: 10, background: 'var(--color-surface-2)', fontSize: '0.875rem' }}>{activeSession.trainerLink.trainer.name.split(' ')[0]}: {log.notes}</div>}
                                    <SetLogger
                                        logId={log.id}
                                        sets={log.sets ?? []}
                                        trackingType={log.exercise.trackingType}
                                        exerciseName={log.exercise.name}
                                        prevSets={prevSetsMap[log.exerciseId] || []}
                                        target={(plans.find(p => p.id === activeSession.workoutPlanId)?.exercises ?? activeSession.workoutPlan?.exercises)?.find(e => e.exerciseId === log.exerciseId)}
                                        onNotes={() => setNotesModal({ exerciseId: (log.exercise?.id || log.exerciseId) as string, exerciseName: log.exercise.name })}
                                        onSetsChange={sets => updateActiveLogSets(log.id, sets)}
                                    />
                                </ExerciseLogCard>
                            ))}

                            <button className="btn btn-secondary" style={{ width: '100%', marginTop: 4 }}
                                onClick={() => setShowExercisePicker(true)}>
                                <Plus size={15} /> Add Exercise
                            </button>
                        </div>
                    )}

                    {/* Completed sessions — expanded by default, collapsible */}
                    {sessions.filter(s => s.status === 'completed').map(s => {
                        const collapsed = collapsedSessionIds.has(s.id);
                        const toggle = () => setCollapsedSessionIds(prev => {
                            const next = new Set(prev);
                            next.has(s.id) ? next.delete(s.id) : next.add(s.id);
                            return next;
                        });
                        return (
                            <div key={s.id} className="card" style={{ marginBottom: 16, border: '1.5px solid var(--color-border)' }}>
                                {/* Header — tap to collapse/expand */}
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: collapsed ? 0 : 16, cursor: 'pointer' }}
                                    onClick={toggle}>
                                    <div className="exercise-icon"><Dumbbell size={18} /></div>
                                    <div style={{ flex: 1 }}>
                                        <div style={{ fontWeight: 700, fontSize: '1rem' }}>{s.workoutPlan?.name || 'Workout'}</div>
                                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-3)' }}>
                                            {s.exerciseLogs.length} {s.exerciseLogs.length === 1 ? 'exercise' : 'exercises'}{withTrainer(s)}
                                        </div>
                                    </div>
                                    <button className="badge badge-green" title="Tap to undo Done and keep editing"
                                        style={{ flexShrink: 0, border: 'none', cursor: 'pointer', fontFamily: 'inherit' }}
                                        disabled={reopeningId === s.id}
                                        onClick={async (e) => {
                                            e.stopPropagation();
                                            const ok = await confirmDialog({
                                                title: 'Reopen this workout?',
                                                message: "It goes back to in progress so you can add more exercises or sets. Tap Finish again when you're done.",
                                                confirmLabel: 'Reopen',
                                                icon: <RotateCcw size={22} />,
                                            });
                                            if (ok) reopenSession(s);
                                        }}>
                                        <CheckCircle2 size={12} /> {reopeningId === s.id ? 'Reopening…' : 'Done'}
                                    </button>
                                    <button className="btn btn-ghost btn-icon" style={{ padding: 4, color: '#ef4444', flexShrink: 0 }}
                                        onClick={async (e) => {
                                            e.stopPropagation();
                                            const ok = await confirmDialog({
                                                title: 'Delete this workout?',
                                                message: 'All exercises and sets logged in it will be removed.',
                                                confirmLabel: 'Delete', tone: 'danger', icon: <Trash2 size={22} />,
                                            });
                                            if (!ok) return;
                                            await api.workouts.sessions.delete(s.id);
                                            setSessions(prev => prev.filter(x => x.id !== s.id));
                                        }}>
                                        <Trash2 size={15} />
                                    </button>
                                    <ChevronDown size={16} color="var(--color-text-3)" style={{ flexShrink: 0, transform: collapsed ? 'none' : 'rotate(180deg)', transition: 'transform .2s' }} />
                                </div>

                                {/* Exercises — tap a card to see its sets */}
                                {!collapsed && s.exerciseLogs.map((log: any, i: number) => (
                                    <ExerciseLogCard
                                        key={log.id}
                                        log={log}
                                        index={i}
                                        expanded={expandedDoneLogId === log.id}
                                        onToggle={() => setExpandedDoneLogId(id => id === log.id ? null : log.id)}>
                                        {s.trainerLink && log.notes && <div style={{ padding: '10px 12px', marginBottom: 10, borderRadius: 10, background: 'var(--color-surface-2)', fontSize: '0.875rem' }}>{s.trainerLink.trainer.name.split(' ')[0]}: {log.notes}</div>}
                                        {(log.sets ?? []).length === 0 ? (
                                            <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-3)', marginBottom: 8 }}>No sets recorded.</div>
                                        ) : (log.sets ?? []).map((set: any) => (
                                            <div key={set.id} className="set-row">
                                                <div className="set-num">{set.setNumber}</div>
                                                <div style={{ flex: 1, fontWeight: 600, fontSize: '0.9375rem' }}>
                                                    {formatSet(set, log.exercise?.trackingType ?? 'reps_weight')}
                                                </div>
                                                {set.completed && <CheckCircle2 size={16} color="var(--color-primary)" />}
                                            </div>
                                        ))}
                                        <button className="btn btn-secondary btn-sm" style={{ marginTop: 8 }}
                                            onClick={() => setNotesModal({ exerciseId: (log.exercise?.id || log.exerciseId) as string, exerciseName: log.exercise?.name ?? '' })}>
                                            Notes
                                        </button>
                                    </ExerciseLogCard>
                                ))}

                                {!collapsed && (
                                    <button className="btn btn-secondary" style={{ width: '100%', marginTop: 4 }}
                                        disabled={reopeningId === s.id}
                                        onClick={() => reopenSession(s)}>
                                        <RotateCcw size={15} /> {reopeningId === s.id ? 'Reopening…' : 'Reopen to add exercises or sets'}
                                    </button>
                                )}
                            </div>
                        );
                    })}

                    {!activeSession && sessions.filter(s => s.status === 'completed').length === 0 && (
                        <div className="empty-state">
                            <div className="empty-state-icon"><Dumbbell size={24} /></div>
                            <h3 style={{ marginBottom: 8 }}>No workouts {selectedDate === today ? 'today' : 'on this day'}</h3>
                            {selectedDate === today && <p style={{ fontSize: '0.875rem' }}>Start a plan from the Plans section.</p>}
                        </div>
                    )}

                    {!activeSession && selectedDate === today && (
                        <div style={{ marginTop: 12, padding: '10px 14px', borderRadius: 10, background: 'var(--color-surface-2)', fontSize: '0.8125rem', color: 'var(--color-text-3)', textAlign: 'center' }}>
                            To start a workout, go to the <strong style={{ color: 'var(--color-text-2)' }}>Plans</strong> tab
                        </div>
                    )}
                </div>
            )}

            {tab === 'plans' && (
                <div>
                    {plans.length === 0 ? (
                        <div className="empty-state">
                            <div className="empty-state-icon"><Dumbbell size={24} /></div>
                            <h3 style={{ marginBottom: 8 }}>No workout plans</h3>
                            <p style={{ fontSize: '0.875rem' }}>Create your first plan.</p>
                        </div>
                    ) : (
                        plans.map(p => (
                            <div key={p.id} className="card card-compact" style={{ marginBottom: 10 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                    <div className="exercise-icon"><Dumbbell size={18} /></div>
                                    <div style={{ flex: 1 }}>
                                        <div style={{ fontWeight: 700 }}>{p.name}</div>
                                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-3)' }}>
                                            {p.exercises.length} exercises
                                            {p.isTemplate ? ' · Template' : p.date ? ` · ${p.date}` : ''}
                                        </div>
                                    </div>
                                    <div style={{ display: 'flex', gap: 6 }}>
                                        <button className="btn btn-secondary btn-sm" onClick={() => startSession(p)}>
                                            <Play size={13} /> Start
                                        </button>
                                        <button className="btn btn-ghost btn-icon" onClick={() => { setEditingPlan(p); setShowBuilder(true); }}>
                                            <Pencil size={14} />
                                        </button>
                                        <button className="btn btn-ghost btn-icon" onClick={async () => {
                                            const ok = await confirmDialog({
                                                title: 'Delete this plan?', message: "This can't be undone.",
                                                confirmLabel: 'Delete', tone: 'danger', icon: <Trash2 size={22} />,
                                            });
                                            if (ok) deletePlan(p.id);
                                        }}>
                                            <Trash2 size={14} color="var(--color-text-3)" />
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            )}

            {tab === 'library' && (
                <div>
                    <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                        <div style={{ position: 'relative', flex: 1 }}>
                            <Search size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-3)' }} />
                            <input className="input" placeholder="Search exercises..." value={search}
                                onChange={e => setSearch(e.target.value)} style={{ paddingLeft: 36 }} />
                        </div>
                        <button className="btn btn-primary btn-sm" style={{ flexShrink: 0 }}
                            onClick={() => setShowLibraryNewEx(v => !v)}>
                            <Plus size={14} /> New
                        </button>
                    </div>

                    {showLibraryNewEx && newExerciseForm}

                    <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4, marginBottom: 12 }}>
                        <button onClick={() => setCatFilter('')}
                            className={`badge ${!catFilter ? 'badge-green' : 'badge-gray'}`} style={{ cursor: 'pointer', border: 'none' }}>
                            All
                        </button>
                        {cats.map(c => (
                            <button key={c} onClick={() => setCatFilter(catFilter === c ? '' : c)}
                                className={`badge ${catFilter === c ? 'badge-green' : 'badge-gray'}`} style={{ cursor: 'pointer', border: 'none', whiteSpace: 'nowrap' }}>
                                {c}
                            </button>
                        ))}
                    </div>
                    {filtered.map(ex => (
                        <div key={ex.id} className="exercise-card" style={{ marginBottom: 6 }}
                            onClick={() => setSelectedExercise(ex)}>
                            <div className="exercise-icon"><Dumbbell size={18} /></div>
                            <div style={{ flex: 1 }}>
                                <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{ex.name}</div>
                                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-3)' }}>
                                    {ex.category} · {ex.primaryMuscle}
                                </div>
                            </div>
                            <ChevronRight size={16} color="var(--color-text-3)" />
                        </div>
                    ))}
                </div>
            )}

            {tab === 'analytics' && (
                <WorkoutAnalytics sessions={allSessions} exercises={exercises} />
            )}

            {modals}
        </div>
    );
}
