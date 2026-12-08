import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CloudOff, Dumbbell, Minus, NotebookPen, Pause, Play, Plus, Search, SkipForward, Timer, Trash2, TriangleAlert, X } from 'lucide-react';
import { api } from '../services/api';
import { confirmDialog, notifyDialog } from '../components/ConfirmDialog';
import { Card, Empty, HUE, plural, Ring, Seg, Tile, Video } from '../wide/ui';
import { Exercise } from '../types';
import { ago, first, LiveNow, Problem, Sheet } from './parts';

interface LiveSet { id: string; setNumber: number; weight: number | null; reps: number | null; timeSeconds: number | null }
interface LiveExercise {
    id: string; name: string; kind: Exercise['trackingType']; video: string | null; note: string | null; sets: LiveSet[];
    target: { sets: number | null; reps: number | null; weight: number | null; seconds: number | null; rest: number | null; note: string | null } | null;
    last: { date: string; note: string | null; sets: Omit<LiveSet, 'id' | 'setNumber'>[] } | null;
}
interface LiveView { id: string; clientId: string; clientName: string; name: string | null; startedAt: string; serverNow: string; exercises: LiveExercise[] }

// ─── SAVING, WITH OR WITHOUT SIGNAL ──────────────────────────────────────────

/** Safe to send twice: each one says how things should be, not what to add. */
type Change = { set: LiveSet & { logId: string } } | { dropSet: string } | { noteOn: string; note: string };
interface Kept { live: LiveView; queue: Change[]; behind: number }

const KEY = 'healthwise_live_';
const read = (id: string): Kept | null => { try { return JSON.parse(localStorage.getItem(KEY + id) || 'null'); } catch { return null; } };
const forget = (id: string) => localStorage.removeItem(KEY + id);
export const forgetLive = () => Object.keys(localStorage).filter(k => k.startsWith(KEY)).forEach(k => localStorage.removeItem(k));

const send = (id: string, c: Change) => ('set' in c ? api.coaching.saveLiveSet(id, c.set.id, c.set) : 'dropSet' in c ? api.coaching.dropLiveSet(id, c.dropSet) : api.coaching.noteLive(id, c.noteOn, c.note));

/** What's on screen is kept on this device. Changes go out in order, and wait here while there is no signal. */
function useLive(id: string) {
    const kept = useRef<Kept | null>(null);
    if (kept.current === null) kept.current = read(id);
    const [live, setLive] = useState<LiveView | null>(kept.current?.live ?? null);
    const [waiting, setWaiting] = useState(kept.current?.queue.length ?? 0);
    const [problem, setProblem] = useState('');
    const [over, setOver] = useState(false);
    const [stuck, setStuck] = useState(false);
    const version = useRef(0);
    const sending = useRef<Promise<void> | null>(null);
    const timer = useRef<number | undefined>(undefined);
    const gone = useRef(false);

    const keep = (next: Kept) => { kept.current = next; localStorage.setItem(KEY + id, JSON.stringify(next)); if (!gone.current) { setLive(next.live); setWaiting(next.queue.length); } };
    const show = (next: LiveView) => keep({ live: next, queue: kept.current?.queue ?? [], behind: Date.parse(next.serverNow) - Date.now() });

    const load = useCallback(async () => {
        if (kept.current?.queue.length) return;
        const at = version.current;
        try { const next: LiveView = await api.coaching.live(id); if (at === version.current && !gone.current) { show(next); setProblem(''); } }
        catch (e: any) { if (e.status === 404) { forget(id); setOver(true); } else if (!kept.current) setProblem(e.status ? e.message : 'No connection. Try again when you have signal.'); }
    }, [id]);

    const flush = useCallback((): Promise<void> => {
        window.clearTimeout(timer.current);
        sending.current ??= (async () => {
            let refused = '';
            while (kept.current?.queue.length) {
                try { await send(id, kept.current.queue[0]); }
                catch (e: any) {
                    // No signal, or our side is down: try again soon. Anything else won't work later either
                    if (!e.status || e.status >= 500 || e.status === 401 || e.status === 429) { if (!gone.current) { setStuck(true); timer.current = window.setTimeout(flush, 4000); } return; }
                    refused = e.message;
                }
                keep({ ...kept.current, queue: kept.current.queue.slice(1) });
            }
            setStuck(false);
            if (refused) { await load(); if (!gone.current) notifyDialog({ title: 'One change was not saved', message: refused }); }
        })().finally(() => { sending.current = null; });
        return sending.current;
    }, [id, load]);

    useEffect(() => {
        gone.current = false;
        flush().then(load);
        const back = () => { if (!document.hidden) flush().then(load); };
        document.addEventListener('visibilitychange', back);
        window.addEventListener('online', back);
        return () => { gone.current = true; window.clearTimeout(timer.current); document.removeEventListener('visibilitychange', back); window.removeEventListener('online', back); };
    }, [flush, load]);

    const change = (c: Change, edit: (e: LiveExercise) => LiveExercise) => {
        const k = kept.current!;
        version.current++;
        keep({ ...k, live: { ...k.live, exercises: k.live.exercises.map(edit) }, queue: [...k.queue, c] });
        flush();
    };
    return { live, waiting, stuck, problem, over, behind: kept.current?.behind ?? 0, load, flush, change, show, left: () => kept.current?.queue.length ?? 0 };
}

// ─── NUMBERS ─────────────────────────────────────────────────────────────────

const clockOf = (ms: number) => {
    const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600);
    return `${h ? `${h}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}` : Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const usesTime = (e: LiveExercise) => e.kind === 'time';
const usesWeight = (e: LiveExercise) => e.kind !== 'time' && e.kind !== 'reps_only';
const setText = (e: LiveExercise, s: { weight: number | null; reps: number | null; timeSeconds: number | null }) =>
    usesTime(e) ? `${s.timeSeconds ?? 0} sec` : usesWeight(e) && s.weight ? `${s.weight} kg × ${s.reps ?? 0}` : `${s.reps ?? 0} reps`;
const planText = (e: LiveExercise) => {
    const t = e.target;
    if (!t) return e.sets.length ? plural(e.sets.length, 'set') : 'Added today';
    return [t.sets && plural(t.sets, 'set'), usesTime(e) ? t.seconds && `${t.seconds} sec` : t.reps && `${t.reps} reps`].filter(Boolean).join(' of ') || 'No target';
};
const isDone = (e: LiveExercise) => e.sets.length >= (e.target?.sets || 1);

/** "12 kg × 10, 10, 9" */
function lastText(e: LiveExercise): string {
    const sets = e.last!.sets;
    if (!usesWeight(e) || sets.some(s => s.weight !== sets[0].weight)) return sets.map(s => setText(e, s)).join(', ');
    return sets[0].weight ? `${sets[0].weight} kg × ${sets.map(s => s.reps ?? 0).join(', ')}` : `${sets.map(s => s.reps ?? 0).join(', ')} reps`;
}

function Step({ label, value, onChange, step, decimal }: { label: string; value: string; onChange: (v: string) => void; step: (n: number, up: boolean) => number; decimal?: boolean }) {
    const move = (up: boolean) => { const n = Number(value) || 0; onChange(String(Math.max(0, Math.round((n + (up ? step(n, true) : -step(n, false))) * 100) / 100))); };
    return (
        <div className="l-step">
            <span>{label}</span>
            <div>
                <button type="button" aria-label={`Less, ${label}`} onClick={() => move(false)}><Minus size={22} /></button>
                <input type="number" inputMode={decimal ? 'decimal' : 'numeric'} min={0} step="any" aria-label={label} value={value} placeholder="0" onFocus={e => e.currentTarget.select()} onChange={e => onChange(e.target.value)} />
                <button type="button" aria-label={`More, ${label}`} onClick={() => move(true)}><Plus size={22} /></button>
            </div>
        </div>
    );
}

// ─── ONE EXERCISE ────────────────────────────────────────────────────────────

function ExerciseCard({ e, next, clientName, now, onSave, onRemove, onNext, onEnd, onDrop }: {
    e: LiveExercise; next: LiveExercise | undefined; clientName: string; now: number; onSave: (s: LiveSet, isNew: boolean) => void; onRemove: (id: string) => void; onNext: () => void; onEnd: () => void; onDrop: () => void;
}) {
    const [editing, setEditing] = useState<string | null>(null);
    const [video, setVideo] = useState(false);
    const [timing, setTiming] = useState<number | null>(null);
    const start = () => {
        const done = e.sets[e.sets.length - 1], t = e.target, was = e.last?.sets[0];
        const text = (n: number | null | undefined) => (n ? String(n) : '');
        return { weight: text(done ? done.weight : t?.weight ?? was?.weight), reps: text(done ? done.reps : t?.reps ?? was?.reps), seconds: text(done ? done.timeSeconds : t?.seconds ?? was?.timeSeconds) };
    };
    const [v, setV] = useState(start);
    const time = usesTime(e), weight = usesWeight(e);
    const seconds = timing ? String(Math.floor((now - timing) / 1000)) : v.seconds;
    const edit = e.sets.find(s => s.id === editing);
    const amount = Math.round(Number(time ? seconds : v.reps));
    const done = isDone(e) && !edit;

    const open = (s: LiveSet) => {
        if (editing === s.id) return close();
        setTiming(null); setEditing(s.id); setV({ weight: String(s.weight ?? ''), reps: String(s.reps ?? ''), seconds: String(s.timeSeconds ?? '') });
    };
    const close = () => { setEditing(null); setV(start()); };
    const save = () => {
        onSave({
            id: edit?.id ?? crypto.randomUUID(), setNumber: edit?.setNumber ?? Math.max(0, ...e.sets.map(s => s.setNumber)) + 1,
            weight: weight && Number(v.weight) > 0 ? Number(v.weight) : null, reps: time ? null : amount, timeSeconds: time ? amount : null,
        }, !edit);
        if (timing) { setV({ ...v, seconds: String(amount) }); setTiming(null); }
        setEditing(null);
    };
    const saveText = <><Check size={21} /> {edit ? `Change set ${e.sets.indexOf(edit) + 1}` : `Save set ${e.sets.length + 1}`}</>;
    const total = Math.max(e.target?.sets ?? 0, e.sets.length + (done ? 0 : 1));
    return (
        <>
            <Card className="l-main">
                <div className="l-title"><div className="w-grow"><h2>{e.name}</h2><p>{e.last ? `Last time ${lastText(e)}` : 'First time with you'}</p></div>
                    {e.video && <button className="w-btn" aria-expanded={video} onClick={() => setVideo(!video)}><Play size={16} /> {video ? 'Hide video' : 'Show video'}</button>}</div>
                {video && <div className="l-video"><Video url={e.video} title={e.name} /></div>}
                {e.target?.note && <p className="c-price" style={{ marginBottom: 14 }}>{e.target.note}</p>}
                <div className={`l-steps${weight ? '' : ' one'}`}>
                    {weight && <Step label="Weight (kg)" decimal value={v.weight} onChange={x => setV({ ...v, weight: x })} step={(n, up) => ((up ? n >= 20 : n > 20) ? 2.5 : 1)} />}
                    {time ? <Step label="Seconds" value={seconds} onChange={x => { setTiming(null); setV({ ...v, seconds: x }); }} step={() => 5} /> : <Step label="Reps" value={v.reps} onChange={x => setV({ ...v, reps: x })} step={() => 1} />}
                </div>
                {time && !edit && <button className="w-btn l-timer" onClick={() => { if (timing) { setV({ ...v, seconds }); setTiming(null); } else setTiming(Date.now()); }}>{timing ? <><Pause size={17} /> Stop the clock</> : <><Timer size={17} /> Time it</>}</button>}
                {done
                    ? <div className="l-two"><button className="w-btn primary l-save" onClick={next ? onNext : onEnd}>{next ? <>Next: {next.name} <ArrowRight size={20} /></> : <><Check size={21} /> End session</>}</button><button className="w-btn l-save" disabled={!(amount > 0)} onClick={save}><Plus size={19} /> One more set</button></div>
                    : <button className="w-btn primary l-save" disabled={!(amount > 0)} onClick={save}>{saveText}</button>}
                {edit && <div className="w-row-actions" style={{ marginTop: 10 }}><button className="w-btn grow" onClick={close}>Leave it</button><button className="w-btn grow c-quiet" onClick={() => { onRemove(edit.id); close(); }}><Trash2 size={16} /> Remove set</button></div>}
            </Card>
            <Card className="l-sets" title="Sets" side={!e.sets.length && <button className="w-link" onClick={onDrop}>Remove exercise</button>}>
                {Array.from({ length: total }, (_, i) => {
                    const s = e.sets[i];
                    if (s) return <button key={s.id} className={`l-set${editing === s.id ? ' on' : ''}`} aria-pressed={editing === s.id} aria-label={`Change set ${i + 1}, ${setText(e, s)}`} onClick={() => open(s)}><i className="on"><Check size={16} strokeWidth={3} /></i><b>Set {i + 1}</b><span>{setText(e, s)}</span></button>;
                    return <div key={i} className="l-set"><i /><b>Set {i + 1}</b><span>{i === e.sets.length ? 'Now' : 'Planned'}</span></div>;
                })}
                {e.sets.length > 0 && <p className="w-sub" style={{ marginTop: 10 }}>Tap a set to change it.</p>}
            </Card>
            {e.last?.note && <p className="c-price l-was">Note from {ago(e.last.date).toLowerCase()}: {e.last.note}</p>}
            <span className="c-sr" role="status">{e.sets.length ? `${plural(e.sets.length, 'set')} saved for ${first(clientName)}` : ''}</span>
        </>
    );
}

// ─── REST ────────────────────────────────────────────────────────────────────

const RESTS = [30, 45, 60, 90, 120, 180];

function RestCard({ rest, length, now, onLength, onRest }: { rest: { end: number; total: number } | null; length: number; now: number; onLength: (n: number) => void; onRest: (r: { end: number; total: number } | null) => void }) {
    const left = rest ? Math.ceil((rest.end - now) / 1000) : 0;
    const on = !!rest && left > 0;
    return (
        <Card className="l-rest" title="Rest" side={<select className="input l-length" aria-label="Rest length" value={length} onChange={e => onLength(Number(e.target.value))}>{[...new Set([...RESTS, length])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{n} sec</option>)}</select>}>
            <div className="l-ring">
                <Ring size={118} stroke={11} parts={[{ share: on ? left / rest.total : rest ? 1 : 0, color: HUE.green }]}><b>{on ? clockOf(left * 1000) : rest ? 'Go' : clockOf(length * 1000)}</b></Ring>
                {on ? <div><button className="w-btn" onClick={() => onRest(null)}><SkipForward size={16} /> Skip</button><button className="w-btn" onClick={() => onRest({ end: rest.end + 15000, total: rest.total + 15 })}><Plus size={16} /> Add 15 sec</button></div>
                    : <p className="w-sub">{rest ? 'Rest is over.' : 'Starts when you save a set.'}</p>}
            </div>
        </Card>
    );
}

// ─── SHEETS ──────────────────────────────────────────────────────────────────

interface Choice { id: string; name: string; exercises: number; when: 'today' | 'plan' | null }

/** Choose what to do, then train. */
export function StartLive({ clientId, name, onClose, onStarted }: { clientId: string; name: string; onClose: () => void; onStarted: (id: string) => void }) {
    const [list, setList] = useState<Choice[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    useEffect(() => { api.coaching.liveChoices(clientId).then(setList).catch((e: any) => setProblem(e.message)); }, [clientId]);
    const start = async (workoutPlanId?: string) => {
        setBusy(true); setProblem('');
        try { onStarted((await api.coaching.startLive({ clientId, workoutPlanId })).id); } catch (e: any) { setProblem(e.message); setBusy(false); }
    };
    return (
        <Sheet title={`Train ${first(name)} now`} sub={`Each set goes straight into ${first(name)}'s own workouts.`} onClose={onClose} foot={<button type="button" className="w-btn grow" disabled={busy || !list} onClick={() => start()}>Start without a workout</button>}>
            {!list && !problem && <div className="loading-full" style={{ minHeight: 140 }}><div className="spinner" /></div>}
            {list?.length === 0 && <p className="w-text">You have no saved workouts yet. Start without one and add exercises as you go.</p>}
            <div className="l-choices">{list?.map(w => (
                <button type="button" key={w.id} className="w-pick" disabled={busy} onClick={() => start(w.id)}><Tile icon={Dumbbell} tone={w.when === 'today' ? 'red' : 'gold'} size={40} />
                    <span className="w-grow"><span className="c-strong">{w.name}</span><span className="w-sub" style={{ display: 'block' }}>{plural(w.exercises, 'exercise')}</span></span>{w.when && <span className={`w-chip${w.when === 'today' ? ' ok' : ''}`}>{w.when === 'today' ? 'Planned today' : 'In their plan'}</span>}</button>
            ))}</div>
            <Problem text={problem} />
        </Sheet>
    );
}

function AddExercise({ onClose, onPick }: { onClose: () => void; onPick: (id: string) => Promise<void> }) {
    const [list, setList] = useState<Exercise[] | null>(null);
    const [q, setQ] = useState('');
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    useEffect(() => { api.exercises.list().then(setList).catch(() => setProblem("The list couldn't load. Check your connection.")); }, []);
    const needle = q.trim().toLowerCase();
    const shown = (list ?? []).filter(e => !needle || `${e.name} ${e.primaryMuscle} ${e.equipment}`.toLowerCase().includes(needle));
    const pick = async (id: string) => { setBusy(true); setProblem(''); try { await onPick(id); } catch (e: any) { setProblem(e.status ? e.message : 'No connection. Try again when you have signal.'); setBusy(false); } };
    return (
        <Sheet title="Add exercise" onClose={onClose}>
            <div className="w-search"><Search size={18} /><input className="input" value={q} placeholder="Name, muscle or equipment" aria-label="Search exercises" onChange={e => setQ(e.target.value)} /></div>
            <Problem text={problem} />
            <div className="c-results">{shown.slice(0, 60).map(e => <button type="button" key={e.id} className="w-pick" disabled={busy} onClick={() => pick(e.id)}><span className="w-grow"><span className="c-strong">{e.name}</span><span className="w-sub" style={{ display: 'block' }}>{[e.primaryMuscle, e.equipment].filter(Boolean).join(', ')}</span></span><Plus size={18} /></button>)}
                {list && !shown.length && <Empty icon={Dumbbell} title="No exercise found" text="You can add your own under My health, Workouts." />}</div>
        </Sheet>
    );
}

function NoteSheet({ e, name, onClose, onSave }: { e: LiveExercise; name: string; onClose: () => void; onSave: (note: string) => void }) {
    const [note, setNote] = useState(e.note ?? '');
    return (
        <Sheet title={e.name} sub={`${name} sees this note with the workout. You see it again next time.`} onClose={onClose} onSubmit={() => onSave(note.trim())} foot={<button className="w-btn primary grow"><Check size={16} /> Save note</button>}>
            <textarea className="input" rows={3} maxLength={500} autoFocus aria-label="Note" value={note} placeholder="Heels lifting on the last two reps" onChange={x => setNote(x.target.value)} />
        </Sheet>
    );
}

// ─── THE PAGE ────────────────────────────────────────────────────────────────

export default function LivePage({ id, all, onSwitch, onLeave, onEnded }: { id: string; all: LiveNow[]; onSwitch: (id: string) => void; onLeave: () => void; onEnded: () => void }) {
    const { live, waiting, stuck, problem, over, behind, load, flush, change, show, left } = useLive(id);
    const [openId, setOpenId] = useState('');
    const [sheet, setSheet] = useState<'add' | 'note' | null>(null);
    const [rest, setRest] = useState<{ end: number; total: number } | null>(null);
    const [chosen, setChosen] = useState<Record<string, number>>({});   // per exercise, over what the plan says
    const [busy, setBusy] = useState(false);
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, []);
    const resting = !!rest && rest.end > now;
    useEffect(() => { if (rest && !resting) navigator.vibrate?.([200, 100, 200]); }, [resting]);

    // Keeps the screen on while training
    useEffect(() => {
        let lock: any, gone = false;
        const hold = () => { if (!document.hidden) (navigator as any).wakeLock?.request('screen').then((l: any) => { if (gone) l.release(); else lock = l; }).catch(() => {}); };
        hold();
        document.addEventListener('visibilitychange', hold);
        return () => { gone = true; document.removeEventListener('visibilitychange', hold); lock?.release().catch(() => {}); };
    }, []);

    // On tablets and phones the list scrolls sideways: keep the open exercise in sight
    const grid = useRef<HTMLDivElement>(null);
    useEffect(() => { const on = grid.current?.querySelector<HTMLElement>('.l-ex.on'), box = on?.parentElement; if (on && box) box.scrollTo({ left: on.offsetLeft - box.offsetLeft - 60, behavior: 'smooth' }); }, [openId, !live]);

    const back = <button className="w-link c-back" onClick={onLeave}><ArrowLeft size={17} /> Today</button>;
    if (over) return <div className="w-page c-narrow"><Card><Empty icon={Check} title="This session has ended" text="It may have been finished on another device."><button className="w-btn primary" onClick={onEnded}>Back to Today</button></Empty></Card></div>;
    if (!live) return <div className="w-page">{back}{problem ? <Card><Empty icon={TriangleAlert} title="Couldn't open the session" text={problem}><button className="w-btn" onClick={load}>Try again</button></Empty></Card> : <div className="loading-full" style={{ minHeight: 240 }}><div className="spinner" /></div>}</div>;

    const list = live.exercises;
    const at = list.find(e => e.id === openId) ?? list.find(e => !isDone(e)) ?? list[0];
    const index = at ? list.indexOf(at) : -1;
    const next = at && ([...list.slice(index + 1), ...list.slice(0, index)].find(e => !isDone(e)));
    const name = first(live.clientName);
    const sets = list.reduce((n, e) => n + e.sets.length, 0);
    const length = (at && chosen[at.id]) || at?.target?.rest || 60;
    const go = (e: LiveExercise) => setOpenId(e.id);

    const saveSet = (s: LiveSet, isNew: boolean) => {
        setOpenId(at!.id);      // stay here after the last planned set
        change({ set: { ...s, logId: at!.id } }, e => (e.id !== at!.id ? e : { ...e, sets: isNew ? [...e.sets, s] : e.sets.map(x => (x.id === s.id ? s : x)) }));
        if (isNew) setRest({ end: Date.now() + length * 1000, total: length });
    };
    const addExercise = async (exerciseId: string) => {
        await flush();
        if (left()) throw new Error('No connection. Try again when you have signal.');
        const r = await api.coaching.addLiveExercise(id, exerciseId);
        show(r.live); setOpenId(r.id); setSheet(null);
    };
    const dropExercise = async () => {
        try { await api.coaching.dropLiveExercise(id, at!.id); setOpenId(''); load(); } catch (e: any) { notifyDialog({ title: "Couldn't remove it", message: e.status ? e.message : 'No connection. Try again when you have signal.' }); }
    };
    const finish = async (run: () => Promise<any>) => {
        setBusy(true);
        try {
            await flush();
            if (left()) throw new Error('No connection. The sets are safe on this device. End the session when you have signal.');
            const r = await run();
            forget(id);
            if (r.sets) await notifyDialog({ title: 'Session saved', message: `${plural(r.exercises, 'exercise')}, ${plural(r.sets, 'set')}. It's in ${name}'s workouts.`, icon: <Check size={22} /> });
            onEnded();
        } catch (e: any) { setBusy(false); notifyDialog({ title: "Couldn't end it", message: e.message === 'Failed to fetch' ? 'No connection. Try again when you have signal.' : e.message }); }
    };
    const end = async () => {
        if (!sets) { if (await confirmDialog({ title: 'End without saving?', message: 'No sets are saved yet, so nothing is kept.', confirmLabel: 'End session', cancelLabel: 'Keep going', tone: 'danger', icon: <X size={22} /> })) finish(() => api.coaching.dropLive(id)); return; }
        const skipped = list.filter(e => !e.sets.length).length;
        if (await confirmDialog({ title: `End the session with ${name}?`, message: `${plural(sets, 'set')} saved.${skipped ? ` ${plural(skipped, 'exercise')} not done, left out.` : ''}`, confirmLabel: 'End session', cancelLabel: 'Keep going', icon: <Check size={22} /> })) finish(() => api.coaching.endLive(id));
    };

    return (
        <div className="w-page l-page">
            {all.length > 1 && <div className="c-scroll" style={{ marginBottom: 14 }}><Seg label="Sessions on now" value={id} onChange={onSwitch} options={all.map(x => ({ id: x.id, label: first(x.clientName) }))} /></div>}
            <header className="l-head">
                <div className="w-grow"><h1>Session with {name}</h1><p>{[live.name ?? 'No set workout', at && `exercise ${index + 1} of ${list.length}`].filter(Boolean).join(', ')}</p></div>
                <b role="timer" aria-label="Time so far">{clockOf(now + behind - Date.parse(live.startedAt))}</b>
                {resting && <span className="w-chip ok l-chip">Rest {clockOf(Math.ceil((rest.end - now) / 1000) * 1000)}</span>}
                <button className="w-btn dark" disabled={busy} onClick={end}>{busy ? 'Ending…' : 'End session'}</button>
            </header>
            {stuck && waiting > 0 && <div className="c-alert" role="status" style={{ marginBottom: 14 }}><CloudOff size={18} /> No connection. {plural(waiting, 'change')} kept on this device, sent when you're back.</div>}
            <div className="l-grid" ref={grid}>
                {at && <Card className="l-list">
                    {list.map(e => (
                        <button key={e.id} className={`l-ex${e === at ? ' on' : ''}`} aria-current={e === at ? 'step' : undefined} onClick={() => go(e)}>
                            <i className={isDone(e) ? 'on' : ''}>{isDone(e) ? <Check size={16} strokeWidth={3} /> : e === at ? <Play size={13} /> : null}</i>
                            <span><b>{e.name}</b><small>{e.sets.length && !isDone(e) ? `${e.sets.length} of ${plural(e.target?.sets ?? 1, 'set')}` : planText(e)}</small></span>
                        </button>
                    ))}
                    <button className="w-btn l-add" onClick={() => setSheet('add')}><Plus size={16} /> Add exercise</button>
                </Card>}
                {at ? (
                    <div className="l-work">
                        <ExerciseCard key={at.id} e={at} next={next || undefined} clientName={live.clientName} now={now} onSave={saveSet} onNext={() => next && go(next)} onEnd={end} onDrop={dropExercise}
                            onRemove={setId => change({ dropSet: setId }, e => ({ ...e, sets: e.sets.filter(s => s.id !== setId) }))} />
                        <RestCard rest={rest} length={length} now={now} onRest={setRest} onLength={n => setChosen({ ...chosen, [at.id]: n })} />
                        <section className="w-card l-note"><Tile icon={NotebookPen} /><div className="w-grow"><div className="c-strong">Note on this exercise</div><div className="w-sub">{at.note || `${name} sees it too`}</div></div><button className="w-btn" onClick={() => setSheet('note')}>{at.note ? 'Edit' : 'Add'}</button></section>
                    </div>
                ) : <Card className="l-none"><Empty icon={Dumbbell} title="Add the first exercise" text="Pick one from the list and start saving sets."><button className="w-btn primary" onClick={() => setSheet('add')}><Plus size={16} /> Add exercise</button></Empty></Card>}
            </div>
            {sheet === 'add' && <AddExercise onClose={() => setSheet(null)} onPick={addExercise} />}
            {sheet === 'note' && at && <NoteSheet e={at} name={name} onClose={() => setSheet(null)} onSave={note => { setOpenId(at.id); change({ noteOn: at.id, note }, e => (e.id === at.id ? { ...e, note: note || null } : e)); setSheet(null); }} />}
        </div>
    );
}

/** On Today, while a session is running. */
export function LiveBanner({ live, onOpen }: { live: LiveNow[]; onOpen: (id: string) => void }) {
    return <>{live.map(x => (
        <button key={x.id} className="c-banner l-banner" onClick={() => onOpen(x.id)}><span className="w-tile red" style={{ width: 42, height: 42 }}><Dumbbell size={20} /></span>
            <span className="w-grow"><span className="c-strong">Session with {first(x.clientName)} is on</span><span className="w-sub" style={{ display: 'block' }}>Go back to it</span></span><ArrowRight size={18} /></button>
    ))}</>;
}
