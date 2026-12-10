import { useState, useEffect, useCallback, useLayoutEffect } from 'react';
import { VersionBanner } from './components/VersionBanner';
import { api } from './services/api';
import { ViewMode, User, DashboardData } from './types';
import BottomNav from './components/BottomNav';
import Header from './components/Header';
import Dashboard from './components/Dashboard';
import WorkoutsView from './components/WorkoutsView';
import MealsView from './components/MealsView';
import HabitsView from './components/HabitsView';
import MeasurementsView from './components/MeasurementsView';
import CalendarView from './components/CalendarView';
import AuthScreen from './components/AuthScreen';
import { clearAppSession, requireSharedSignIn, signOut, watchSharedSignOut } from './services/sharedAuth';
import { launchCodeFromUrl, redeemLaunchCode, stripLaunchCode } from './services/launchCode';
import { captureLaunchSource, type LaunchSource } from './services/launchSource';
import { useWide } from './wide/useWide';
import Sidebar, { modes } from './wide/Sidebar';
import { Seg } from './wide/ui';
import { COACH_TABS } from './components/BottomNav';
import { claims } from './services/supportAccess';
import type { Coaching } from './coach/parts';
import Clients from './coach/Clients';
import ClientPage from './coach/ClientPage';
import Plans from './coach/Plans';
import Videos from './coach/Videos';
import MyPlanPage, { TodayPlan } from './coach/MyPlan';
import type { Task } from './coach/planParts';
import TrainerCalendar from './coach/TrainerCalendar';
import BookPage, { BookStart, HomeSessions } from './coach/MySessions';
import Payments, { PayBanner } from './coach/Payments';
import MyPayPage, { HomeDue } from './coach/MyPay';
import FeesPage from './coach/Fees';
import LivePage, { forgetLive, LiveBanner, StartLive } from './coach/Live';
import You, { Invitation, InviteBanner } from './coach/You';
import SupportPage, { SupportFrame } from './coach/Support';

type Area = 'health' | 'clients';
const AREA_KEY = 'healthwise_area';
const OWN_LOOK: ViewMode[] = ['you', 'invite', 'support', 'plan', 'book', 'pay', 'fees'];   // ivory on phones too

export default function App() {
    useEffect(() => watchSharedSignOut(), []);
    const [launchSource] = useState<LaunchSource>(() => captureLaunchSource());
    const [user, setUser] = useState<User | null>(null);
    const [token, setToken] = useState<string | null>(null);
    const wide = useWide();
    const [view, setView] = useState<ViewMode>('dashboard');
    const [action, setAction] = useState<string | undefined>();   // what to open on arrival, e.g. the meal form
    const [dashboard, setDashboard] = useState<DashboardData | null>(null);
    const [loading, setLoading] = useState(true);
    const [dashLoading, setDashLoading] = useState(false);
    const [coaching, setCoaching] = useState<Coaching | null>(null);
    const [area, setAreaState] = useState<Area>('health');
    const [openId, setOpenId] = useState('');   // the client or invitation on screen
    const [planStart, setPlanStart] = useState<{ clientId?: string; planId?: string } | null>(null);   // what Plans opens with
    const [task, setTask] = useState<Task | null>(null);   // the part of my plan to open
    const [booking, setBooking] = useState<BookStart & { from: ViewMode }>({ from: 'dashboard' });   // the session request being made
    const [starting, setStarting] = useState<{ clientId: string; name: string } | null>(null);   // choosing what to train them with
    const [liveId, setLiveId] = useState('');
    const [arrival] = useState(() => new URLSearchParams(window.location.search).get('open'));   // from a notification
    const [launchCode] = useState(launchCodeFromUrl);   // one-time SysWise sign-in code, read before the URL is cleaned
    const [launchError, setLaunchError] = useState('');

    const ivory = wide || area === 'clients' || OWN_LOOK.includes(view);
    useLayoutEffect(() => { document.documentElement.classList.toggle('ivory', ivory); }, [ivory]);

    const loadCoaching = useCallback(() => api.coaching.get().then((c: Coaching) => { setCoaching(c); return c; }).catch(() => null), []);

    const goArea = (next: Area) => {
        setAreaState(next);
        localStorage.setItem(AREA_KEY, next);
        handleViewChange(next === 'clients' ? 'coach-today' : 'dashboard');
    };

    useEffect(() => {
        if (!token) return;
        loadCoaching().then(c => {
            if (!c) return;
            const invite = c.trainers.find(t => t.status === 'invited');
            if (arrival) window.history.replaceState({}, '', window.location.pathname);
            if (arrival === 'invite' && invite) { setOpenId(invite.id); setView('invite'); }
            else if (arrival === 'plan' || arrival === 'calendar' || arrival === 'pay' || arrival === 'workouts') setView(arrival);
            else if (arrival === 'payments' && c.trainer?.active) { goArea('clients'); setView('coach-payments'); }
            else if (arrival === 'requests' && c.trainer?.active) { goArea('clients'); setView('coach-calendar'); }
            else if (c.trainer?.active && (arrival === 'clients' || (!arrival && localStorage.getItem(AREA_KEY) === 'clients'))) goArea('clients');
        });
    }, [token]);

    // Boot: a SysWise launch code, else a token in the URL (older launchers), else localStorage
    useEffect(() => {
        const urlParams = new URLSearchParams(window.location.search);
        const urlToken = urlParams.get('token');

        if (launchCode) {
            stripLaunchCode();
            redeemLaunchCode(launchCode).then(({ token: t, syswiseToken, user: u }) => {
                localStorage.setItem('healthwise_token', t);
                localStorage.setItem('syswise_token', syswiseToken);
                localStorage.setItem('healthwise_user', JSON.stringify({ id: u.id, name: u.name, email: u.email }));
                bootstrapUser(t);
            }).catch((e: Error) => {
                // Don't send them straight back to sign-in: if exchange keeps failing that would loop.
                clearAppSession();
                setLaunchError(e.message);
                setLoading(false);
            });
        } else if (urlToken) {
            localStorage.setItem('healthwise_token', urlToken);
            window.history.replaceState({}, '', window.location.pathname);
            bootstrapUser(urlToken);
        } else {
            const stored = localStorage.getItem('healthwise_token');
            const storedUser = localStorage.getItem('healthwise_user');
            if (stored && storedUser) {
                const base: User = JSON.parse(storedUser);
                setToken(stored);
                setUser(base);
                setLoading(false);
                // Refresh avatar silently (a support visit would fetch the superuser's own)
                if (!claims(stored)?.previewMode) api.user.profile().then((profile: any) => {
                    const updated: User = {
                        ...base,
                        avatarUrl: profile.avatarUrl || profile.avatar_url || base.avatarUrl,
                    };
                    setUser(updated);
                    localStorage.setItem('healthwise_user', JSON.stringify(updated));
                }).catch(() => {});
            } else {
                setLoading(false);
            }
        }
    }, []);

    const bootstrapUser = async (t: string) => {
        try {
            const payload = JSON.parse(atob(t.split('.')[1]));
            const storedUser = localStorage.getItem('healthwise_user');
            const support = claims(t);
            const base: User = support?.previewMode ? { id: payload.userId, name: support.previewName || 'User', email: '' } : storedUser
                ? JSON.parse(storedUser)
                : { id: payload.userId, name: 'User', email: '' };
            setToken(t);
            setUser(base);
            localStorage.setItem('healthwise_user', JSON.stringify(base));
            // Fetch profile in background to get avatarUrl
            if (!support?.previewMode) api.user.profile().then((profile: any) => {
                const updated: User = {
                    ...base,
                    name: profile.name || base.name,
                    email: profile.email || base.email,
                    avatarUrl: profile.avatarUrl || profile.avatar_url || base.avatarUrl,
                };
                setUser(updated);
                localStorage.setItem('healthwise_user', JSON.stringify(updated));
            }).catch(() => {});
        } catch {
            logout();
        } finally {
            setLoading(false);
        }
    };

    const loadDashboard = useCallback(async () => {
        if (!token) return;
        setDashLoading(true);
        try {
            const data = await api.dashboard.get();
            setDashboard(data);
        } catch (e) {
            console.error('Dashboard load failed:', e);
        } finally {
            setDashLoading(false);
        }
    }, [token]);

    useEffect(() => {
        if (token && view === 'dashboard') loadDashboard();
    }, [token, view, loadDashboard]);

    const logout = () => {
        localStorage.removeItem('healthwise_token');
        localStorage.removeItem('healthwise_user');
        forgetLive();
        setToken(null);
        setUser(null);
        setDashboard(null);
        signOut();
    };

    const handleViewChange = (v: ViewMode, next?: string) => {
        setAction(next);
        setView(v);
        if (wide || OWN_LOOK.includes(v) || v.startsWith('coach')) window.scrollTo(0, 0);
    };

    if (loading) {
        return (
            <div data-pk-hold className="loading-full">
                <div className="spinner" style={{ width: 36, height: 36, borderWidth: 3 }} />
                <p style={{ color: 'var(--color-text-3)', fontSize: '0.875rem' }}>Loading HealthWise...</p>
            </div>
        );
    }

    if (launchError && (!token || !user)) {
        return (
            <div className="loading-full" role="alert">
                <p style={{ color: 'var(--color-text-2)', fontSize: '0.9375rem', textAlign: 'center', maxWidth: 320, padding: '0 16px' }}>{launchError}</p>
                <button className="btn btn-primary" onClick={requireSharedSignIn}>Sign in again</button>
            </div>
        );
    }

    if (!token || !user) {
        return <AuthScreen onLogin={(t, u) => {
            setToken(t);
            setUser(u);
            localStorage.setItem('healthwise_token', t);
            localStorage.setItem('healthwise_user', JSON.stringify(u));
        }} />;
    }

    const invites = coaching?.trainers.filter(t => t.status === 'invited') ?? [];
    const invite = invites.find(t => t.id === openId);
    const trainer = coaching?.trainer?.active ? coaching.trainer : null;
    const myTrainers = coaching?.trainers.filter(t => t.status === 'active') ?? [];
    const counts = trainer ? { 'coach-calendar': coaching!.requests, 'coach-payments': coaching!.toCheck } : {};
    const waiting = trainer ? coaching!.requests + coaching!.toCheck : 0;
    const openLive = (id: string) => { setLiveId(id); handleViewChange('coach-live'); };
    const train = (clientId: string, name: string) => { const on = coaching?.live.find(l => l.clientId === clientId); if (on) openLive(on.id); else setStarting({ clientId, name }); };
    const openBook = (start: BookStart) => { setBooking({ ...start, from: view }); handleViewChange('book'); };
    const openInvite = (id: string) => { setOpenId(id); handleViewChange('invite'); };
    const openPlans = (start: { clientId?: string; planId?: string }) => { setPlanStart(start); handleViewChange('coach-plans'); };
    const reloadCoaching = () => loadCoaching().then(c => { if (c && !c.trainer?.active && area === 'clients') { setAreaState('health'); localStorage.setItem(AREA_KEY, 'health'); } });

    const screen = (
        <>
            {view === 'dashboard' && invites.length > 0 && <div className="c-invites"><InviteBanner invites={invites} onOpen={openInvite} /></div>}
            {view === 'dashboard' && coaching && <HomeDue due={coaching.due} onOpen={() => handleViewChange('pay')} />}
            {view === 'dashboard' && coaching?.trainers.some(t => t.status === 'active') && <TodayPlan onOpen={t => { setTask(t ?? null); handleViewChange('plan'); }} />}
            {view === 'dashboard' && <HomeSessions trainers={myTrainers} onBook={openBook} onCalendar={() => handleViewChange('calendar')} />}
            {view === 'book' && coaching && <BookPage trainers={myTrainers} start={booking} onBack={() => handleViewChange(booking.from)} onDone={() => handleViewChange('calendar')} />}
            {view === 'pay' && <MyPayPage user={user} onBack={() => handleViewChange('you')} onChanged={loadCoaching} />}
            {view === 'fees' && <FeesPage onBack={() => handleViewChange('you')} />}
            {view === 'coach-payments' && coaching && <Payments price={coaching.feePerClient} trainerName={trainer?.name ?? user.name} onChanged={loadCoaching} onOpenClient={id => { setOpenId(id); handleViewChange('coach-client'); }} />}
            {view === 'coach-live' && <LivePage key={liveId} id={liveId} all={coaching?.live ?? []} onSwitch={openLive} onLeave={() => handleViewChange('coach-today')} onEnded={() => { loadCoaching(); handleViewChange('coach-today'); }} />}
            {starting && <StartLive {...starting} onClose={() => setStarting(null)} onStarted={id => { setStarting(null); loadCoaching(); openLive(id); }} />}
            {view === 'coach-calendar' && <TrainerCalendar onTrain={train} onChanged={loadCoaching} onAddClient={() => handleViewChange('coach-clients')} onOpenClient={id => { setOpenId(id); handleViewChange('coach-client'); }} />}
            {view === 'plan' && <MyPlanPage open={task} onBack={() => { setTask(null); handleViewChange('dashboard'); }} onStarted={() => { setTask(null); handleViewChange('workouts'); }} />}
            {(view === 'you' || (view === 'invite' && !invite)) && <You user={user} coaching={coaching} superuser={!!claims()?.superuser} onReload={reloadCoaching} onInvite={openInvite} onBook={openBook} onPay={() => handleViewChange('pay')} onFees={() => handleViewChange('fees')}
                onClients={() => goArea('clients')} onSupport={() => handleViewChange('support')} onLogout={logout} />}
            {view === 'invite' && invite && <Invitation invite={invite} onBack={() => handleViewChange('you')} onDone={() => { handleViewChange('you'); loadCoaching(); }} />}
            {view === 'support' && <SupportPage onBack={() => handleViewChange('you')} />}
            {(view === 'coach-today' || view === 'coach-clients') && <Clients key={view} page={view === 'coach-today' ? 'today' : 'clients'} trainerName={trainer?.name ?? user.name}
                onTrain={train} banner={<><LiveBanner live={coaching?.live ?? []} onOpen={openLive} /><PayBanner toCheck={coaching?.toCheck ?? 0} feeOwed={coaching?.feeOwed ?? 0} onOpen={() => handleViewChange('coach-payments')} /></>}
                onOpen={id => { setOpenId(id); handleViewChange('coach-client'); }} onPage={handleViewChange} onChanged={loadCoaching} onPlan={clientId => openPlans({ clientId })} />}
            {view === 'coach-plans' && <Plans start={planStart} onStarted={() => setPlanStart(null)} />}
            {view === 'coach-videos' && <Videos />}
            {view === 'coach-client' && <ClientPage id={openId} onBack={() => handleViewChange('coach-clients')} onPlan={openPlans} onPayments={() => handleViewChange('coach-payments')} onTrain={train} onChanged={loadCoaching} />}
            {view === 'dashboard'    && <Dashboard data={dashboard} loading={dashLoading} userName={user.name} onRefresh={loadDashboard} onNavigate={handleViewChange} />}
            {view === 'workouts'     && <WorkoutsView action={action} />}
            {view === 'meals'        && <MealsView action={action} />}
            {view === 'habits'       && <HabitsView action={action} />}
            {view === 'measurements' && <MeasurementsView action={action} />}
            {view === 'calendar'     && <CalendarView trainers={myTrainers} onBook={openBook} />}
        </>
    );

    // One tree for both layouts, so resizing the window keeps you on the same screen
    return (
        <SupportFrame>
        <div style={wide ? undefined : { minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
            {wide ? <Sidebar user={user} current={view} area={area} trainer={!!trainer} news={invites.length > 0} requests={waiting} counts={counts} onArea={goArea} onChange={v => handleViewChange(v)} onLogout={logout} />
                : <Header user={user} onLogout={logout} onYou={() => handleViewChange('you')} news={invites.length > 0} launchSource={launchSource} />}
            {!wide && trainer && <div className="c-mode-bar"><Seg className="c-mode" label="My health or my clients" value={area} onChange={goArea} options={modes(waiting)} /></div>}
            <main className={wide ? 'w-main' : undefined} style={wide ? undefined : { flex: 1 }}>{screen}</main>
            {!wide && <BottomNav tabs={area === 'clients' ? COACH_TABS : undefined} counts={counts} current={view === 'coach-client' ? 'coach-clients' : view === 'coach-live' ? 'coach-today' : view === 'book' ? 'calendar' : view} onChange={v => handleViewChange(v)} />}
        </div>
        <VersionBanner />
        </SupportFrame>
    );
}
