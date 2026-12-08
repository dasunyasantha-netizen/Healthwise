import { useMemo, useState } from 'react';
import { ArrowLeft, Check, Copy, Eraser } from 'lucide-react';
import { api } from '../services/api';
import { confirmDialog } from '../components/ConfirmDialog';
import { Card, PageHead, Seg } from '../wide/ui';
import { Field, Problem } from './parts';
import { MEAL, MEAL_TYPES, MealPlan, MealType, WEEK, WEEK_LONG } from './planParts';

interface Cell { food: string; kcal: string }
type Cells = Record<string, Cell>;
const at = (day: number, meal: MealType) => `${day}-${meal}`;
const NONE: Cell = { food: '', kcal: '' };
const GOALS = [['calories', 'Calories'], ['protein', 'Protein, g'], ['carbs', 'Carbs, g'], ['fat', 'Fat, g']] as const;

/** A week of meals: a grid on big screens, one day at a time on phones. */
export default function MealPlanEditor({ plan, all, onBack, onDone }: { plan?: MealPlan; all: MealPlan[]; onBack: () => void; onDone: () => void }) {
    const [name, setName] = useState(plan?.name ?? '');
    const [note, setNote] = useState(plan?.note ?? '');
    const [goals, setGoals] = useState<Record<string, string>>(() => Object.fromEntries(GOALS.map(([k]) => [k, plan?.[k] ? String(plan[k]) : ''])));
    const [cells, setCells] = useState<Cells>(() => Object.fromEntries((plan?.meals ?? []).map(m => [at(m.weekday, m.mealType), { food: m.food, kcal: m.calories == null ? '' : String(m.calories) }])));
    const [day, setDay] = useState('1');                                           // phones
    const [spot, setSpot] = useState<{ day: number; meal: MealType } | null>(null); // the box last tapped
    const [dirty, setDirty] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');

    const get = (d: number, m: MealType) => cells[at(d, m)] ?? NONE;
    const put = (changes: Cells) => { setCells(c => ({ ...c, ...changes })); setDirty(true); };
    const total = (d: number) => MEAL_TYPES.reduce((n, m) => n + (get(d, m).food.trim() ? Number(get(d, m).kcal) || 0 : 0), 0);

    // Meals used before, in any plan, with the ones for this time of day first
    const saved = useMemo(() => {
        const seen = new Map<string, Cell & { meal: string }>();
        for (const [k, c] of Object.entries(cells)) if (c.food.trim()) seen.set(c.food.trim().toLowerCase(), { ...c, meal: k.split('-')[1] });
        for (const p of all) for (const m of p.meals) if (!seen.has(m.food.toLowerCase())) seen.set(m.food.toLowerCase(), { food: m.food, kcal: m.calories == null ? '' : String(m.calories), meal: m.mealType });
        return [...seen.values()].sort((a, b) => Number(b.meal === spot?.meal) - Number(a.meal === spot?.meal)).slice(0, 16);
    }, [cells, all, spot?.meal]);

    const save = async () => {
        setBusy(true); setProblem('');
        const meals = [1, 2, 3, 4, 5, 6, 7].flatMap(weekday => MEAL_TYPES.map(mealType => ({ weekday, mealType, food: get(weekday, mealType).food, calories: get(weekday, mealType).kcal || null }))).filter(m => m.food.trim());
        const data = { name, note, ...Object.fromEntries(GOALS.map(([k]) => [k, goals[k] || null])), meals };
        try { await (plan ? api.coaching.updateMealPlan(plan.id, data) : api.coaching.addMealPlan(data)); onDone(); } catch (e: any) { setProblem(e.message); setBusy(false); }
    };
    const leave = async () => { if (!dirty || await confirmDialog({ title: 'Leave without saving?', confirmLabel: 'Leave', cancelLabel: 'Keep editing', tone: 'danger' })) onBack(); };

    const box = (d: number, m: MealType) => {
        const c = get(d, m);
        const label = `${MEAL[m].label} on ${WEEK_LONG[d - 1]}`;
        return (
            <div key={at(d, m)} className={`m-box${spot?.day === d && spot.meal === m ? ' on' : ''}`} onFocus={() => setSpot({ day: d, meal: m })}>
                <textarea value={c.food} maxLength={200} aria-label={label} placeholder={d === 1 && m === 'breakfast' ? 'String hoppers, dhal, egg' : ''} onChange={e => put({ [at(d, m)]: { ...c, food: e.target.value } })} />
                <label><input type="number" inputMode="numeric" min={0} max={9999} value={c.kcal} aria-label={`Calories, ${label}`} placeholder="0" onChange={e => put({ [at(d, m)]: { ...c, kcal: e.target.value } })} /> kcal</label>
            </div>
        );
    };
    const now = spot && get(spot.day, spot.meal);

    return (
        <div className="w-page">
            <button className="w-link c-back" onClick={leave}><ArrowLeft size={17} /> Plans</button>
            <PageHead title={plan ? plan.name : 'New meal plan'} sub={plan?.clients ? 'Changes reach your clients as soon as you save.' : 'Fill in the week, then send it from Plans.'}>
                <button className="w-btn primary" disabled={busy || !name.trim()} onClick={save}><Check size={17} /> {busy ? 'Saving…' : 'Save'}</button>
            </PageHead>
            <Problem text={problem} />
            <div className="w-col">
                <Card className="m-name"><Field label="Name"><input className="input" value={name} maxLength={80} placeholder="Lean and strong" onChange={e => { setName(e.target.value); setDirty(true); }} /></Field></Card>

                <Card>
                    <div className="m-day"><Seg label="Day" value={day} onChange={d => { setDay(d); setSpot(null); }} options={WEEK.map((d, i) => ({ id: String(i + 1), label: d }))} />
                        {MEAL_TYPES.map(m => <div key={m}><span className="m-meal">{MEAL[m].label}</span>{box(Number(day), m)}</div>)}
                        <div className="m-total"><span>{WEEK_LONG[Number(day) - 1]} total</span><b>{total(Number(day)).toLocaleString()} kcal</b></div></div>
                    <div className="m-week">
                        <span />{WEEK.map(d => <b key={d}>{d}</b>)}
                        {MEAL_TYPES.map(m => [<span key={m} className="m-meal">{MEAL[m].label}</span>, ...WEEK.map((_, i) => box(i + 1, m))])}
                        <span className="m-meal">Total</span>{WEEK.map((d, i) => <b key={d}>{total(i + 1) ? total(i + 1).toLocaleString() : ''}</b>)}
                    </div>
                    <div className="m-tools">
                        {spot ? <>
                            <span><b>{MEAL[spot.meal].label}, {WEEK_LONG[spot.day - 1]}</b></span>
                            <button className="w-btn" disabled={!now?.food.trim()} onClick={() => put(Object.fromEntries(WEEK.map((_, i) => [at(i + 1, spot.meal), { ...now! }])))}><Copy size={15} /> Same every day</button>
                            <button className="w-btn" onClick={() => put(Object.fromEntries(WEEK.flatMap((_, i) => MEAL_TYPES.map(m => [at(i + 1, m), { ...get(spot.day, m) }]))))}><Copy size={15} /> Copy {WEEK_LONG[spot.day - 1]} to all days</button>
                            <button className="w-btn" disabled={!now?.food && !now?.kcal} onClick={() => put({ [at(spot.day, spot.meal)]: NONE })}><Eraser size={15} /> Clear</button>
                        </> : <span>Tap a box to fill it in, copy it or pick a saved meal.</span>}
                    </div>
                </Card>

                <div className="c-two">
                    {saved.length > 0 && <Card title="Saved meals" sub={spot ? `Tap one to use it for ${MEAL[spot.meal].label.toLowerCase()} on ${WEEK_LONG[spot.day - 1]}` : 'Tap a box above, then a meal'}>
                        <div className="m-saved">{saved.map(s => <button key={s.food} disabled={!spot} onClick={() => spot && put({ [at(spot.day, spot.meal)]: { food: s.food, kcal: s.kcal } })}>{s.food}</button>)}</div></Card>}
                    <Card title="For your clients" sub="Optional">
                        <div className="m-goals">{GOALS.map(([k, label]) => <Field key={k} label={label}><input className="input" type="number" inputMode="numeric" min={1} max={9999} value={goals[k]} onChange={e => { setGoals({ ...goals, [k]: e.target.value }); setDirty(true); }} /></Field>)}</div>
                        <Field label="Note"><textarea className="input" rows={2} maxLength={500} value={note} placeholder="Drink water before each meal." onChange={e => { setNote(e.target.value); setDirty(true); }} /></Field>
                    </Card>
                </div>
            </div>
        </div>
    );
}
