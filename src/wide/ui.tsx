import { useEffect, useRef, useState, type ElementType, type ReactNode } from 'react';
import { addDays, addWeeks, format, isSameWeek, parseISO, startOfWeek } from 'date-fns';
import { ChevronLeft, ChevronRight, ExternalLink, Play } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DatePicker } from '../components/DatePicker';

// Chart colours, in an order that stays readable for colour-blind people.
export const HUE = { red: '#B3322B', blue: '#3D6FB0', amber: '#D08A1E', green: '#1F8A70' };
export type Tone = 'red' | 'blue' | 'amber' | 'green' | 'gold';

export const iso = (d: Date) => format(d, 'yyyy-MM-dd');
export const round1 = (n: number) => Math.round(n * 10) / 10;
export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');
export const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
export const clock = (hhmm?: string | null) => {
    if (!hhmm || !/^\d{1,2}:\d{2}/.test(hhmm)) return '';
    const [h, m] = hhmm.split(':').map(Number);
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};

export function PageHead({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
    return (
        <header className="w-head">
            <div className="w-head-text">
                <h1>{title}</h1>
                {sub && <p>{sub}</p>}
            </div>
            {children && <div className="w-head-actions">{children}</div>}
        </header>
    );
}

export function Card({ title, sub, side, className = '', area, children }: {
    title?: ReactNode; sub?: ReactNode; side?: ReactNode; className?: string; area?: string; children?: ReactNode;
}) {
    return (
        <section className={`w-card ${className}`} style={area ? { gridArea: area } : undefined}>
            {title && (
                <div className="w-card-head">
                    <div style={{ minWidth: 0 }}><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
                    {side}
                </div>
            )}
            {children}
        </section>
    );
}

export function Tile({ icon: Icon, tone = 'gold', size = 42 }: { icon: ElementType; tone?: Tone; size?: number }) {
    return <span className={`w-tile ${tone}`} style={{ width: size, height: size }}><Icon size={Math.round(size * 0.46)} /></span>;
}

export function Stat({ label, value, unit, note, icon, tone }: {
    label: string; value: ReactNode; unit?: string; note?: ReactNode; icon: ElementType; tone: Tone;
}) {
    return (
        <section className="w-card w-stat">
            <div className="w-stat-top"><span>{label}</span><Tile icon={icon} tone={tone} size={36} /></div>
            <div className="w-stat-value">{value}{unit && <small>{unit}</small>}</div>
            <div className="w-stat-note">{note || ' '}</div>
        </section>
    );
}

export function Seg<T extends string>({ value, options, onChange, label, className = '' }: {
    value: T; options: { id: T; label: ReactNode }[]; onChange: (v: T) => void; label: string; className?: string;
}) {
    return (
        <div className={`w-seg ${className}`} role="group" aria-label={label}>
            {options.map(o => (
                <button type="button" key={o.id} className={o.id === value ? 'on' : ''} aria-pressed={o.id === value} onClick={() => onChange(o.id)}>{o.label}</button>
            ))}
        </div>
    );
}

export function Empty({ icon, title, text, children }: { icon: ElementType; title: string; text?: string; children?: ReactNode }) {
    return (
        <div className="w-empty">
            <Tile icon={icon} size={52} />
            <h3>{title}</h3>
            {text && <p>{text}</p>}
            {children}
        </div>
    );
}

/** A ring made of one or more coloured parts. Each part is a share of the whole (0 to 1). */
export function Ring({ parts, size = 150, stroke = 13, children }: {
    parts: { share: number; color: string }[]; size?: number; stroke?: number; children?: ReactNode;
}) {
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const gap = parts.filter(p => p.share > 0).length > 1 ? 3 : 0;
    let start = 0;
    return (
        <div className="w-ring" style={{ width: size, height: size }}>
            <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }} aria-hidden="true">
                <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--w-track)" strokeWidth={stroke} />
                {parts.map((p, i) => {
                    const len = Math.max(0, Math.min(1, p.share) * c - gap);
                    const at = start;
                    start += p.share * c;
                    return len > 0 && (
                        <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={p.color} strokeWidth={stroke}
                            strokeLinecap={gap ? 'butt' : 'round'} strokeDasharray={`${len} ${c}`} strokeDashoffset={-at} />
                    );
                })}
            </svg>
            <div className="w-ring-mid">{children}</div>
        </div>
    );
}

// ─── CHARTS ──────────────────────────────────────────────────────────────────

function niceTicks(lo: number, hi: number, count = 4): number[] {
    if (lo === hi) { lo -= 1; hi += 1; }
    const raw = (hi - lo) / (count - 1);
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) ?? raw;
    const out: number[] = [];
    for (let v = Math.floor(lo / step) * step; v < hi + step; v += step) out.push(Math.round(v * 100) / 100);
    return out;
}

const tick = { fontSize: 12, fill: 'var(--color-text-2)' };
const tipStyle = {
    contentStyle: { fontSize: 13, padding: '8px 12px', borderRadius: 12, border: '1px solid var(--color-border)', boxShadow: '0 8px 24px rgba(60,40,10,.12)' },
    labelStyle: { color: 'var(--color-text-2)', marginBottom: 2 },
    itemStyle: { color: 'var(--color-text)', fontWeight: 700, padding: 0 },
};

export interface Series { key: string; label: string; color: string }

/** Values over time, spaced by real dates, with the newest value written at the end of each line. */
export function TrendChart({ data, series, unit, height = 220 }: {
    data: ({ date: string } & Record<string, any>)[]; series: Series[]; unit: string; height?: number;
}) {
    const rows = data.filter(d => series.some(s => d[s.key] != null)).map(d => ({ ...d, t: parseISO(d.date).getTime() } as Record<string, any>));
    if (rows.length < 2) return <div className="w-chart-empty" style={{ height }}>{rows.length ? 'One more entry and your chart starts here.' : 'Nothing logged yet.'}</div>;
    const values = rows.flatMap(r => series.map(s => r[s.key]).filter((v: any) => v != null)) as number[];
    const ticks = niceTicks(Math.min(...values), Math.max(...values));
    const first = rows[0].t, last = rows[rows.length - 1].t;
    const lastIndex = (key: string) => rows.reduce((at, r, i) => (r[key] != null ? i : at), -1);

    return (
        <div>
            <ResponsiveContainer width="100%" height={height}>
                <LineChart data={rows} margin={{ top: 10, right: 46, left: -14, bottom: 0 }}>
                    <CartesianGrid stroke="var(--color-border-light)" vertical={false} />
                    <XAxis dataKey="t" type="number" scale="time" domain={[first, last]} ticks={first === last ? [first] : [first, (first + last) / 2, last]}
                        tickFormatter={t => format(t, 'd MMM')} tick={tick} tickLine={false} axisLine={false} tickMargin={8} interval={0} />
                    <YAxis ticks={ticks} domain={[ticks[0], ticks[ticks.length - 1]]} tick={tick} tickLine={false} axisLine={false} />
                    <Tooltip {...tipStyle} cursor={{ stroke: 'var(--color-border)' }} labelFormatter={t => format(Number(t), 'd MMMM yyyy')}
                        formatter={(v: any, name: any) => [`${v} ${unit}`, name]} />
                    {series.map(s => {
                        const end = lastIndex(s.key);
                        return (
                            <Line key={s.key} type="linear" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} connectNulls
                                isAnimationActive={false} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }}
                                dot={(p: any) => p.index !== end ? <g key={p.index} /> : (
                                    <g key={p.index}>
                                        <circle cx={p.cx} cy={p.cy} r={5} fill={s.color} stroke="#fff" strokeWidth={2} />
                                        <text x={p.cx + 10} y={p.cy + 4} fontSize={13} fontWeight={700} fill="var(--color-text)">{rows[end][s.key]}</text>
                                    </g>
                                )} />
                        );
                    })}
                </LineChart>
            </ResponsiveContainer>
            {series.length > 1 && (
                <div className="w-legend">{series.map(s => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}</div>
            )}
        </div>
    );
}

export function WeekBars({ data, color, unit, height = 200 }: { data: { week: string; value: number }[]; color: string; unit: string; height?: number }) {
    return (
        <ResponsiveContainer width="100%" height={height}>
            <BarChart data={data} margin={{ top: 10, right: 4, left: -14, bottom: 0 }}>
                <CartesianGrid stroke="var(--color-border-light)" vertical={false} />
                <XAxis dataKey="week" tick={tick} tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd" minTickGap={18} />
                <YAxis tick={tick} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={v => v >= 1000 ? `${v / 1000}k` : v} />
                <Tooltip {...tipStyle} cursor={{ fill: 'var(--color-surface-2)' }} labelFormatter={w => `Week of ${w}`}
                    formatter={(v: any) => [`${Number(v).toLocaleString()} ${unit}`, '']} separator="" />
                <Bar dataKey="value" fill={color} radius={[4, 4, 0, 0]} maxBarSize={30} isAnimationActive={false} />
            </BarChart>
        </ResponsiveContainer>
    );
}

// ─── WEEK STRIP ──────────────────────────────────────────────────────────────

export function WeekStrip({ date, onChange, marks }: { date: string; onChange: (d: string) => void; marks?: string[] }) {
    const day = parseISO(date);
    const monday = startOfWeek(day, { weekStartsOn: 1 });
    const today = iso(new Date());
    return (
        <div className="w-week">
            <button className="w-iconbtn" aria-label="Previous week" onClick={() => onChange(iso(addWeeks(day, -1)))}><ChevronLeft size={19} /></button>
            <div className="w-week-days">
                {Array.from({ length: 7 }, (_, i) => {
                    const d = addDays(monday, i);
                    const v = iso(d);
                    return (
                        <button key={v} aria-pressed={v === date} aria-label={format(d, 'EEEE d MMMM')}
                            className={`w-day${v === date ? ' on' : ''}${v === today ? ' today' : ''}`} onClick={() => onChange(v)}>
                            <span>{v === today ? 'Today' : format(d, 'EEE')}</span><b>{format(d, 'd')}</b>{marks && <i className={`w-mark${marks.includes(v) ? ' on' : ''}`} />}
                        </button>
                    );
                })}
            </div>
            <button className="w-iconbtn" aria-label="Next week" onClick={() => onChange(iso(addWeeks(day, 1)))}><ChevronRight size={19} /></button>
            <DatePicker value={date} onChange={v => onChange(v || today)} iconOnly
                iconStyle={{ width: 44, height: 44, borderRadius: 14, background: '#fff', border: '1px solid var(--color-border-light)' }} />
        </div>
    );
}

export function dayTitle(date: string): string {
    const d = parseISO(date);
    const today = new Date();
    if (date === iso(today)) return 'Today';
    if (date === iso(addDays(today, -1))) return 'Yesterday';
    if (date === iso(addDays(today, 1))) return 'Tomorrow';
    return format(d, isSameWeek(d, today, { weekStartsOn: 1 }) ? 'EEEE' : 'EEEE d MMMM');
}

// ─── YOUTUBE ─────────────────────────────────────────────────────────────────

export function youtubeId(url?: string | null): string | null {
    const m = url?.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i);
    return m ? m[1] : null;
}

/** Plays a YouTube link inside the app. Other links open in a new tab. */
export function Video({ url, title }: { url?: string | null; title: string }) {
    const [playing, setPlaying] = useState(false);
    const id = youtubeId(url);
    useEffect(() => setPlaying(false), [id]);
    if (!url) return null;
    if (!id) return /^https?:\/\//i.test(url)
        ? <a className="w-btn" href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} /> Watch the video</a>
        : null;
    return (
        <div className="w-video">
            {playing ? (
                <iframe title={title} src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`}
                    allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
            ) : (
                <button onClick={() => setPlaying(true)} aria-label={`Play the ${title} video`}>
                    <img src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" loading="lazy" onError={e => { e.currentTarget.style.display = 'none'; }} />
                    <span><Play size={24} /></span>
                </button>
            )}
        </div>
    );
}

// ─── SMALL MENU ──────────────────────────────────────────────────────────────

export function Menu({ button, items }: { button: ReactNode; items: { label: string; icon: ElementType; onClick: () => void }[] }) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('mousedown', away);
        document.addEventListener('keydown', esc);
        return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
    }, [open]);
    return (
        <div ref={ref} style={{ position: 'relative' }}>
            <button className="w-btn primary" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(o => !o)}>{button}</button>
            {open && (
                <div className="w-menu" role="menu">
                    {items.map(i => (
                        <button key={i.label} role="menuitem" onClick={() => { setOpen(false); i.onClick(); }}><i.icon size={18} /> {i.label}</button>
                    ))}
                </div>
            )}
        </div>
    );
}
