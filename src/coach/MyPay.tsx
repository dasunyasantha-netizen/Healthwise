import { useCallback, useEffect, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { ArrowLeft, Banknote, Check, ChevronRight, HandCoins, TriangleAlert, X } from 'lucide-react';
import { api } from '../services/api';
import { confirmDialog, notifyDialog } from '../components/ConfirmDialog';
import { Card, Empty, iso, PageHead, Seg } from '../wide/ui';
import { User } from '../types';
import { ago, Due, first, lkr, lower, Problem } from './parts';
import { BankDetails, dueText, METHOD, Method, Month, monthName, NoPayee, Payee, Payment, PicturePicker, QrDetails, Receipt, shortDay, statusOf } from './payParts';

interface Mine { id: string; trainerName: string; active: boolean; fee: number | null; months: Month[]; payee: Payee | null }

/** On Home, from three days before a payment is due. */
export function HomeDue({ due, onOpen }: { due: Due[]; onOpen: () => void }) {
    if (!due.length) return null;
    const today = iso(new Date());
    const late = due[0].dueDate < today;
    return (
        <div className="c-invites">
            <button className="c-banner" onClick={onOpen}><span className={`f-icon${late ? ' late' : ''}`}><Banknote size={21} /></span>
                <span className="w-grow"><span className="c-strong">Pay {first(due[0].trainerName)} {lkr(due[0].amount)}</span>
                    <span className="w-sub" style={{ display: 'block' }}>{monthName(due[0].month)} training. {dueText(due[0].dueDate, today)}{due.length > 1 && `, and ${due.length - 1} more`}</span></span><ChevronRight size={18} /></button>
        </div>
    );
}

function PayCard({ t, m, today, onDone, onMonth }: { t: Mine; m: Month; today: string; onDone: () => void; onMonth: (id: string) => void }) {
    const payee = t.payee;
    const [method, setMethod] = useState<Method>(payee?.qr ? 'qr' : payee?.account ? 'bank' : 'cash');
    const [slip, setSlip] = useState<string | null>(null);
    const [other, setOther] = useState(false);
    const [amount, setAmount] = useState(String(m.open));
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const name = first(t.trainerName);
    const paying = other ? Number(amount) || 0 : m.open;
    const last = m.payments[m.payments.length - 1];
    const months = t.months.filter(x => x.open > 0).reverse();
    const send = async () => {
        setBusy(true); setProblem('');
        try {
            await api.coaching.sendPayment(m.id, { amount: paying, method, slip: method === 'cash' ? null : slip });
            await notifyDialog({ title: `${name} has been told`, message: `You get a receipt once ${name} confirms it.`, icon: <Check size={22} /> });
            onDone();
        } catch (e: any) { setProblem(e.message); setBusy(false); }
    };
    return (
        <div className="w-col">
            {months.length > 1 && <div className="c-scroll"><Seg label="Month" value={m.id} onChange={onMonth} options={months.map(x => ({ id: x.id, label: monthName(x.month) }))} /></div>}
            {last?.status === 'refused' && <div className="c-problem" style={{ margin: 0 }} role="alert">{name} couldn't find your {lkr(last.amount)}{last.reason ? `: ${last.reason}` : '. Check it and send it again.'}</div>}
            <Card className="f-hero">
                <span>{monthName(m.month)} training</span><b>{lkr(paying)}</b><span className={m.dueDate < today ? 'late' : ''}>{dueText(m.dueDate, today)}{m.received + m.sent > 0 && `. ${lkr(m.received + m.sent)} already sent`}</span>
                {!other ? <button className="w-link" onClick={() => { setOther(true); setAmount(''); }}>Pay part of it</button>
                    : <div className="f-other"><input className="input" type="number" inputMode="numeric" min={1} max={m.open} autoFocus value={amount} aria-label="Amount, LKR" placeholder="Amount, LKR" onChange={e => setAmount(e.target.value)} /><button className="w-btn" onClick={() => setOther(false)}>Full amount</button></div>}
            </Card>
            <Card>
                <Seg className="f-seg" label="How to pay" value={method} onChange={setMethod} options={[{ id: 'qr', label: 'LankaQR' }, { id: 'bank', label: 'Bank transfer' }, { id: 'cash', label: 'Cash' }]} />
                {method === 'qr' && (payee?.qr ? <QrDetails payee={payee} amount={paying} /> : <NoPayee text={`${name} hasn't added a LankaQR. Ask for it, or choose another way.`} />)}
                {method === 'bank' && (payee?.account ? <BankDetails payee={payee} amount={paying} /> : <NoPayee text={`${name} hasn't added a bank account. Ask for it, or choose another way.`} />)}
                {method === 'cash' && <Empty icon={HandCoins} title={`Give ${name} the cash`} text={`Then tap I've paid. ${name} confirms it and you get a receipt.`} />}
            </Card>
            {method !== 'cash' && <PicturePicker value={slip} onChange={setSlip} title="Add your payment slip" sub="A screenshot is fine" />}
            <Problem text={problem} />
            <p className="w-sub" style={{ textAlign: 'center' }}>{method === 'cash' ? 'HealthWise never handles the money.' : `The money goes straight to ${name}'s bank.`}</p>
            <div className="p-bar f-paid"><button className="w-btn primary grow" disabled={busy || paying < 1 || paying > m.open} onClick={send}><Check size={17} /> {busy ? 'Sending…' : paying > m.open ? `Only ${lkr(m.open)} is left` : "I've paid"}</button></div>
        </div>
    );
}

export default function MyPayPage({ user, onBack, onChanged }: { user: User; onBack: () => void; onChanged: () => void }) {
    const [data, setData] = useState<{ today: string; trainers: Mine[] } | null>(null);
    const [problem, setProblem] = useState('');
    const [id, setId] = useState('');
    const [monthId, setMonthId] = useState('');
    const [receipt, setReceipt] = useState<{ p: Payment; month: string } | null>(null);
    const load = useCallback(() => api.coaching.myPayments().then((d: any) => { setData(d); setProblem(''); }).catch((e: any) => setProblem(e.message)), []);
    useEffect(() => { load(); }, [load]);
    const done = () => { load(); onChanged(); window.scrollTo(0, 0); };
    const withdraw = async (p: Payment) => {
        if (!await confirmDialog({ title: 'Take this back?', message: `Your trainer won't be asked to check ${lkr(p.amount)} any more.`, confirmLabel: 'Take it back', cancelLabel: 'Keep it', icon: <X size={22} /> })) return;
        try { await api.coaching.withdrawPayment(p.id); } catch (e: any) { await notifyDialog({ title: "Couldn't do that", message: e.message }); }
        done();
    };

    const today = data?.today ?? iso(new Date());
    const trainers = data?.trainers ?? [];
    const t = trainers.find(x => x.id === id) ?? trainers.find(x => x.active && x.months.some(m => m.open > 0)) ?? trainers[0];
    const open = t?.active ? t.months.filter(m => m.open > 0).reverse() : [];      // oldest first
    const m = open.find(x => x.id === monthId) ?? open[0];
    const name = first(t?.trainerName ?? 'your trainer');
    return (
        <div className="w-page f-page">
            <button className="w-link c-back" onClick={onBack}><ArrowLeft size={17} /> Back</button>
            <PageHead title={m ? `Pay ${name}` : 'Payments'} sub={t && !m ? t.trainerName : undefined} />
            {!data && !problem && <div className="loading-full" style={{ minHeight: 240 }}><div className="spinner" /></div>}
            {problem && <Card><Empty icon={TriangleAlert} title="Couldn't load your payments" text={problem}><button className="w-btn" onClick={load}>Try again</button></Empty></Card>}
            {trainers.length > 1 && <div className="c-scroll" style={{ marginBottom: 18 }}><Seg label="Trainer" value={t!.id} onChange={v => { setId(v); setMonthId(''); }} options={trainers.map(x => ({ id: x.id, label: first(x.trainerName) }))} /></div>}
            {data && !t && !problem && <Card><Empty icon={Banknote} title="No payments" text="When your trainer sets a monthly fee, you can pay it here." /></Card>}
            {t && !problem && (
                <div className="f-two">
                    {m ? <PayCard key={`${m.id}${m.open}`} t={t} m={m} today={today} onDone={done} onMonth={setMonthId} />
                        : <Card><Empty icon={Check} title={t.active ? (t.months.some(x => x.sent) ? `${name} is checking your payment` : 'All paid') : `You no longer train with ${name}`} text={t.active ? (t.months.some(x => x.sent) ? 'You get a receipt once it is confirmed.' : 'The next month shows up here before it is due.') : 'Your receipts stay here.'} /></Card>}
                    <Card title="History">
                        {!t.months.some(x => x.payments.length) && <p className="w-text">Your receipts show up here.</p>}
                        {t.months.filter(x => x.payments.length).map(x => {
                            const s = statusOf(x, today);
                            return (
                                <div key={x.id} className="f-hist">
                                    <div className="f-total"><span className="c-strong">{format(parseISO(`${x.month}-01`), 'MMMM yyyy')}</span><span className={`w-chip ${s.tone}`}>{s.label === 'To check' ? 'Being checked' : s.label}</span></div>
                                    {x.payments.map(p => (
                                        <div key={p.id} className="w-line"><div className="w-grow"><div className="c-strong">{lkr(p.amount)}</div><div className="w-sub">{METHOD[p.method]}, {p.status === 'sent' ? `sent ${lower(ago(p.at))}` : shortDay(p.paidOn)}{p.status === 'refused' && '. Not received'}</div></div>
                                            {p.status === 'received' && <button className="w-btn" onClick={() => setReceipt({ p, month: x.month })}>Receipt</button>}
                                            {p.status === 'sent' && <button className="w-btn" onClick={() => withdraw(p)}>Take back</button>}</div>
                                    ))}
                                </div>
                            );
                        })}
                    </Card>
                </div>
            )}
            {receipt && t && <Receipt payment={receipt.p} month={receipt.month} from={user.name} to={t.trainerName} onClose={() => setReceipt(null)} />}
        </div>
    );
}
