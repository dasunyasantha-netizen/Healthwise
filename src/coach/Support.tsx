import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Monitor, Search, Smartphone, Tablet, TriangleAlert, Users } from 'lucide-react';
import { api, getBaseUrl } from '../services/api';
import { requireSharedSignIn } from '../services/sharedAuth';
import { claims, endSupport, startSupport } from '../services/supportAccess';
import { Card, Empty, PageHead } from '../wide/ui';
import { Face, Field, Problem, Sheet, Switch } from './parts';

interface Person { id: number; name: string; phone: string; trainer: boolean }

/** Required in every Pickiti app: a superuser sees HealthWise as any of its people. */
export default function SupportPage({ onBack }: { onBack: () => void }) {
    const [people, setPeople] = useState<Person[] | null>(null);
    const [problem, setProblem] = useState('');
    const [q, setQ] = useState('');
    const [person, setPerson] = useState<Person | null>(null);
    const load = useCallback(() => { setProblem(''); api.support.users().then(setPeople).catch(e => setProblem(e.message)); }, []);
    useEffect(load, [load]);
    const needle = q.trim().toLowerCase();
    const shown = (people ?? []).filter(p => !needle || p.name.toLowerCase().includes(needle) || p.phone.includes(needle.replace(/^0/, '')));
    return (
        <div className="w-page c-narrow">
            <button className="w-link c-back" onClick={onBack}><ArrowLeft size={17} /> Back</button>
            <PageHead title="Support Access" sub="See HealthWise exactly as someone else does. It lasts 15 minutes and is logged." />
            <div className="w-search" style={{ marginBottom: 16 }}><Search size={18} /><input className="input" value={q} placeholder="Search name or mobile" aria-label="Search name or mobile" onChange={e => setQ(e.target.value)} /></div>
            <Card>
                {problem && <Empty icon={TriangleAlert} title="Couldn't load the list" text={problem}><button className="w-btn" onClick={load}>Try again</button></Empty>}
                {!people && !problem && <div className="loading-full" style={{ minHeight: 160 }}><div className="spinner" /></div>}
                {people && !shown.length && <Empty icon={Users} title="No one matches" />}
                {shown.slice(0, 100).map(p => (
                    <div key={p.id} className="w-line">
                        <Face name={p.name} size={40} />
                        <div className="w-grow"><div className="c-strong">{p.name}</div><div className="w-sub">{[p.phone, p.trainer && 'Trainer'].filter(Boolean).join(', ')}</div></div>
                        <button className="w-btn" onClick={() => setPerson(p)}>View as</button>
                    </div>
                ))}
                {shown.length > 100 && <p className="w-sub" style={{ paddingTop: 12 }}>Showing the first 100. Search to find someone else.</p>}
            </Card>
            {person && <ViewAs person={person} onClose={() => setPerson(null)} />}
        </div>
    );
}

function ViewAs({ person, onClose }: { person: Person; onClose: () => void }) {
    const [reason, setReason] = useState('');
    const [changes, setChanges] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const go = async () => {
        if (reason.trim().length < 5) { setProblem('Give a reason of at least 5 letters.'); return; }
        setBusy(true); setProblem('');
        try { await startSupport(person.id, reason.trim(), changes, getBaseUrl()); }
        catch (e: any) { setProblem(e?.name === 'NotAllowedError' ? 'The passkey check was cancelled.' : e?.message || "Support access couldn't start."); setBusy(false); }
    };
    return (
        <Sheet title={`View as ${person.name}`} sub="15 minutes, then it ends by itself." onClose={onClose} onSubmit={go}
            foot={<button className="w-btn primary grow" disabled={busy}><KeyRound size={16} /> {busy ? 'Waiting for your passkey…' : 'Confirm with passkey'}</button>}>
            <Field label="Reason" hint="(kept in the history)"><textarea className="input" rows={2} maxLength={500} value={reason} autoFocus onChange={e => setReason(e.target.value)} /></Field>
            <Switch on={changes} label="Allow changes" sub="Every change is logged" onChange={setChanges} />
            <Problem text={problem} />
        </Sheet>
    );
}

// ─── THE BAR WHILE VIEWING ───────────────────────────────────────────────────

type Size = 'phone' | 'tablet' | 'desktop';
const WIDTH = { phone: 390, tablet: 820 };
const SIZES = [{ id: 'phone', label: 'Phone', icon: Smartphone }, { id: 'tablet', label: 'Tablet', icon: Tablet }, { id: 'desktop', label: 'Desktop', icon: Monitor }] as const;

const end = async () => { if (!await endSupport()) requireSharedSignIn(); };

/** Who is being viewed, a Phone / Tablet / Desktop switch, and End. Wraps the app so it can show it inside a device frame. */
export function SupportFrame({ children }: { children: React.ReactNode }) {
    const me = claims();
    const [size, setSize] = useState<Size>('desktop');
    const [left, setLeft] = useState(() => (me?.exp ?? 0) * 1000 - Date.now());
    const viewing = !!me?.previewMode;
    useEffect(() => {
        if (!viewing) return;
        const timer = setInterval(() => {
            const ms = me.exp * 1000 - Date.now();
            setLeft(ms);
            if (ms <= 0 && window.self === window.top) { clearInterval(timer); end(); }
        }, 1000);
        return () => clearInterval(timer);
    }, [viewing, me?.exp]);

    // Inside a frame (ours, or the one on SysWise) the page around it already has the bar
    if (!viewing || window.self !== window.top) return <>{children}</>;
    const seconds = Math.max(0, Math.floor(left / 1000));
    return (
        <div className={`c-support${me.previewSaveChanges ? ' writes' : ''}`}>
            <div className="c-support-bar" role="status">
                <span><b>Support access</b> · viewing as {me.previewName || 'this person'} · {me.previewSaveChanges ? 'changes are saved and logged' : 'read-only'} · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
                <span className="c-support-tools">
                    <span className="c-sizes" role="group" aria-label="Screen size">{SIZES.map(s => <button key={s.id} aria-pressed={size === s.id} onClick={() => setSize(s.id)}><s.icon size={15} /> <span>{s.label}</span></button>)}</span>
                    <button className="c-end" onClick={end}>End</button>
                </span>
            </div>
            {size === 'desktop' ? <div className="c-support-app">{children}</div> : (
                <div className="c-stage"><iframe key={size} title={`${size} view`} src={window.location.pathname} style={{ width: WIDTH[size] + 20 }} /></div>
            )}
        </div>
    );
}
