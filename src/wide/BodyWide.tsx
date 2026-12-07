import { useState, type ReactNode } from 'react';
import { addMonths, format, parseISO } from 'date-fns';
import { Activity, AlertTriangle, HeartPulse, Pencil, Plus, Ruler, Scale, Trash2 } from 'lucide-react';
import { HealthMeasurement } from '../types';
import { Card, Empty, HUE, iso, PageHead, round1, Seg, signed, Stat, TrendChart } from './ui';
import { ago, Change } from './HomeWide';

type Key = keyof HealthMeasurement;
type Range = '3' | '6' | '12' | 'all';

const ROWS: { key: Key; label: string; unit: string }[] = [
    { key: 'weight', label: 'Weight', unit: 'kg' },
    { key: 'bmi', label: 'BMI', unit: '' },
    { key: 'bodyFatPercentage', label: 'Body fat', unit: '%' },
    { key: 'waist', label: 'Waist', unit: 'cm' },
    { key: 'hip', label: 'Hip', unit: 'cm' },
    { key: 'chest', label: 'Chest', unit: 'cm' },
    { key: 'neck', label: 'Neck', unit: 'cm' },
    { key: 'leftArm', label: 'Left arm', unit: 'cm' },
    { key: 'rightArm', label: 'Right arm', unit: 'cm' },
    { key: 'leftThigh', label: 'Left thigh', unit: 'cm' },
    { key: 'rightThigh', label: 'Right thigh', unit: 'cm' },
    { key: 'restingHeartRate', label: 'Resting heart rate', unit: 'bpm' },
    { key: 'systolicBp', label: 'Blood pressure', unit: '' },
    { key: 'spo2', label: 'Blood oxygen', unit: '%' },
    { key: 'bodyTemperature', label: 'Temperature', unit: '°C' },
    { key: 'fastingGlucose', label: 'Fasting glucose', unit: 'mmol/L' },
];

export default function BodyWide({ list, loaded, overdue, onNew, onEdit, onDelete }: {
    list: HealthMeasurement[]; loaded: boolean; overdue?: string;   // newest first
    onNew: () => void; onEdit: (m: HealthMeasurement) => void; onDelete: (m: HealthMeasurement) => void;
}) {
    const [range, setRange] = useState<Range>('3');
    const [all, setAll] = useState(false);

    // Each measurement may only fill some boxes, so look back for the newest and the one before it
    const two = (key: Key) => list.filter(m => m[key] != null) as HealthMeasurement[];
    const value = (key: Key) => two(key)[0]?.[key] as number | undefined;
    const change = (key: Key) => { const [a, b] = two(key); return a && b ? round1((a[key] as number) - (b[key] as number)) : null; };
    const since = (key: Key, unit: string): ReactNode => {
        const c = change(key);
        return c == null ? 'First entry' : c === 0 ? 'Same as last time' : `${Math.abs(c)}${unit && ` ${unit}`} ${c < 0 ? 'down' : 'up'} since last time`;
    };

    const oldest = [...list].reverse();
    const from = range === 'all' ? '' : iso(addMonths(new Date(), -Number(range)));
    const shown = oldest.filter(m => m.date >= from);
    const weights = shown.filter(m => m.weight != null);
    const bmi = value('bmi');
    const latest = list[0];
    const waist = value('waist'), hip = value('hip');
    const scaleAt = (n: number) => `${((Math.min(Math.max(n, 14), 40) - 14) / 26) * 100}%`;
    const history = all ? list : list.slice(0, 5);

    return (
        <div className="w-page">
            <PageHead title="Body" sub={latest ? `Last measured ${ago(latest.date)}` : 'See your body change over time'}>
                <button className="w-btn primary" onClick={onNew}><Plus size={18} /> Add measurement</button>
            </PageHead>

            {!latest ? loaded && (
                <Card><Empty icon={Ruler} title="No measurements yet" text="Start with your weight. You can add waist, blood pressure and more any time.">
                    <button className="w-btn" onClick={onNew}><Plus size={16} /> Add your first measurement</button></Empty></Card>
            ) : (
                <>
                    {overdue && (
                        <div className="w-card" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 20px', marginBottom: 18, background: '#FBF0D9', borderColor: '#EBD7A8' }}>
                            <AlertTriangle size={20} color="#8A5A0C" style={{ flexShrink: 0 }} /><span className="w-name">{overdue}</span>
                        </div>
                    )}
                    <div className="w-stats">
                        <Stat label="Weight" icon={Scale} tone="gold" value={value('weight') ?? '–'} unit="kg" note={value('weight') ? since('weight', 'kg') : 'Not logged yet'} />
                        <Stat label="BMI" icon={Activity} tone="green" value={bmi?.toFixed(1) ?? '–'} note={bmi ? 'Healthy range is 18.5 to 24.9' : 'Needs weight and height'} />
                        <Stat label="Waist" icon={Ruler} tone="amber" value={waist ?? '–'} unit="cm" note={waist ? since('waist', 'cm') : 'Not logged yet'} />
                        <Stat label="Resting heart rate" icon={HeartPulse} tone="red" value={value('restingHeartRate') ?? '–'} unit="bpm" note={value('restingHeartRate') ? since('restingHeartRate', '') : 'Not logged yet'} />
                    </div>

                    <div className="w-grid w-body">
                        <div className="w-col">
                            <Card title="Weight" sub="In kg" side={<Seg label="Chart range" value={range} onChange={setRange} options={[{ id: '3', label: '3 months' }, { id: '6', label: '6 months' }, { id: '12', label: 'Year' }, { id: 'all', label: 'All' }]} />}>
                                {weights.length >= 2 && <div style={{ margin: '-6px 0 8px' }}><Change from={weights[0].weight!} to={weights[weights.length - 1].weight!} unit="kg" /></div>}
                                <TrendChart data={shown} unit="kg" height={270} series={[{ key: 'weight', label: 'Weight', color: HUE.red }]} />
                            </Card>
                            <div className="w-two">
                                <Card title="Waist" sub="In cm"><TrendChart data={shown} unit="cm" height={170} series={[{ key: 'waist', label: 'Waist', color: HUE.amber }]} /></Card>
                                <Card title="Resting heart rate" sub="Beats a minute"><TrendChart data={shown} unit="bpm" height={170} series={[{ key: 'restingHeartRate', label: 'Heart rate', color: HUE.blue }]} /></Card>
                                <Card title="Blood pressure" sub="In mmHg. Normal is below 120 / 80."><TrendChart data={shown} unit="mmHg" height={170} series={[{ key: 'systolicBp', label: 'Upper', color: HUE.red }, { key: 'diastolicBp', label: 'Lower', color: HUE.blue }]} /></Card>
                                <Card title="Body fat" sub="Percent of weight"><TrendChart data={shown} unit="%" height={170} series={[{ key: 'bodyFatPercentage', label: 'Body fat', color: HUE.green }]} /></Card>
                            </div>
                        </div>

                        <div className="w-col">
                            {bmi != null && (
                                <Card title="BMI" side={<span className={`w-chip ${bmi >= 18.5 && bmi < 25 ? 'ok' : 'warn'}`}>{bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Healthy' : bmi < 30 ? 'Overweight' : 'Obese'}</span>}>
                                    <div className="w-scale" aria-hidden="true"><i /><i className="ok" /><i /><i /><b style={{ left: scaleAt(bmi) }} /></div>
                                    <div className="w-scale-labels">{[18.5, 25, 30].map(n => <span key={n} style={{ left: scaleAt(n) }}>{n}</span>)}</div>
                                    {value('weight') && <p className="w-text" style={{ marginTop: 10 }}>A healthy weight for your height is {healthyRange(value('weight')!, bmi)}.</p>}
                                </Card>
                            )}
                            <Card title="All measurements" sub="Change is since the one before">
                                <table className="w-table"><tbody>
                                    {ROWS.filter(r => value(r.key) != null).map(r => {
                                        const c = r.key === 'systolicBp' ? null : change(r.key);
                                        return (
                                            <tr key={r.key}><td>{r.label}</td>
                                                <td>{r.key === 'systolicBp' ? `${value('systolicBp')} / ${two('systolicBp')[0].diastolicBp ?? '–'}` : r.key === 'bmi' ? bmi!.toFixed(1) : `${value(r.key)}${r.unit === '%' ? '%' : r.unit && ` ${r.unit}`}`}</td>
                                                <td>{c == null ? '' : signed(c)}</td></tr>
                                        );
                                    })}
                                    {waist && hip ? <tr><td>Waist to hip</td><td>{(waist / hip).toFixed(2)}</td><td /></tr> : null}
                                </tbody></table>
                            </Card>
                            <Card title="History" side={list.length > 5 && <button className="w-link" onClick={() => setAll(a => !a)}>{all ? 'Show less' : `Show all ${list.length}`}</button>}>
                                {history.map(m => (
                                    <div key={m.id} className="w-line">
                                        <div className="w-grow">
                                            <div className="w-name">{format(parseISO(m.date), 'd MMMM yyyy')}</div>
                                            <div className="w-sub">{[m.weight && `${m.weight} kg`, m.waist && `${m.waist} cm waist`, m.restingHeartRate && `${m.restingHeartRate} bpm`].filter(Boolean).join(', ') || 'Other measurements'}</div>
                                        </div>
                                        <button className="w-del" aria-label="Edit" onClick={() => onEdit(m)}><Pencil size={16} /></button>
                                        <button className="w-del" aria-label="Delete" onClick={() => onDelete(m)}><Trash2 size={16} /></button>
                                    </div>
                                ))}
                            </Card>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}

// Height isn't always on the newest entry, so work it out from weight and BMI
function healthyRange(weight: number, bmi: number): string {
    const h2 = weight / bmi;
    return `${Math.ceil(18.5 * h2)} to ${Math.floor(24.9 * h2)} kg`;
}
