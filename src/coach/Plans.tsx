import { useCallback, useEffect, useState } from 'react';
import { CalendarX, ClipboardList, Copy, Dumbbell, Pencil, Plus, Send, Trash2, TriangleAlert, UtensilsCrossed } from 'lucide-react';
import { api } from '../services/api';
import { confirmDialog, notifyDialog } from '../components/ConfirmDialog';
import { WorkoutPlanBuilder } from '../components/WorkoutsView';
import type { WorkoutPlan } from '../types';
import { Card, Empty, iso, PageHead, plural, Seg, Tile } from '../wide/ui';
import { Face } from './parts';
import { dayMonth, daysText, kcalText, Library, look, MealPlan, PlanItem, planText, SentPlan } from './planParts';
import MealPlanEditor from './MealPlanEditor';
import SendPlan from './SendPlan';

export function useLibrary() {
    const [lib, setLib] = useState<Library | null>(null);
    const [problem, setProblem] = useState('');
    const load = useCallback(() => api.coaching.library(iso(new Date())).then((l: Library) => { setLib(l); setProblem(''); }).catch((e: Error) => setProblem(e.message)), []);
    useEffect(() => { load(); }, [load]);
    return { lib, problem, load };
}

export const Loading = ({ problem, retry }: { problem: string; retry: () => void }) => (problem
    ? <Card><Empty icon={TriangleAlert} title="Couldn't load this" text={problem}><button className="w-btn" onClick={retry}>Try again</button></Empty></Card>
    : <div className="loading-full" style={{ minHeight: 240 }}><div className="spinner" /></div>);

export async function stopPlan(p: { id: string; clientName: string }): Promise<boolean> {
    if (!await confirmDialog({ title: `Stop ${p.clientName.split(' ')[0]}'s plan?`, message: 'It disappears from their HealthWise straight away.', confirmLabel: 'Stop plan', cancelLabel: 'Keep it', tone: 'danger' })) return false;
    try { await api.coaching.stopPlan(p.id); return true; } catch (e: any) { notifyDialog({ title: "Couldn't stop it", message: e.message }); return false; }
}

type Tab = 'sent' | 'workouts' | 'meals';
type Screen = { to: 'send'; plan?: SentPlan; items?: PlanItem[]; clientId?: string } | { to: 'meal'; plan?: MealPlan } | null;

/** `start` opens the send screen at once, for a client or for a plan of theirs. */
export default function Plans({ start, onStarted }: { start?: { clientId?: string; planId?: string } | null; onStarted: () => void }) {
    const { lib, problem, load } = useLibrary();
    const [tab, setTab] = useState<Tab>('sent');
    const [screen, setScreen] = useState<Screen>(null);
    const [workout, setWorkout] = useState<WorkoutPlan | 'new' | null>(null);

    useEffect(() => {
        if (!lib || !start) return;
        setScreen({ to: 'send', plan: lib.plans.find(p => p.id === start.planId), clientId: start.clientId });
        onStarted();
    }, [lib, start]);

    const go = (s: Screen) => { setScreen(s); window.scrollTo(0, 0); };
    const back = () => { go(null); load(); };
    const remove = async (what: string, run: () => Promise<unknown>) => {
        if (!await confirmDialog({ title: `Delete this ${what}?`, message: "This can't be undone.", confirmLabel: 'Delete', tone: 'danger', icon: <Trash2 size={22} /> })) return;
        try { await run(); load(); } catch (e: any) { notifyDialog({ title: "Can't delete it yet", message: e.message }); }
    };

    if (lib && screen?.to === 'send') return <SendPlan lib={lib} editing={screen.plan} items={screen.items} clientId={screen.clientId} onReload={load} onBack={() => go(null)} onDone={() => { setTab('sent'); back(); }} />;
    if (lib && screen?.to === 'meal') return <MealPlanEditor plan={screen.plan} all={lib.mealPlans} onBack={() => go(null)} onDone={back} />;

    const today = iso(new Date());
    const running = lib?.plans.filter(p => p.endDate >= today) ?? [];
    const ended = lib?.plans.filter(p => p.endDate < today && !running.some(r => r.clientId === p.clientId)).reverse() ?? [];
    const send = <button className="w-btn primary" onClick={() => go({ to: 'send' })}><Send size={16} /> Send a plan</button>;

    const row = (p: SentPlan) => (
        <div key={p.id} className="w-line p-sent">
            <Face name={p.clientName} size={44} />
            <div className="w-grow"><div className="c-strong">{p.clientName}</div>
                <div className="w-sub">{planText(p.items)}. {p.startDate > today ? `Starts ${dayMonth(p.startDate)}` : p.endDate < today ? `Ended ${dayMonth(p.endDate)}` : `Ends ${dayMonth(p.endDate)}`}</div></div>
            {p.due > 0 && <span className={`w-chip${p.done / p.due >= .7 ? ' ok' : p.done / p.due < .4 ? ' warn' : ''}`}>{p.done} of {p.due} this week</span>}
            <div className="p-acts">
                <button className="w-iconbtn" title="Use again for others" aria-label={`Send ${p.clientName}'s plan to others`} onClick={() => go({ to: 'send', items: p.items })}><Copy size={16} /></button>
                {p.endDate >= today && <button className="w-iconbtn" title="Change" aria-label={`Change ${p.clientName}'s plan`} onClick={() => go({ to: 'send', plan: p })}><Pencil size={16} /></button>}
                {p.endDate >= today && <button className="w-iconbtn" title="Stop" aria-label={`Stop ${p.clientName}'s plan`} onClick={() => stopPlan(p).then(ok => { if (ok) load(); })}><CalendarX size={16} /></button>}
            </div>
        </div>
    );

    return (
        <div className="w-page">
            <PageHead title="Plans" sub="Workouts, meals and videos on the weekdays you choose.">
                {tab === 'workouts' ? <button className="w-btn primary" onClick={() => setWorkout('new')}><Plus size={17} /> New workout</button>
                    : tab === 'meals' ? <button className="w-btn primary" onClick={() => go({ to: 'meal' })}><Plus size={17} /> New meal plan</button> : send}
            </PageHead>
            <div className="c-tools"><Seg label="Plans" value={tab} onChange={setTab} options={[{ id: 'sent', label: 'Sent' }, { id: 'workouts', label: 'Workouts' }, { id: 'meals', label: 'Meal plans' }]} /></div>
            {!lib && <Loading problem={problem} retry={load} />}

            {lib && tab === 'sent' && (
                <div className="w-col">
                    {!running.length && <Card><Empty icon={ClipboardList} title="No plans running" text="Pick workouts, meals or videos, choose the weekdays, and send them to one client or many.">{send}</Empty></Card>}
                    {running.length > 0 && <Card title="Running">{running.map(row)}</Card>}
                    {ended.length > 0 && <Card title="Ended" sub="Last 60 days">{ended.map(row)}</Card>}
                </div>
            )}

            {lib && tab === 'workouts' && (!lib.workouts.length
                ? <Card><Empty icon={Dumbbell} title="Make your first workout" text="Your own workouts from My health show up here too."><button className="w-btn primary" onClick={() => setWorkout('new')}><Plus size={17} /> New workout</button></Empty></Card>
                : <div className="p-grid">{lib.workouts.map(w => (
                    <Card key={w.id} className="p-card">
                        <div className="p-top"><Tile icon={Dumbbell} tone="red" /><div className="w-grow"><h2>{w.name}</h2><div className="w-sub">{plural(w.exercises.length, 'exercise')}{w.clients > 0 && `, ${plural(w.clients, 'client')}`}</div></div></div>
                        <p className="w-text">{w.exercises.slice(0, 5).map(e => e.exercise?.name).join(', ')}{w.exercises.length > 5 && ` and ${w.exercises.length - 5} more`}</p>
                        <div className="p-foot"><button className="w-btn grow" onClick={() => setWorkout(w)}><Pencil size={15} /> Edit</button>
                            <button className="w-iconbtn" aria-label={`Delete ${w.name}`} onClick={() => remove('workout', () => api.workouts.plans.delete(w.id))}><Trash2 size={16} /></button></div>
                    </Card>))}</div>)}

            {lib && tab === 'meals' && (!lib.mealPlans.length
                ? <Card><Empty icon={UtensilsCrossed} title="Make your first meal plan" text="Fill in a week of meals once, then send it to as many clients as you like."><button className="w-btn primary" onClick={() => go({ to: 'meal' })}><Plus size={17} /> New meal plan</button></Empty></Card>
                : <div className="p-grid">{lib.mealPlans.map(m => (
                    <Card key={m.id} className="p-card">
                        <div className="p-top"><Tile icon={UtensilsCrossed} tone="amber" /><div className="w-grow"><h2>{m.name}</h2><div className="w-sub">{kcalText(m)}{m.clients > 0 && `, ${plural(m.clients, 'client')}`}</div></div></div>
                        <p className="w-text">{[...new Set(m.meals.map(x => x.food))].slice(0, 3).join('. ')}</p>
                        <div className="p-foot"><button className="w-btn grow" onClick={() => go({ to: 'meal', plan: m })}><Pencil size={15} /> Edit</button>
                            <button className="w-iconbtn" aria-label={`Delete ${m.name}`} onClick={() => remove('meal plan', () => api.coaching.deleteMealPlan(m.id))}><Trash2 size={16} /></button></div>
                    </Card>))}</div>)}

            {workout && <WorkoutPlanBuilder forClients editing={workout === 'new' ? undefined : workout} onClose={() => setWorkout(null)} onSaved={load} />}
        </div>
    );
}

/** A plan's rows with their weekdays, read-only. */
export const PlanRows = ({ items }: { items: PlanItem[] }) => <>{items.map(i => {
    const l = look(i.kind, i.videoKind);
    return <div key={i.refId} className="w-line"><Tile icon={l.icon} tone={l.tone} size={38} /><div className="w-grow"><div className="w-name">{i.title}</div><div className="w-sub">{daysText(i.days)}</div></div></div>;
})}</>;
