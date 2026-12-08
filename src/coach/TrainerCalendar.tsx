import { useEffect, useState, type MouseEvent } from 'react';
import { addDays, format, getISODay, isSameMonth, parseISO, startOfWeek } from 'date-fns';
import { CalendarDays, CalendarOff, CalendarPlus, ChevronLeft, ChevronRight, TriangleAlert } from 'lucide-react';
import { api } from '../services/api';
import { confirmDialog, notifyDialog } from '../components/ConfirmDialog';
import { useWide } from '../wide/useWide';
import { Card, clock, dayTitle, Empty, iso, PageHead, plural, WeekStrip } from '../wide/ui';
import { Face, first, Sheet, OnTrain } from './parts';
import { endOf, hhmm, HoursCard, HoursSheet, isOpen, mins, RequestRow, Requests, Session, SessionSheet, SheetStart, TrainerSessions, useSessions } from './sessionParts';

const HOUR = 56;     // pixels

/** Sessions at the same time sit side by side. */
function lanes(list: Session[]): { s: Session; lane: number; of: number }[] {
    const out: { s: Session; lane: number; of: number }[] = [];
    let group: typeof out = [], until = 0;
    for (const s of [...list].sort((a, b) => a.time.localeCompare(b.time))) {
        if (mins(s.time) >= until) group = [];
        const taken = group.filter(g => mins(g.s.time) + g.s.minutes > mins(s.time)).map(g => g.lane);
        let lane = 0;
        while (taken.includes(lane)) lane++;
        const item = { s, lane, of: 1 };
        group.push(item); out.push(item);
        const of = Math.max(...group.map(g => g.lane)) + 1;
        group.forEach(g => { g.of = of; });
        until = Math.max(group.length > 1 ? until : 0, mins(s.time) + s.minutes);
    }
    return out;
}

function WeekGrid({ data, days, onOpen, onAdd, onDay }: { data: TrainerSessions; days: string[]; onOpen: (s: Session) => void; onAdd: (date: string, time: string) => void; onDay: (date: string) => void }) {
    const { settings, sessions, now } = data;
    const open = isOpen(settings);
    const edges = [...Object.values(settings.hours ?? {}).flat().flatMap(([a, b]) => [mins(a), mins(b)]), ...sessions.filter(s => days.includes(s.date)).flatMap(s => [mins(s.time), mins(s.time) + s.minutes])];
    const from = Math.floor(Math.min(360, ...edges) / 60), to = Math.ceil(Math.max(1200, ...edges) / 60);
    const y = (m: number) => ((m - from * 60) / 60) * HOUR;

    const tap = (e: MouseEvent<HTMLDivElement>, date: string) => {
        if ((e.target as HTMLElement).closest('.s-block')) return;
        const m = from * 60 + ((e.clientY - e.currentTarget.getBoundingClientRect().top) / HOUR) * 60;
        onAdd(date, hhmm(Math.max(0, Math.min(1410, Math.floor(m / 30) * 30))));
    };
    return (
        <section className="w-card s-week">
            <div className="s-heads"><span />
                {days.map(d => {
                    const off = settings.daysOff.includes(d);
                    const label = <><small>{format(parseISO(d), 'EEE')}</small><b>{format(parseISO(d), 'd')}</b>{off && <em>Closed</em>}</>;
                    const look = `${d === now.date ? 'today' : ''}${d < now.date ? ' past' : ''}`;
                    return open && d >= now.date ? <button key={d} className={look} title={off ? 'Open this day to requests' : 'Close this day to requests'} aria-label={`${format(parseISO(d), 'EEEE d MMMM')}, ${off ? 'closed' : 'open'} to requests`} onClick={() => onDay(d)}>{label}</button> : <div key={d} className={look}>{label}</div>;
                })}
            </div>
            <div className="s-body" style={{ height: (to - from) * HOUR, backgroundSize: `100% ${HOUR}px` }}>
                <div className="s-hours" aria-hidden="true">{Array.from({ length: to - from }, (_, i) => <span key={i} style={{ top: i * HOUR }}>{clock(hhmm((from + i) * 60)).replace(':00', '')}</span>)}</div>
                {days.map(d => {
                    const times = open && !settings.daysOff.includes(d) ? settings.hours?.[getISODay(parseISO(d))] ?? [] : [];
                    return (
                        <div key={d} className={`s-col${open ? ' shut' : ''}`} onClick={e => tap(e, d)}>
                            {times.map(([a, b]) => <i key={a} className="s-open" style={{ top: y(mins(a)), height: y(mins(b)) - y(mins(a)), backgroundSize: `100% ${HOUR}px`, backgroundPositionY: -y(mins(a)) }} />)}
                            {d === now.date && mins(now.time) > from * 60 && mins(now.time) < to * 60 && <i className="s-now" style={{ top: y(mins(now.time)) }} />}
                            {lanes(sessions.filter(s => s.date === d)).map(({ s, lane, of }) => (
                                <button key={s.id} className={`s-block ${s.status === 'booked' ? 'booked' : 'asked'}${`${s.date} ${endOf(s)}` <= `${now.date} ${now.time}` ? ' past' : ''}`} onClick={() => onOpen(s)}
                                    title={`${s.clientName}, ${clock(s.time)} to ${clock(endOf(s))}${s.place ? `, ${s.place}` : ''}`} aria-label={`${s.clientName}, ${dayTitle(d)}, ${clock(s.time)}, ${s.status === 'booked' ? 'booked' : s.status === 'offered' ? 'suggested by you' : 'requested'}`}
                                    style={{ top: y(mins(s.time)) + 1, height: Math.max(24, (s.minutes / 60) * HOUR - 2), left: `calc(${(lane / of) * 100}% + 2px)`, width: `calc(${100 / of}% - 4px)` }}>
                                    <b>{of > 1 ? s.clientName.split(' ').slice(0, 2).map(w => w[0]).join('') : first(s.clientName)}</b>{s.minutes >= 45 && of === 1 && <span>{clock(s.time)}</span>}
                                </button>
                            ))}
                        </div>
                    );
                })}
            </div>
            <div className="p-legend s-legend"><span><i className="booked" /> Booked</span><span><i className="asked" /> Requested</span>{open && <span><i className="shut" /> Closed to requests</span>}</div>
        </section>
    );
}

function DayList({ list, now, onOpen, onTrain }: { list: Session[]; now: TrainerSessions['now']; onOpen: (s: Session) => void; onTrain?: OnTrain }) {
    return <>{list.map(s => (
        <div key={s.id} className="l-day"><button className={`w-line c-line s-row${`${s.date} ${endOf(s)}` <= `${now.date} ${now.time}` ? ' past' : ''}`} onClick={() => onOpen(s)}>
            <span className="s-time"><b>{clock(s.time)}</b><small>{s.minutes} min</small></span><Face name={s.clientName} size={40} />
            <span className="w-grow"><span className="c-strong">{s.clientName}</span><span className="w-sub" style={{ display: 'block' }}>{s.status === 'requested' ? 'Waiting for your answer' : s.status === 'offered' ? `Waiting for ${first(s.clientName)}` : s.place || 'Booked'}</span></span>
            {s.status !== 'booked' && <span className="w-chip warn">{s.status === 'requested' ? 'Request' : 'Suggested'}</span>}
        </button>{onTrain && s.status === 'booked' && s.date === now.date && <button className="w-btn" aria-label={`Train ${s.clientName} now`} onClick={() => onTrain(s.clientId, s.clientName)}>Train</button>}</div>
    ))}</>;
}

export default function TrainerCalendar({ onTrain, onOpenClient, onChanged, onAddClient }: { onTrain: OnTrain; onOpenClient: (id: string) => void; onChanged: () => void; onAddClient: () => void }) {
    const wide = useWide();
    const [date, setDate] = useState(() => iso(new Date()));
    const monday = startOfWeek(parseISO(date), { weekStartsOn: 1 });
    const days = Array.from({ length: 7 }, (_, i) => iso(addDays(monday, i)));
    const { data, problem, load, setData } = useSessions(days[0], 7);
    const [sheet, setSheet] = useState<SheetStart | null>(null);
    const [request, setRequest] = useState<Session | null>(null);
    const [hours, setHours] = useState(false);

    const done = () => { setSheet(null); setRequest(null); load(); };
    const open = (s: Session) => (s.status === 'booked' ? setSheet({ session: s }) : setRequest(data?.waiting.find(w => w.id === s.id) ?? s));
    const offer = (session: Session) => { setRequest(null); setSheet({ session }); };
    const toggleDay = async (d: string) => {
        const off = !data!.settings.daysOff.includes(d);
        const name = format(parseISO(d), 'EEEE d MMMM');
        if (!await confirmDialog({ title: off ? `Close ${name}?` : `Open ${name} again?`, message: off ? "Clients can't ask for times that day. Sessions already booked stay." : 'Clients can ask for your free times that day.', confirmLabel: off ? 'Close the day' : 'Open the day', cancelLabel: 'Go back', icon: off ? <CalendarOff size={22} /> : <CalendarDays size={22} /> })) return;
        try { const settings = await api.coaching.setDayOff(d, off); setData(x => x && { ...x, settings }); } catch (e: any) { notifyDialog({ title: "Couldn't do that", message: e.message }); }
    };

    const end = parseISO(days[6]);
    const week = `${format(monday, isSameMonth(monday, end) ? 'd' : 'd MMMM')} to ${format(end, 'd MMMM')}`;
    const inWeek = data?.sessions.filter(s => days.includes(s.date)) ?? [];
    const asked = data?.waiting.filter(s => s.status === 'requested').length ?? 0;
    useEffect(() => { if (data) onChanged(); }, [!data, asked]);     // the badge in the menu
    const sub = data ? `${plural(inWeek.filter(s => s.status === 'booked').length, 'session')} booked${wide ? '' : ' this week'}${asked ? `, ${plural(asked, 'request')} waiting` : ''}` : ' ';
    const chosen = inWeek.filter(s => s.date === date);
    const noClients = !!data && !data.clients.length;
    const add = !noClients && <button className="w-btn primary" disabled={!data} onClick={() => setSheet({ date: !data || date < data.now.date ? undefined : date })}><CalendarPlus size={17} /> Add session</button>;

    return (
        <div className="w-page">
            <PageHead title={wide ? week : 'Calendar'} sub={sub}>
                {wide && <><button className="w-btn" onClick={() => setDate(iso(new Date()))}>Today</button>
                    <button className="w-iconbtn" aria-label="Previous week" onClick={() => setDate(iso(addDays(monday, -7)))}><ChevronLeft size={19} /></button>
                    <button className="w-iconbtn" aria-label="Next week" onClick={() => setDate(iso(addDays(monday, 7)))}><ChevronRight size={19} /></button></>}
                {add}
            </PageHead>
            {!data && !problem && <div className="loading-full" style={{ minHeight: 240 }}><div className="spinner" /></div>}
            {problem && <Card><Empty icon={TriangleAlert} title="Couldn't load your calendar" text={problem}><button className="w-btn" onClick={load}>Try again</button></Empty></Card>}
            {data && !problem && (
                <div className="w-grid c-today s-grid">
                    <div className="w-col">
                        {!wide && <Requests list={data.waiting} onDone={done} onOffer={offer} />}
                        {noClients && <Card><Empty icon={CalendarDays} title="No clients yet" text="Add a client and book your first session together."><button className="w-btn primary" onClick={onAddClient}>Add a client</button></Empty></Card>}
                        {wide ? <WeekGrid data={data} days={days} onOpen={open} onDay={toggleDay} onAdd={(d, time) => { if (!noClients && `${d} ${time}` > `${data.now.date} ${data.now.time}`) setSheet({ date: d, time }); }} /> : (
                            <div>
                                <div className="p-strip"><WeekStrip date={date} onChange={setDate} marks={inWeek.map(s => s.date)} /></div>
                                <Card title={dayTitle(date)} sub={data.settings.daysOff.includes(date) ? 'Closed to requests' : undefined}
                                    side={isOpen(data.settings) && date >= data.now.date && <button className="w-link" onClick={() => toggleDay(date)}>{data.settings.daysOff.includes(date) ? 'Open day' : 'Close day'}</button>}>
                                    {!chosen.length && <p className="w-text">Nothing booked.</p>}
                                    <DayList list={chosen} now={data.now} onOpen={open} />
                                </Card>
                            </div>
                        )}
                    </div>
                    <div className={`w-col s-side${asked ? ' ask' : ''}`}>
                        {wide && <Requests list={data.waiting} onDone={done} onOffer={offer} />}
                        <HoursCard settings={data.settings} onEdit={() => setHours(true)} />
                    </div>
                </div>
            )}
            {request && <Sheet title={request.status === 'requested' ? 'Session request' : 'Your suggestion'} onClose={() => setRequest(null)}><RequestRow s={request} onDone={done} onOffer={offer} /></Sheet>}
            {sheet && data && <SessionSheet start={sheet} clients={data.clients} settings={data.settings} now={data.now} onClose={() => setSheet(null)} onDone={done} onOpenClient={onOpenClient} onTrain={onTrain} />}
            {hours && data && <HoursSheet settings={data.settings} onClose={() => setHours(false)} onDone={settings => { setHours(false); setData({ ...data, settings }); }} />}
        </div>
    );
}

/** Today's sessions, for the trainer's Today page. */
export function TodaySessions({ data, onOpen, onCalendar, onTrain }: { onTrain: OnTrain; data: TrainerSessions; onOpen: (clientId: string) => void; onCalendar: () => void }) {
    return (
        <Card title="Sessions today" side={<button className="w-link" onClick={onCalendar}>Calendar</button>}>
            {!data.today.length && <p className="w-text">{data.next ? `None today. Next is ${first(data.next.clientName)}, ${dayTitle(data.next.date).replace('Tomorrow', 'tomorrow')} at ${clock(data.next.time)}.` : 'None today.'}</p>}
            <DayList list={data.today} now={data.now} onOpen={s => onOpen(s.clientId)} onTrain={onTrain} />
        </Card>
    );
}
