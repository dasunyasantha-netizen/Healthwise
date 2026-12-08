import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { addDays, format } from 'date-fns';
import { Bell, CalendarDays, ChevronRight, Dumbbell, EyeOff, Search, TriangleAlert, UserPlus, Users, X } from 'lucide-react';
import { api } from '../services/api';
import { confirmDialog, notifyDialog } from '../components/ConfirmDialog';
import { Card, clock, Empty, iso, PageHead, plural, Seg, Stat } from '../wide/ui';
import { AddClient } from './ClientForms';
import { dayMonth } from './planParts';
import { Requests, SessionSheet, SheetStart, useSessions } from './sessionParts';
import { TodaySessions } from './TrainerCalendar';
import { ago, Client, ClientList, Face, first, OnTrain, WorkoutBar } from './parts';

export async function remind(client: Client): Promise<boolean> {
    try {
        await api.coaching.remind(client.id);
        await notifyDialog({ title: 'Reminder sent', message: `${first(client.name)} gets a notification on their phone if they have them on.` });
        return true;
    } catch (e: any) { await notifyDialog({ title: 'No reminder sent', message: e.message }); return false; }
}

function Waiting({ clients, canRemind, reload }: { clients: Client[]; canRemind: boolean; reload: () => void }) {
    if (!clients.length) return null;
    const cancel = async (c: Client) => {
        if (!await confirmDialog({ title: `Cancel the invitation to ${first(c.name)}?`, confirmLabel: 'Cancel invitation', cancelLabel: 'Keep it', tone: 'danger' })) return;
        try { await api.coaching.removeClient(c.id); } catch (e: any) { notifyDialog({ title: "Couldn't cancel it", message: e.message }); }
        reload();
    };
    return (
        <Card title="Invitations" sub="Waiting for an answer">
            {clients.map(c => (
                <div key={c.id} className="w-line">
                    <Face name={c.name} size={40} />
                    <div className="w-grow"><div className="c-strong">{c.name}</div><div className="w-sub">Sent {format(new Date(c.invitedAt), 'd MMMM')}</div></div>
                    {canRemind && <button className="w-btn" onClick={() => remind(c).then(ok => ok && reload())}>Remind</button>}
                    <button className="w-iconbtn" aria-label={`Cancel the invitation to ${c.name}`} title="Cancel invitation" onClick={() => cancel(c)}><X size={17} /></button>
                </div>
            ))}
        </Card>
    );
}

export default function Clients({ page, trainerName, banner, onTrain, onOpen, onPage, onPlan, onChanged }: {
    page: 'today' | 'clients'; trainerName: string; banner: ReactNode; onTrain: OnTrain; onOpen: (id: string) => void; onPage: (p: 'coach-clients' | 'coach-calendar') => void; onPlan: (clientId: string) => void; onChanged: () => void;
}) {
    const [data, setData] = useState<ClientList | null>(null);
    const [problem, setProblem] = useState('');
    const [adding, setAdding] = useState(false);
    const [q, setQ] = useState('');
    const book = useSessions(iso(new Date()), 1);
    const [sheet, setSheet] = useState<SheetStart | null>(null);
    const [only, setOnly] = useState<'all' | 'attention'>('all');

    const load = useCallback(() => {
        api.coaching.clients(iso(new Date())).then(d => { setData(d); setProblem(''); }).catch(e => setProblem(e.message));
    }, []);
    useEffect(load, [load]);

    const clients = data?.clients.filter(c => c.status === 'active') ?? [];
    const waiting = data?.clients.filter(c => c.status === 'invited') ?? [];
    const attention = clients.filter(c => c.workouts?.attention);
    const renew = clients.filter(c => !c.planEnds || c.planEnds <= iso(addDays(new Date(), 7))).sort((a, b) => (a.planEnds ?? '').localeCompare(b.planEnds ?? ''));
    const withTarget = clients.filter(c => c.workouts?.target);
    const done = (withTarget.length ? withTarget : clients).reduce((n, c) => n + (c.workouts?.lastWeek ?? 0), 0);
    const target = withTarget.reduce((n, c) => n + c.workouts!.target!, 0);
    const needle = q.trim().toLowerCase();
    const shown = (only === 'attention' ? attention : clients).filter(c => !needle || c.name.toLowerCase().includes(needle) || (c.goal ?? '').toLowerCase().includes(needle));
    const hour = new Date().getHours();
    const left = book.data?.today.find(s => `${s.date} ${s.time}` > `${book.data!.now.date} ${book.data!.now.time}`);
    const answered = () => { setSheet(null); book.load(); onChanged(); };

    const add = <button className="w-btn primary" onClick={() => setAdding(true)}><UserPlus size={17} /> Add client</button>;
    const sub = [plural(clients.length, 'client'), waiting.length && `${plural(waiting.length, 'invitation')} waiting`].filter(Boolean).join(', ');

    return (
        <div className="w-page">
            {page === 'today'
                ? <PageHead title={`Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${first(trainerName)}`} sub={format(new Date(), 'EEEE d MMMM')}>{add}</PageHead>
                : <PageHead title="Clients" sub={data ? sub : ' '}>{add}</PageHead>}

            {page === 'today' && data && banner}
            {!data && !problem && <div className="loading-full" style={{ minHeight: 240 }}><div className="spinner" /></div>}
            {problem && <Card><Empty icon={TriangleAlert} title="Couldn't load your clients" text={problem}><button className="w-btn" onClick={load}>Try again</button></Empty></Card>}

            {data && !clients.length && !problem && (
                <div className="w-col">
                    <Card><Empty icon={Users} title={waiting.length ? 'Waiting for your first client' : 'Add your first client'}
                        text={waiting.length ? 'They show up here as soon as they accept.' : 'Search for them on Pickiti. They accept and choose what you can see.'}>
                        {!waiting.length && add}</Empty></Card>
                    <Waiting clients={waiting} canRemind={data.canRemind} reload={load} />
                </div>
            )}

            {data && clients.length > 0 && page === 'today' && (
                <>
                    <div className="w-stats c-three">
                        <Stat label="Sessions today" icon={CalendarDays} tone="green" value={book.data?.today.length ?? '–'} note={left ? `Next ${first(left.clientName)} at ${clock(left.time)}` : book.data?.today.length ? 'All done for today' : 'None booked'} />
                        <Stat label="Workouts last week" icon={Dumbbell} tone="red" value={done} unit={target ? `of ${target}` : undefined} note={withTarget.length ? 'Of the weekly targets' : 'Across all clients'} />
                        <Stat label="Need attention" icon={Bell} tone="amber" value={attention.length} note={attention.length ? 'Missed or quiet' : 'Everyone is on track'} />
                    </div>
                    <div className="w-grid c-today">
                        <div className="w-col">
                            {book.data && <Requests list={book.data.waiting.filter(s => s.status === 'requested')} onDone={answered} onOffer={session => setSheet({ session })} />}
                            {book.data && <TodaySessions onTrain={onTrain} data={book.data} onOpen={onOpen} onCalendar={() => onPage('coach-calendar')} />}
                            <Card title="Needs attention" side={<button className="w-link" onClick={() => onPage('coach-clients')}>All clients</button>}>
                                {!attention.length && <p className="w-text">No one right now. Everyone is keeping up.</p>}
                                {attention.map(c => (
                                    <div key={c.id} className="w-line">
                                        <button className="c-open" onClick={() => onOpen(c.id)}><Face name={c.name} size={44} />
                                            <span className="w-grow"><span className="c-strong">{c.name}</span><span className="w-sub c-red" style={{ display: 'block' }}>{c.workouts!.attention}</span></span></button>
                                        {data.canRemind ? <button className="w-btn" onClick={() => remind(c)}>Send reminder</button> : <button className="w-btn" onClick={() => onOpen(c.id)}>Open</button>}
                                    </div>
                                ))}
                            </Card>
                            {renew.length > 0 && (
                                <Card title="Need a plan" sub="None yet, or ending within a week">
                                    {renew.slice(0, 6).map(c => (
                                        <div key={c.id} className="w-line">
                                            <button className="c-open" onClick={() => onOpen(c.id)}><Face name={c.name} size={40} />
                                                <span className="w-grow"><span className="c-strong">{c.name}</span><span className="w-sub" style={{ display: 'block' }}>{c.planEnds ? `Ends ${dayMonth(c.planEnds)}` : 'No plan yet'}</span></span></button>
                                            <button className="w-btn" onClick={() => onPlan(c.id)}>Send a plan</button>
                                        </div>
                                    ))}
                                    {renew.length > 6 && <p className="w-sub" style={{ paddingTop: 12 }}>And {renew.length - 6} more</p>}
                                </Card>
                            )}
                            <Waiting clients={waiting} canRemind={data.canRemind} reload={load} />
                        </div>
                        <Card title="Latest workouts" sub="From clients who share them">
                            {!data.recent.length && <p className="w-text">Finished workouts show up here.</p>}
                            {data.recent.map(r => (
                                <button key={r.id} className="w-line c-line" onClick={() => onOpen(r.clientId)}>
                                    <Face name={r.name} size={40} />
                                    <span className="w-grow"><span className="c-strong">{r.name}</span><span className="w-sub" style={{ display: 'block' }}>{r.workout}, {plural(r.sets, 'set')}</span></span>
                                    <span className="w-sub" style={{ margin: 0 }}>{ago(r.date)}</span>
                                </button>
                            ))}
                        </Card>
                    </div>
                </>
            )}

            {data && clients.length > 0 && page === 'clients' && (
                <>
                    <div className="c-tools">
                        <div className="w-search"><Search size={18} /><input className="input" value={q} placeholder="Search your clients" aria-label="Search your clients" onChange={e => setQ(e.target.value)} /></div>
                        <Seg label="Show" value={only} onChange={setOnly} options={[{ id: 'all', label: `All ${clients.length}` }, { id: 'attention', label: `Needs attention ${attention.length}` }]} />
                    </div>
                    {!shown.length ? <Card><Empty icon={Search} title="No one here" text={needle ? 'Try another name.' : 'Everyone is keeping up.'} /></Card> : (
                        <div className="c-clients">
                            <div className="c-row c-head" aria-hidden="true"><span>Client</span><span>Workouts last week</span><span>Last 4 weeks</span><span>Last workout</span><span /></div>
                            {shown.map(c => (
                                <button key={c.id} className="c-row" onClick={() => onOpen(c.id)}>
                                    <span className="c-person"><Face name={c.name} size={44} /><span className="w-grow"><span className="c-strong">{c.name}</span>
                                        <span className={`w-sub${c.workouts?.attention ? ' c-red' : ''}`} style={{ display: 'block' }}>{c.workouts?.attention || c.goal || 'No goal yet'}</span></span></span>
                                    {c.workouts ? (
                                        <>
                                            <WorkoutBar w={c.workouts} />
                                            <span className="w-dashes" style={{ margin: 0 }} title="Weeks the target was met">{c.workouts.weeks.map((on, i) => <i key={i} className={on ? 'on' : ''} />)}</span>
                                            <span className="c-last">{c.workouts.lastWorkout ? <><small>Last workout </small>{ago(c.workouts.lastWorkout)}</> : 'None yet'}</span>
                                        </>
                                    ) : <span className="c-hidden"><EyeOff size={15} /> Workouts not shared</span>}
                                    <ChevronRight size={18} className="c-go" />
                                </button>
                            ))}
                        </div>
                    )}
                    <div style={{ marginTop: 18 }}><Waiting clients={waiting} canRemind={data.canRemind} reload={load} /></div>
                </>
            )}

            {sheet && book.data && <SessionSheet start={sheet} clients={book.data.clients} settings={book.data.settings} now={book.data.now} onClose={() => setSheet(null)} onDone={answered} />}
            {adding && <AddClient onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
        </div>
    );
}
