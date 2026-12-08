import { useEffect, useState } from 'react';
import { Check, ChevronRight, Search, Send, UserPlus } from 'lucide-react';
import { api } from '../services/api';
import { Empty } from '../wide/ui';
import { Client, Face, Field, first, Problem, Sheet } from './parts';

interface Details { goal: string; monthlyFee: string; dueDay: string; workoutsPerWeek: string }
interface Person { id: number; name: string; phone: string; known: boolean; status: string | null }

function DetailFields({ value, onChange }: { value: Details; onChange: (v: Details) => void }) {
    const set = (key: keyof Details) => (e: { target: { value: string } }) => onChange({ ...value, [key]: e.target.value });
    return (
        <>
            <Field label="Their goal" hint="(optional)"><input className="input" value={value.goal} maxLength={120} placeholder="Lose fat, get stronger" onChange={set('goal')} /></Field>
            <div className="c-pair">
                <Field label="Workouts a week"><input className="input" type="number" inputMode="numeric" min={1} max={14} value={value.workoutsPerWeek} placeholder="3" onChange={set('workoutsPerWeek')} /></Field>
                <Field label="Fee a month, LKR"><input className="input" type="number" inputMode="numeric" min={1} max={10000000} value={value.monthlyFee} placeholder="12000" onChange={set('monthlyFee')} /></Field>
            </div>
            {value.monthlyFee && <Field label="Due each month on"><select className="input" value={value.dueDay} onChange={set('dueDay')}><option value="">The day they started</option>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i === 30 ? 'The last day' : `Day ${i + 1}`}</option>)}</select></Field>}
        </>
    );
}

const asDetails = (d: Details) => ({ goal: d.goal, monthlyFee: d.monthlyFee || null, dueDay: d.dueDay || null, workoutsPerWeek: d.workoutsPerWeek || null });

export function AddClient({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
    const [q, setQ] = useState('');
    const [people, setPeople] = useState<Person[] | null>(null);
    const [searchedFor, setSearchedFor] = useState('');
    const [person, setPerson] = useState<Person | null>(null);
    const [message, setMessage] = useState('');
    const [details, setDetails] = useState<Details>({ goal: '', monthlyFee: '', dueDay: '', workoutsPerWeek: '3' });
    const [problem, setProblem] = useState('');
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        const text = q.trim();
        setProblem('');
        if (text.length < 3) { setPeople(null); return; }
        let live = true;
        const timer = setTimeout(() => {
            api.coaching.people(text).then(r => { if (live) { setPeople(r); setSearchedFor(text); } }).catch(e => { if (live) { setPeople(null); setProblem(e.message); } });
        }, 300);
        return () => { live = false; clearTimeout(timer); };
    }, [q]);

    if (!person) return (
        <Sheet title="Add a client" sub="They need a Pickiti account. Search by name or mobile number." onClose={onClose}>
            <div className="w-search"><Search size={18} /><input className="input" autoFocus value={q} placeholder="Name or mobile number" aria-label="Name or mobile number" onChange={e => setQ(e.target.value)} /></div>
            <Problem text={problem} />
            <div className="c-results">
                {people?.map(p => (
                    <button type="button" key={p.id} className="w-pick" disabled={!!p.status} onClick={() => { setPerson(p); setProblem(''); }}>
                        <Face name={p.name} size={40} />
                        <span className="w-grow"><span className="c-strong">{p.name}</span><span className="w-sub" style={{ display: 'block' }}>{[p.known && 'You know them', p.phone].filter(Boolean).join(', ') || 'On Pickiti'}</span></span>
                        {p.status ? <span className="w-chip">{p.status === 'active' ? 'Your client' : 'Invited'}</span> : <ChevronRight size={18} />}
                    </button>
                ))}
                {people?.length === 0 && <Empty icon={UserPlus} title="No one found" text="Ask them to sign up on Pickiti first, then search for their mobile number." />}
            </div>
        </Sheet>
    );

    const send = async () => {
        setBusy(true); setProblem('');
        try { await api.coaching.invite({ personId: person.id, q: searchedFor, message, ...asDetails(details) }); onDone(); }
        catch (e: any) { setProblem(e.message); setBusy(false); }
    };
    return (
        <Sheet title={`Invite ${first(person.name)}`} sub="They accept and choose what you can see." onClose={onClose} onSubmit={send} foot={
            <>
                <button type="button" className="w-btn" onClick={() => setPerson(null)}>Back</button>
                <button className="w-btn primary grow" disabled={busy}><Send size={16} /> {busy ? 'Sending…' : 'Send invitation'}</button>
            </>
        }>
            <div className="c-who"><Face name={person.name} size={44} /><div><div className="c-strong">{person.name}</div><div className="w-sub">{person.phone || 'On Pickiti'}</div></div></div>
            <Field label="Message" hint="(optional)"><textarea className="input" rows={2} maxLength={300} value={message} placeholder={`Hi ${first(person.name)}, accept this and I'll send your first plan.`} onChange={e => setMessage(e.target.value)} /></Field>
            <DetailFields value={details} onChange={setDetails} />
            <p className="w-sub">{first(person.name)} sees the fee on the invitation. It's paid straight to you.</p>
            <Problem text={problem} />
        </Sheet>
    );
}

export function EditClient({ client, onClose, onDone }: { client: Client; onClose: () => void; onDone: () => void }) {
    const [details, setDetails] = useState<Details>({ goal: client.goal ?? '', monthlyFee: String(client.monthlyFee ?? ''), dueDay: String(client.dueDay ?? ''), workoutsPerWeek: String(client.workoutsPerWeek ?? '') });
    const [problem, setProblem] = useState('');
    const [busy, setBusy] = useState(false);
    const save = async () => {
        setBusy(true); setProblem('');
        try { await api.coaching.updateClient(client.id, asDetails(details)); onDone(); }
        catch (e: any) { setProblem(e.message); setBusy(false); }
    };
    return (
        <Sheet title={first(client.name)} sub="Goal, weekly target and fee" onClose={onClose} onSubmit={save}
            foot={<button className="w-btn primary grow" disabled={busy}><Check size={16} /> {busy ? 'Saving…' : 'Save'}</button>}>
            <DetailFields value={details} onChange={setDetails} />
            <Problem text={problem} />
        </Sheet>
    );
}
