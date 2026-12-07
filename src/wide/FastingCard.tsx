import { useState } from 'react';
import { format, isToday } from 'date-fns';
import { Play, Timer, Trash2 } from 'lucide-react';
import { confirmDialog } from '../components/ConfirmDialog';
import { FastingSession } from '../types';
import { Card, Empty, HUE, plural, Ring, Stat } from './ui';
import { FAST_HOURS, type Fasting } from './useFasting';

const when = (d: Date) => format(d, isToday(d) ? "h:mm aaa" : 'EEE h:mm aaa');
const hoursOf = (s: FastingSession) => s.endTime ? (new Date(s.endTime).getTime() - new Date(s.startTime).getTime()) / 3600000 : 0;

export function FastingCard({ fasting, big, onOpen }: { fasting: Fasting; big?: boolean; onOpen?: () => void }) {
    const [hours, setHours] = useState(16);
    const { active, elapsed, share, busy } = fasting;
    const side = active ? <span className="w-chip">{active.targetHours} hour goal</span>
        : onOpen && <button className="w-link" onClick={onOpen}>History</button>;

    if (!active) return (
        <Card title="Fasting" sub="How long do you want to fast?" side={side}>
            <div className="w-hours">
                {FAST_HOURS.map(h => <button key={h} className={h === hours ? 'on' : ''} aria-pressed={h === hours} onClick={() => setHours(h)}>{h}h</button>)}
            </div>
            <button className="w-btn" style={{ width: '100%' }} disabled={busy} onClick={() => fasting.start(hours)}><Play size={16} /> Start a {hours} hour fast</button>
        </Card>
    );

    const start = new Date(active.startTime);
    const goal = new Date(start.getTime() + active.targetHours * 3600000);
    const h = Math.floor(elapsed / 3600000), m = Math.floor(elapsed / 60000) % 60;
    return (
        <Card title="Fasting" side={side}>
            <div className="w-fast">
                <Ring size={big ? 220 : 148} stroke={big ? 17 : 13} parts={[{ share, color: HUE.green }]}>
                    <b style={big ? { fontSize: 34 } : undefined}>{h}h {String(m).padStart(2, '0')}m</b>of {active.targetHours} hours
                </Ring>
                <dl>
                    <dt>Started</dt><dd>{when(start)}</dd>
                    <dt>{share >= 1 ? 'Goal reached at' : 'Eat after'}</dt><dd>{when(goal)}</dd>
                    <div className="w-row-actions">
                        <button className={`w-btn grow ${share >= 1 ? 'primary' : ''}`} disabled={busy} onClick={fasting.end}>End fast</button>
                        {big && <button className="w-btn" disabled={busy} onClick={async () => {
                            if (await confirmDialog({ title: 'Cancel this fast?', message: "It won't count in your fasting totals.", confirmLabel: 'Cancel fast', cancelLabel: 'Keep going', tone: 'danger', icon: <Timer size={22} /> })) fasting.cancel();
                        }}>Cancel</button>}
                    </div>
                </dl>
            </div>
        </Card>
    );
}

export function FastingPage({ fasting }: { fasting: Fasting }) {
    const done = fasting.history.filter(s => s.status === 'completed');
    const hours = done.reduce((n, s) => n + hoursOf(s), 0);
    const longest = done.reduce((n, s) => Math.max(n, hoursOf(s)), 0);
    const days = new Set(done.map(s => format(new Date(s.startTime), 'yyyy-MM-dd'))).size;
    const months = [...new Set(fasting.history.map(s => format(new Date(s.startTime), 'MMMM yyyy')))];
    return (
        <>
            <div className="w-stats">
                <Stat label="Fasts finished" value={done.length} icon={Timer} tone="green" note={`On ${plural(days, 'day')}`} />
                <Stat label="Total hours" value={Math.round(hours).toLocaleString()} unit="hours" icon={Timer} tone="gold" note="All time" />
                <Stat label="Average fast" value={done.length ? (hours / done.length).toFixed(1) : '0'} unit="hours" icon={Timer} tone="blue" note="Finished fasts" />
                <Stat label="Longest fast" value={longest.toFixed(1)} unit="hours" icon={Timer} tone="amber" note="Your record" />
            </div>
            <div className="w-grid w-two">
                <FastingCard fasting={fasting} big />
                <Card title="History">
                    {!fasting.history.length && <Empty icon={Timer} title="No fasts yet" text="Finished fasts are listed here." />}
                    {months.map(month => (
                        <div key={month} style={{ marginBottom: 18 }}>
                            <div className="w-sub" style={{ fontWeight: 600, marginBottom: 10 }}>{month}</div>
                            {fasting.history.filter(s => format(new Date(s.startTime), 'MMMM yyyy') === month).map(s => (
                                <div key={s.id} className="w-line">
                                    <div className="w-grow">
                                        <div className="w-name">{format(new Date(s.startTime), 'EEEE d MMMM')}</div>
                                        <div className="w-sub">{hoursOf(s).toFixed(1)} of {s.targetHours} hours</div>
                                    </div>
                                    <span className={`w-chip ${s.status === 'completed' ? 'ok' : ''}`}>{s.status === 'completed' ? 'Finished' : 'Cancelled'}</span>
                                    <button className="w-del" aria-label="Delete this fast" onClick={async () => {
                                        if (await confirmDialog({ title: 'Delete this fast?', message: "This can't be undone.", confirmLabel: 'Delete', tone: 'danger', icon: <Trash2 size={22} /> })) fasting.remove(s.id);
                                    }}><Trash2 size={16} /></button>
                                </div>
                            ))}
                        </div>
                    ))}
                </Card>
            </div>
        </>
    );
}
