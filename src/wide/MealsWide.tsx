import { useState } from 'react';
import { Apple, Coffee, GlassWater, Pencil, Plus, Soup, Trash2, Utensils, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import { format } from 'date-fns';
import { api } from '../services/api';
import { confirmDialog, notifyDialog } from '../components/ConfirmDialog';
import { MealLog } from '../types';
import { Card, clock, dayTitle, Empty, HUE, PageHead, plural, Ring, Seg, Tile, WeekStrip } from './ui';
import { FastingCard, FastingPage } from './FastingCard';
import { useFasting } from './useFasting';

const ICONS: Record<string, LucideIcon> = { breakfast: Coffee, lunch: Utensils, dinner: Soup, snack: Apple, other: UtensilsCrossed };
const GLASS = 250;

export default function MealsWide({ tab, setTab, date, setDate, meals, reload, onNew, onEdit }: {
    tab: 'log' | 'fasting'; setTab: (t: 'log' | 'fasting') => void;
    date: string; setDate: (d: string) => void;
    meals: MealLog[]; reload: () => Promise<void>;
    onNew: () => void; onEdit: (m: MealLog) => void;
}) {
    const fasting = useFasting();
    const sum = (key: 'calories' | 'protein' | 'carbs' | 'fat' | 'waterMl', list = meals) => list.reduce((n, m) => n + (m[key] || 0), 0);

    // Glasses tapped here are kept in one "Water" entry for the day, so the phone log stays tidy
    const isWater = (m: MealLog) => m.foodItems === 'Water' && m.mealType === 'other';
    const food = meals.filter(m => !isWater(m));
    const waterEntry = meals.find(isWater);
    const water = sum('waterMl');
    const fromElsewhere = water - (waterEntry?.waterMl || 0);
    const full = Math.floor(water / GLASS);
    const [savingWater, setSavingWater] = useState(false);

    const setGlasses = async (count: number) => {
        if (savingWater) return;
        const ml = Math.max(0, count * GLASS - fromElsewhere);
        setSavingWater(true);
        try {
            if (waterEntry) await (ml ? api.meals.update(waterEntry.id, { waterMl: ml }) : api.meals.delete(waterEntry.id));
            else if (ml) await api.meals.create({ date, time: format(new Date(), 'HH:mm'), mealType: 'other', foodItems: 'Water', waterMl: ml });
            await reload();
        } catch {
            notifyDialog({ title: "Couldn't save the water", message: 'Please check your connection and try again.' });
        } finally { setSavingWater(false); }
    };

    const macros = [
        { name: 'Protein', grams: sum('protein'), energy: sum('protein') * 4, color: HUE.red },
        { name: 'Carbs', grams: sum('carbs'), energy: sum('carbs') * 4, color: HUE.blue },
        { name: 'Fat', grams: sum('fat'), energy: sum('fat') * 9, color: HUE.amber },
    ];
    const energy = macros.reduce((n, m) => n + m.energy, 0);

    return (
        <div className="w-page">
            <PageHead title="Meals" sub={tab === 'log' ? dayTitle(date) : 'Your fasting'}>
                <Seg label="Meals section" value={tab} onChange={setTab} options={[{ id: 'log', label: 'Food' }, { id: 'fasting', label: 'Fasting' }]} />
                {tab === 'log' && <button className="w-btn primary" onClick={onNew}><Plus size={18} /> Log a meal</button>}
            </PageHead>

            {tab === 'fasting' ? <FastingPage fasting={fasting} /> : (
                <>
                    <WeekStrip date={date} onChange={setDate} />
                    <div className="w-grid w-split">
                        <div className="w-col">
                            {!food.length && <Card><Empty icon={UtensilsCrossed} title="No meals logged" text="Add what you ate and your totals fill in on the right.">
                                <button className="w-btn" onClick={onNew}><Plus size={16} /> Log a meal</button></Empty></Card>}
                            {food.length > 0 && (
                                <div className="w-meals">
                                    {food.map(m => (
                                        <Card key={m.id} className="w-meal">
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                                <Tile icon={ICONS[m.mealType] ?? UtensilsCrossed} tone="amber" />
                                                <div><div className="w-name" style={{ textTransform: 'capitalize' }}>{m.mealType}</div><div className="w-sub">{clock(m.time)}</div></div>
                                            </div>
                                            <h3>{m.foodItems}</h3>
                                            <p className="w-text">{[
                                                m.calories && `${m.calories} kcal`, m.protein && `${m.protein} g protein`, m.carbs && `${m.carbs} g carbs`,
                                                m.fat && `${m.fat} g fat`, m.waterMl && `${m.waterMl} ml water`,
                                            ].filter(Boolean).join(', ') || 'No numbers added'}</p>
                                            {m.notes && <p className="w-text" style={{ marginTop: 6 }}>{m.notes}</p>}
                                            <div className="w-row-actions">
                                                <button className="w-btn grow" onClick={() => onEdit(m)}><Pencil size={16} /> Edit</button>
                                                <button className="w-iconbtn" title="Delete meal" aria-label={`Delete ${m.foodItems}`} onClick={async () => {
                                                    if (!await confirmDialog({ title: 'Delete this meal?', message: "This can't be undone.", confirmLabel: 'Delete', tone: 'danger', icon: <Trash2 size={22} /> })) return;
                                                    await api.meals.delete(m.id);
                                                    reload();
                                                }}><Trash2 size={17} /></button>
                                            </div>
                                        </Card>
                                    ))}
                                </div>
                            )}
                            <Card title="Water" sub="Tap a glass, 250 ml each" side={<span className="w-name">{(water / 1000).toLocaleString(undefined, { maximumFractionDigits: 2 })} litres</span>}>
                                <div className="w-glasses">
                                    {Array.from({ length: Math.max(8, Math.ceil((full + 1) / 8) * 8) }, (_, i) => (
                                        <button key={i} className={i < full ? 'on' : ''} aria-pressed={i < full} aria-label={plural(i + 1, 'glass').replace('glasss', 'glasses')} aria-busy={savingWater}
                                            onClick={() => setGlasses(i + 1 === full ? i : i + 1)}><GlassWater size={21} /></button>
                                    ))}
                                </div>
                            </Card>
                        </div>

                        <div className="w-col">
                            <Card title={date === format(new Date(), 'yyyy-MM-dd') ? 'Today so far' : 'Day total'}>
                                <div style={{ display: 'flex', justifyContent: 'center', padding: '4px 0 6px' }}>
                                    <Ring size={190} stroke={16} parts={macros.map(m => ({ share: energy ? m.energy / energy : 0, color: m.color }))}>
                                        <b style={{ fontSize: 38 }}>{Math.round(sum('calories')).toLocaleString()}</b>kcal
                                    </Ring>
                                </div>
                                {macros.map(m => {
                                    const share = energy ? Math.round((m.energy / energy) * 100) : 0;
                                    return (
                                        <div key={m.name} className="w-macro">
                                            <div>{m.name}<span>{Math.round(m.grams)} g{energy > 0 && `, ${share}%`}</span></div>
                                            <div className="w-bar"><i style={{ width: `${share}%`, background: m.color }} /></div>
                                        </div>
                                    );
                                })}
                            </Card>
                            <FastingCard fasting={fasting} onOpen={() => setTab('fasting')} />
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}
