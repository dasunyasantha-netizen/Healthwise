import { useState } from 'react';
import { addMonths, format } from 'date-fns';
import { ArrowLeft, Banknote, Check, Coins, ChevronRight, LifeBuoy, LogOut, UserCheck, UserMinus, Users } from 'lucide-react';
import { api } from '../services/api';
import { confirmDialog, notifyDialog } from '../components/ConfirmDialog';
import { Avatar } from '../components/Header';
import { Card, PageHead, Tile } from '../wide/ui';
import { User } from '../types';
import { BookStart, RequestLink } from './MySessions';
import { Coaching, Face, Field, first, lkr, MyTrainer, Problem, Shares, ShareSwitches, Sheet, SHARES } from './parts';

// ─── AN INVITATION ───────────────────────────────────────────────────────────

/** The client decides here. The three things most trainers need start switched on; the rest start off. */
export function Invitation({ invite, onBack, onDone }: { invite: MyTrainer; onBack: () => void; onDone: () => void }) {
    const [shares, setShares] = useState<Shares>({ workouts: true, meals: true, body: true, habits: false, vitals: false });
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const name = first(invite.trainerName);
    const answer = async (send: () => Promise<unknown>) => {
        setBusy(true); setProblem('');
        try { await send(); onDone(); } catch (e: any) { setProblem(e.message); setBusy(false); }
    };
    const decline = async () => {
        if (await confirmDialog({ title: `Say no to ${name}?`, message: "They won't see anything of yours.", confirmLabel: 'No thanks', cancelLabel: 'Go back' })) answer(() => api.coaching.decline(invite.id));
    };
    return (
        <div className="w-page c-narrow">
            <button className="w-link c-back" onClick={onBack}><ArrowLeft size={17} /> Back</button>
            <PageHead title={`Train with ${name}?`} />
            <div className="w-col">
                <Card>
                    <div className="c-who" style={{ margin: 0 }}><Face name={invite.trainerName} size={52} /><div><div className="c-strong" style={{ fontSize: 16 }}>{invite.trainerName}</div><div className="w-sub">{invite.headline || 'Trainer'}</div></div></div>
                    {invite.message && <p className="w-text" style={{ marginTop: 14, color: 'var(--color-text)' }}>“{invite.message}”</p>}
                </Card>
                <Card title={`What can ${name} see?`} sub="You can change this at any time."><ShareSwitches shares={shares} onChange={setShares} /></Card>
                {invite.monthlyFee && <p className="w-text" style={{ textAlign: 'center' }}>Training is {lkr(invite.monthlyFee)} a month, paid straight to {name}.</p>}
                <Problem text={problem} />
                <div className="c-answer">
                    <button className="w-btn primary" disabled={busy} onClick={() => answer(() => api.coaching.accept(invite.id, shares))}><Check size={18} /> Accept</button>
                    <button className="w-btn" disabled={busy} onClick={decline}>No thanks</button>
                </div>
            </div>
        </div>
    );
}

export function InviteBanner({ invites, onOpen }: { invites: MyTrainer[]; onOpen: (id: string) => void }) {
    return <>{invites.map(i => (
        <button key={i.id} className="c-banner" onClick={() => onOpen(i.id)}>
            <Face name={i.trainerName} size={42} />
            <span className="w-grow"><span className="c-strong">{i.trainerName} wants to train you</span><span className="w-sub" style={{ display: 'block' }}>See the invitation</span></span>
            <ChevronRight size={18} />
        </button>
    ))}</>;
}

// ─── SHEETS ──────────────────────────────────────────────────────────────────

function SharesSheet({ link, onClose, onDone }: { link: MyTrainer; onClose: () => void; onDone: () => void }) {
    const [shares, setShares] = useState(link.shares);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const save = async () => {
        setBusy(true); setProblem('');
        try { await api.coaching.shares(link.id, shares); onDone(); } catch (e: any) { setProblem(e.message); setBusy(false); }
    };
    return (
        <Sheet title={`What can ${first(link.trainerName)} see?`} sub="Anything you switch off is hidden straight away." onClose={onClose} onSubmit={save}
            foot={<button className="w-btn primary grow" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>}>
            <ShareSwitches shares={shares} onChange={setShares} />
            <Problem text={problem} />
        </Sheet>
    );
}

function TrainerSheet({ user, coaching, onClose, onDone }: { user: User; coaching: Coaching; onClose: () => void; onDone: () => void }) {
    const t = coaching.trainer;
    const [name, setName] = useState(t?.name ?? user.name);
    const [headline, setHeadline] = useState(t?.headline ?? '');
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const until = t ? new Date(t.freeUntil) : addMonths(new Date(), coaching.freeMonths);
    const save = async () => {
        setBusy(true); setProblem('');
        try { await api.coaching.saveTrainer({ name, headline }); onDone(); } catch (e: any) { setProblem(e.message); setBusy(false); }
    };
    return (
        <Sheet title={t?.active ? 'Trainer details' : 'Train clients'} sub="This is what people see when you invite them." onClose={onClose} onSubmit={save}
            foot={<button className="w-btn primary grow" disabled={busy || !name.trim()}>{busy ? 'Saving…' : t?.active ? 'Save' : 'Turn on trainer mode'}</button>}>
            <Field label="Your name"><input className="input" value={name} maxLength={80} onChange={e => setName(e.target.value)} /></Field>
            <Field label="What you do" hint="(optional)"><input className="input" value={headline} maxLength={80} placeholder="Personal trainer, Colombo 7" onChange={e => setHeadline(e.target.value)} /></Field>
            <p className="c-price">{until > new Date() ? `Free until ${format(until, 'd MMMM yyyy')}. After that it's` : "It's"} {lkr(coaching.feePerClient)} a month for each client, paid by you. Your clients use HealthWise free.</p>
            <Problem text={problem} />
        </Sheet>
    );
}

// ─── THE PAGE ────────────────────────────────────────────────────────────────

export default function You({ user, coaching, superuser, onReload, onInvite, onBook, onPay, onFees, onClients, onSupport, onLogout }: {
    user: User; coaching: Coaching | null; superuser: boolean; onReload: () => void; onInvite: (id: string) => void; onBook: (start: BookStart) => void; onPay: () => void; onFees: () => void; onClients: () => void; onSupport: () => void; onLogout: () => void;
}) {
    const [sharing, setSharing] = useState<MyTrainer | null>(null);
    const [editing, setEditing] = useState(false);
    const trainer = coaching?.trainer?.active ? coaching.trainer : null;
    const mine = coaching?.trainers.filter(t => t.status === 'active') ?? [];
    const invites = coaching?.trainers.filter(t => t.status === 'invited') ?? [];

    const leave = async (t: MyTrainer) => {
        if (!await confirmDialog({ title: `Stop training with ${first(t.trainerName)}?`, message: "They won't see your records any more, and coming sessions are cancelled. Your own records stay.", confirmLabel: 'Stop', tone: 'danger', icon: <UserMinus size={22} /> })) return;
        try { await api.coaching.leave(t.id); } catch (e: any) { notifyDialog({ title: "Couldn't do that", message: e.message }); }
        onReload();
    };
    const stop = async () => {
        if (!await confirmDialog({ title: 'Turn off trainer mode?', message: 'All your clients are removed, coming sessions are cancelled and you stop seeing their records.', confirmLabel: 'Turn off', tone: 'danger', icon: <UserMinus size={22} /> })) return;
        try { await api.coaching.stopTraining(); } catch (e: any) { notifyDialog({ title: "Couldn't do that", message: e.message }); }
        onReload();
    };

    return (
        <div className="w-page c-narrow">
            <PageHead title="You" />
            <div className="w-col">
                <Card><div className="c-who" style={{ margin: 0 }}><Avatar user={user} size={52} /><div className="w-grow"><div className="c-strong" style={{ fontSize: 16 }}>{user.name}</div>{user.email && <div className="w-sub">{user.email}</div>}</div></div></Card>

                <InviteBanner invites={invites} onOpen={onInvite} />

                {mine.map(t => (
                    <Card key={t.id} title={t.trainerName} sub={t.headline || 'Your trainer'} side={<span className="w-chip ok"><UserCheck size={13} /> Your trainer</span>}>
                        <p className="w-text">{SHARES.some(s => t.shares[s.key]) ? `Can see: ${SHARES.filter(s => t.shares[s.key]).map(s => s.label.toLowerCase()).join(', ')}.` : "Can't see any of your records."}{t.monthlyFee ? ` ${lkr(t.monthlyFee)} a month.` : ''}</p>
                        {t.booking && <RequestLink name={first(t.trainerName)} onClick={() => onBook({ trainerId: t.id })} />}
                        <div className="w-row-actions" style={{ marginTop: 14 }}><button className="w-btn grow" onClick={() => setSharing(t)}>Change what they see</button><button className="w-btn" onClick={() => leave(t)}>Stop</button></div>
                    </Card>
                ))}

                {(coaching?.paid || mine.some(t => t.monthlyFee)) && <button className="w-card c-row-link" onClick={onPay}><Tile icon={Banknote} tone="green" /><span className="w-grow"><span className="c-strong">Payments</span><span className="w-sub" style={{ display: 'block' }}>Pay your trainer and see receipts</span></span><ChevronRight size={18} /></button>}

                {coaching && (trainer ? (
                    <Card title="Trainer mode" sub={[trainer.name, trainer.headline].filter(Boolean).join(', ')} side={<span className="w-chip ok">On</span>}>
                        <p className="w-text">{new Date(trainer.freeUntil) > new Date() ? `Free until ${format(new Date(trainer.freeUntil), 'd MMMM yyyy')}. After that it's ` : "It's "}{lkr(coaching.feePerClient)} a month for each client.</p>
                        <div className="w-row-actions" style={{ marginTop: 14 }}>
                            <button className="w-btn primary grow" onClick={onClients}><Users size={16} /> My clients</button>
                            <button className="w-btn" onClick={() => setEditing(true)}>Edit</button>
                            <button className="w-btn" onClick={stop}>Turn off</button>
                        </div>
                    </Card>
                ) : (
                    <button className="w-card c-row-link" onClick={() => setEditing(true)}><Tile icon={Users} tone="red" /><span className="w-grow"><span className="c-strong">Are you a trainer?</span><span className="w-sub" style={{ display: 'block' }}>Invite clients and follow their progress</span></span><ChevronRight size={18} /></button>
                ))}

                {superuser && <button className="w-card c-row-link" onClick={onFees}><Tile icon={Coins} /><span className="w-grow"><span className="c-strong">Trainer fees</span><span className="w-sub" style={{ display: 'block' }}>What trainers pay for HealthWise</span></span><ChevronRight size={18} /></button>}
                {superuser && <button className="w-card c-row-link" onClick={onSupport}><Tile icon={LifeBuoy} /><span className="w-grow"><span className="c-strong">Support Access</span><span className="w-sub" style={{ display: 'block' }}>See HealthWise as one of its users</span></span><ChevronRight size={18} /></button>}
                <button className="w-btn" onClick={onLogout}><LogOut size={16} /> Sign out</button>
            </div>
            {sharing && <SharesSheet link={sharing} onClose={() => setSharing(null)} onDone={() => { setSharing(null); onReload(); }} />}
            {editing && coaching && <TrainerSheet user={user} coaching={coaching} onClose={() => setEditing(false)} onDone={() => { setEditing(false); onReload(); if (!trainer) onClients(); }} />}
        </div>
    );
}
