import { useCallback, useEffect, useState } from 'react';
import { addDays, addMonths, format, parseISO } from 'date-fns';
import { Banknote, Check, ChevronLeft, ChevronRight, Clock, FileSearch, HandCoins, QrCode, TriangleAlert } from 'lucide-react';
import { api } from '../services/api';
import { confirmDialog, notifyDialog } from '../components/ConfirmDialog';
import { Card, Empty, iso, PageHead, plural, Seg, Stat } from '../wide/ui';
import { ago, Face, Field, first, lkr, Problem, Sheet } from './parts';
import { BankDetails, canReceive, dueText, inStoreApp, METHOD, Method, Month, monthName, Payee, PayeeSheet, Payment, PicturePicker, QrDetails, Receipt, shortDay, Slip, statusOf } from './payParts';

type Row = Month & { clientId: string; clientName: string; active: boolean };
interface Bill { id: string; from: string; clients: number; amount: number; status: 'due' | 'sent' | 'paid' | 'refused'; reason: string | null }
interface Fee { bills: Bill[]; owed: number; payBy: string | null; canPay: boolean; paused: boolean; freeUntil: string; clients: number; payee: Payee | null }
interface Data { month: string; today: string; canRemind: boolean; rows: Row[]; noFee: { id: string; name: string }[]; payee: Payee; fee: Fee }

const oops = (e: any) => notifyDialog({ title: "Couldn't do that", message: e.message });

function details(r: Row, today: string, month: string): string {
    const last = [...r.payments].reverse().find(p => p.status === (r.sent ? 'sent' : 'received'));
    const text = !r.amount ? '' : r.sent && last ? `Sent ${ago(last.at).toLowerCase()}` : !r.left && last ? `${METHOD[last.method]}, ${shortDay(last.paidOn)}` : r.received ? `${lkr(r.left)} left. ${dueText(r.dueDate, today)}` : dueText(r.dueDate, today);
    return [r.month !== month && monthName(r.month), text, !r.active && 'No longer a client'].filter(Boolean).join('. ');
}

// ─── CHECK A SLIP ────────────────────────────────────────────────────────────

function CheckCard({ list, at, onAt, onDone }: { list: { row: Row; p: Payment }[]; at: number; onAt: (n: number) => void; onDone: () => void }) {
    const [busy, setBusy] = useState(false);
    const [refusing, setRefusing] = useState(false);
    const [reason, setReason] = useState('');
    const { row, p } = list[at];
    const name = first(row.clientName);
    const answer = async (received: boolean) => {
        setBusy(true);
        try { await api.coaching.answerPayment(p.id, { received, reason }); } catch (e) { await oops(e); }
        setBusy(false); setRefusing(false); setReason(''); onDone();
    };
    return (
        <Card className="f-check" title={p.hasSlip ? 'Check this slip' : 'Did you get this?'} sub={list.length > 1 ? `${at + 1} of ${list.length}` : undefined}
            side={list.length > 1 && <span className="f-steps"><button className="w-iconbtn" aria-label="Previous" disabled={!at} onClick={() => onAt(at - 1)}><ChevronLeft size={18} /></button><button className="w-iconbtn" aria-label="Next" disabled={at === list.length - 1} onClick={() => onAt(at + 1)}><ChevronRight size={18} /></button></span>}>
            <div className="c-who" style={{ marginBottom: 14 }}><Face name={row.clientName} size={44} /><div className="w-grow"><div className="c-strong">{row.clientName}</div>
                <div className="w-sub">{lkr(p.amount)} for {monthName(row.month)}, {p.method === 'cash' ? 'in cash' : `by ${p.method === 'qr' ? 'LankaQR' : 'bank transfer'}`}, {ago(p.at).toLowerCase()}</div></div></div>
            {p.hasSlip ? <Slip id={p.id} load={api.coaching.slip} /> : p.method !== 'cash' && <p className="w-text">No slip added. Look for it in your bank app.</p>}
            <div className="w-row-actions" style={{ marginTop: 14 }}>
                <button className="w-btn primary grow" disabled={busy} onClick={() => answer(true)}><Check size={16} /> Received</button>
                <button className="w-btn" disabled={busy} onClick={() => setRefusing(true)}>Not received</button>
            </div>
            {refusing && (
                <Sheet title={`Tell ${name} it hasn't come?`} sub={`${name} is asked to check and send it again.`} onClose={() => setRefusing(false)} onSubmit={() => answer(false)}
                    foot={<button className="w-btn primary grow" disabled={busy}>{busy ? 'Sending…' : 'Not received'}</button>}>
                    <Field label="Reason" hint="(optional)"><input className="input" value={reason} maxLength={200} placeholder="It isn't in my account yet" onChange={e => setReason(e.target.value)} /></Field>
                </Sheet>
            )}
        </Card>
    );
}

// ─── MARK AS PAID ────────────────────────────────────────────────────────────

function MarkSheet({ row, rows, today, onPick, onClose, onDone }: { row: Row | null; rows: Row[]; today: string; onPick: (r: Row | null) => void; onClose: () => void; onDone: () => void }) {
    const [part, setPart] = useState(false);
    const [amount, setAmount] = useState('');
    const [method, setMethod] = useState<Method>('cash');
    const [paidOn, setPaidOn] = useState(today);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    if (!row) return (
        <Sheet title="Who paid?" onClose={onClose}>
            {!rows.length && <Empty icon={Check} title="Everyone has paid" text="There is nothing left to mark." />}
            {rows.map(r => (
                <button type="button" key={r.id} className="w-pick" onClick={() => onPick(r)}><Face name={r.clientName} size={40} />
                    <span className="w-grow"><span className="c-strong">{r.clientName}</span><span className="w-sub" style={{ display: 'block' }}>{monthName(r.month)}, {dueText(r.dueDate, today).toLowerCase()}</span></span><b className="f-num">{lkr(r.left)}</b></button>
            ))}
        </Sheet>
    );
    const name = first(row.clientName);
    const save = async () => {
        setBusy(true); setProblem('');
        try { await api.coaching.markPaid(row.id, { amount: part ? amount : row.left, method, paidOn }); onDone(); } catch (e: any) { setProblem(e.message); setBusy(false); }
    };
    return (
        <Sheet title="Mark as paid" onClose={onClose} onSubmit={save} foot={<button className="w-btn primary grow" disabled={busy || (part && !amount)}><Check size={16} /> {busy ? 'Saving…' : 'Mark as paid'}</button>}>
            <div className="c-who"><Face name={row.clientName} size={44} /><div className="w-grow"><div className="c-strong">{row.clientName}</div><div className="w-sub">{monthName(row.month)}, {dueText(row.dueDate, today).toLowerCase()}</div></div>
                {rows.length > 1 && <button type="button" className="w-link" onClick={() => { setPart(false); setAmount(''); setProblem(''); onPick(null); }}>Change</button>}</div>
            <div className="f-amount">{lkr(part ? Number(amount) || 0 : row.left)}</div>
            <Seg className="f-seg" label="Amount" value={part ? 'part' : 'full'} onChange={v => setPart(v === 'part')} options={[{ id: 'full', label: 'Full amount' }, { id: 'part', label: 'Part payment' }]} />
            {part && <Field label="Amount, LKR"><input className="input" type="number" inputMode="numeric" min={1} max={row.left} autoFocus value={amount} onChange={e => setAmount(e.target.value)} /></Field>}
            <div className="c-field"><span>How did {name} pay?</span><Seg className="f-seg" label="How they paid" value={method} onChange={setMethod} options={[{ id: 'cash', label: 'Cash' }, { id: 'bank', label: 'Bank' }, { id: 'qr', label: 'LankaQR' }]} /></div>
            <Field label="Paid on"><input className="input" type="date" required max={today} value={paidOn} onChange={e => setPaidOn(e.target.value)} /></Field>
            <p className="w-sub">{name} gets a receipt in HealthWise.</p>
            <Problem text={problem} />
        </Sheet>
    );
}

// ─── ONE MONTH ───────────────────────────────────────────────────────────────

function MonthSheet({ row, data, onClose, onDone, onClient, onMark }: { row: Row; data: Data; onClose: () => void; onDone: () => void; onClient: () => void; onMark: () => void }) {
    const [amount, setAmount] = useState(String(row.amount));
    const [editing, setEditing] = useState(false);
    const [problem, setProblem] = useState('');
    const name = first(row.clientName);
    const save = async () => { setProblem(''); try { await api.coaching.changeMonth(row.id, amount); onDone(); } catch (e: any) { setProblem(e.message); } };
    const undo = async (p: Payment) => {
        if (!await confirmDialog({ title: 'Undo this payment?', message: p.byTrainer ? `${lkr(p.amount)} is taken off, and ${name} owes it again.` : `${lkr(p.amount)} goes back to be checked.`, confirmLabel: 'Undo', cancelLabel: 'Keep it', tone: 'danger' })) return;
        try { await api.coaching.undoPayment(p.id); } catch (e) { await oops(e); }
        onDone();
    };
    const remind = async () => {
        try { await api.coaching.remindPayment(row.id); await notifyDialog({ title: 'Reminder sent', message: `${name} gets a notification on their phone if they have them on.` }); } catch (e: any) { await notifyDialog({ title: 'No reminder sent', message: e.message }); }
    };
    const s = statusOf(row, data.today);
    return (
        <Sheet title={row.clientName} sub={`${monthName(row.month)}. ${dueText(row.dueDate, data.today)}`} onClose={onClose} onSubmit={editing ? save : undefined}
            foot={row.active && (editing ? <><button type="button" className="w-btn" onClick={() => setEditing(false)}>Back</button><button className="w-btn primary grow">Save</button></>
                : row.open > 0 && !row.sent ? <>{data.canRemind && <button type="button" className="w-btn grow" onClick={remind}>Remind</button>}<button type="button" className="w-btn primary grow" onClick={onMark}>Mark as paid</button></> : undefined)}>
            <div className="f-total"><b>{lkr(row.amount)}</b><span className={`w-chip ${s.tone}`}>{s.label}</span></div>
            {editing ? <Field label={`Amount for ${monthName(row.month)}, LKR`} hint="(0 means not charged)"><input className="input" type="number" inputMode="numeric" min={0} required autoFocus value={amount} onChange={e => setAmount(e.target.value)} /></Field>
                : (
                    <>
                        {row.payments.map(p => (
                            <div key={p.id} className="f-pay">
                                <div className="w-line"><div className="w-grow"><div className="c-strong">{lkr(p.amount)}, {METHOD[p.method]}</div><div className="w-sub">{shortDay(p.paidOn)}. {p.status === 'received' ? 'Received' : p.status === 'sent' ? 'Waiting for you to check' : `Not received${p.reason ? `: ${p.reason}` : ''}`}</div></div>
                                    {p.status === 'received' && <button type="button" className="w-btn" onClick={() => undo(p)}>Undo</button>}</div>
                                {p.hasSlip && <Slip id={p.id} load={api.coaching.slip} />}
                            </div>
                        ))}
                        {!row.payments.length && <p className="w-text">Nothing paid yet.</p>}
                        {row.active && <div className="w-row-actions" style={{ marginTop: 16 }}><button type="button" className="w-link" onClick={() => setEditing(true)}>Change this month's amount</button><button type="button" className="w-link" onClick={onClient}>Open {name}</button></div>}
                    </>
                )}
            <Problem text={problem} />
        </Sheet>
    );
}

// ─── THE HEALTHWISE FEE ──────────────────────────────────────────────────────

function FeeCard({ fee, price, onDone }: { fee: Fee; price: number; onDone: () => void }) {
    const [paying, setPaying] = useState(false);
    const free = new Date(fee.freeUntil) > new Date();
    const app = inStoreApp();
    const checking = fee.bills.filter(b => b.status === 'sent');
    const refused = fee.bills.find(b => b.status === 'refused');
    const until = format(new Date(fee.freeUntil), 'd MMMM yyyy');
    return (
        <Card title="Your HealthWise fee" side={<span className={`w-chip ${free ? 'ok' : fee.paused ? 'red' : fee.owed || checking.length ? 'warn' : 'ok'}`}>{free ? 'Free now' : fee.paused ? 'Overdue' : fee.owed ? 'To pay' : checking.length ? 'Being checked' : 'Paid'}</span>}>
            {free && <><div className="c-strong">Free until {until}</div><p className="w-text">Then {lkr(price)} a month for each client.</p></>}
            {fee.owed > 0 && <div className="f-total"><b>{lkr(fee.owed)}</b>{fee.payBy && fee.canPay && <span className="w-sub">Pay by {shortDay(fee.payBy)}</span>}</div>}
            {refused && <Problem text={`We couldn't find your last payment${refused.reason ? `: ${refused.reason}` : '.'}`} />}
            {fee.paused && <p className="w-text">You can't add clients or send plans until it's paid. Everything else still works.</p>}
            <div className="c-price" style={{ margin: '14px 0 0' }}>{plural(fee.clients, 'client')} × {lkr(price)} = <b>{lkr(fee.clients * price)}</b> a month</div>
            {fee.bills.slice(0, 6).map(b => <div key={b.id} className="w-line f-bill"><div className="w-grow"><div className="c-strong">From {shortDay(b.from)}</div><div className="w-sub">{plural(b.clients, 'client')}</div></div><b className="f-num">{lkr(b.amount)}</b><span className={`w-chip ${b.status === 'paid' ? 'ok' : 'warn'}`}>{b.status === 'paid' ? 'Paid' : b.status === 'sent' ? 'Being checked' : 'To pay'}</span></div>)}
            {fee.owed > 0 && !app && (fee.canPay ? <button className="w-btn primary" style={{ width: '100%', marginTop: 14 }} onClick={() => setPaying(true)}>Pay {lkr(fee.owed)}</button> : <p className="w-sub" style={{ marginTop: 12 }}>You can't pay this yet. Nothing is late until you can.</p>)}
            {fee.owed > 0 && app && <p className="w-sub" style={{ marginTop: 12 }}>This can't be paid in the app.</p>}
            {paying && fee.payee && <FeeSheet fee={fee} payee={fee.payee} onClose={() => setPaying(false)} onDone={() => { setPaying(false); onDone(); }} />}
        </Card>
    );
}

function FeeSheet({ fee, payee, onClose, onDone }: { fee: Fee; payee: Payee; onClose: () => void; onDone: () => void }) {
    const [method, setMethod] = useState<'qr' | 'bank'>(payee.qr ? 'qr' : 'bank');
    const [slip, setSlip] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const send = async () => {
        setBusy(true); setProblem('');
        try { await api.coaching.payFee(slip!); onDone(); } catch (e: any) { setProblem(e.message); setBusy(false); }
    };
    return (
        <Sheet title={`Pay ${lkr(fee.owed)}`} sub="Your HealthWise fee, paid to Pickiti" onClose={onClose} onSubmit={send} foot={<button className="w-btn primary grow" disabled={!slip || busy}><Check size={16} /> {busy ? 'Sending…' : "I've paid"}</button>}>
            {payee.qr && payee.account && <Seg className="f-seg" label="How to pay" value={method} onChange={setMethod} options={[{ id: 'qr', label: 'LankaQR' }, { id: 'bank', label: 'Bank transfer' }]} />}
            {method === 'qr' ? <QrDetails payee={payee} amount={fee.owed} /> : <BankDetails payee={payee} amount={fee.owed} />}
            <div style={{ marginTop: 16 }}><PicturePicker value={slip} onChange={setSlip} title="Add your payment slip" sub="A screenshot is fine" /></div>
            <Problem text={problem} />
        </Sheet>
    );
}

// ─── THE PAGE ────────────────────────────────────────────────────────────────

export default function Payments({ price, trainerName, onOpenClient, onChanged }: { price: number; trainerName: string; onOpenClient: (id: string) => void; onChanged: () => void }) {
    const [month, setMonth] = useState(iso(new Date()).slice(0, 7));
    const [data, setData] = useState<Data | null>(null);
    const [problem, setProblem] = useState('');
    const [at, setAt] = useState(0);
    const [marking, setMarking] = useState<Row | 'choose' | null>(null);
    const [open, setOpen] = useState<Row | null>(null);
    const [receipt, setReceipt] = useState<{ row: Row; p: Payment } | null>(null);
    const [editing, setEditing] = useState(false);

    const load = useCallback(() => api.coaching.payments(month).then((d: Data) => { setData(d); setProblem(''); }).catch((e: any) => setProblem(e.message)), [month]);
    useEffect(() => { load(); }, [load]);
    const done = () => { setMarking(null); setOpen(null); load(); onChanged(); };
    const move = (n: number) => { setAt(0); setMonth(format(addMonths(parseISO(`${month}-01`), n), 'yyyy-MM')); };

    const rows = data?.rows ?? [];
    const today = data?.today ?? iso(new Date());
    const latest = iso(addDays(parseISO(today), 10)).slice(0, 7);
    const toCheck = rows.flatMap(row => row.payments.filter(p => p.status === 'sent').map(p => ({ row, p })));
    const owing = rows.filter(r => r.active && r.open > 0);
    const late = owing.filter(r => r.dueDate < today).length;
    const here = rows.filter(r => r.month === month);
    const sum = (list: Row[], key: 'received' | 'sent' | 'open' | 'amount') => list.reduce((n, r) => n + r[key], 0);
    const paid = here.filter(r => r.amount && !r.left).length;
    const markable = owing.filter(r => !r.sent);
    const show = (row: Row) => { setAt(Math.max(0, toCheck.findIndex(x => x.row.id === row.id))); requestAnimationFrame(() => document.querySelector('.f-check')?.scrollIntoView({ block: 'center', behavior: 'smooth' })); };

    return (
        <div className="w-page">
            <PageHead title="Payments" sub="What your clients pay you. The money goes straight to your bank.">
                <div className="f-month"><button className="w-iconbtn plain" aria-label="Previous month" onClick={() => move(-1)}><ChevronLeft size={19} /></button><b>{monthName(month)}</b><button className="w-iconbtn plain" aria-label="Next month" disabled={month >= latest} onClick={() => move(1)}><ChevronRight size={19} /></button></div>
                <button className="w-btn primary" disabled={!data} onClick={() => setMarking('choose')}><HandCoins size={17} /> Mark a payment</button>
            </PageHead>
            {!data && !problem && <div className="loading-full" style={{ minHeight: 240 }}><div className="spinner" /></div>}
            {problem && <Card><Empty icon={TriangleAlert} title="Couldn't load payments" text={problem}><button className="w-btn" onClick={load}>Try again</button></Empty></Card>}
            {data && !problem && (
                <>
                    <div className="w-stats c-three f-stats">
                        <Stat label="Received" icon={Banknote} tone="green" value={sum(here, 'received').toLocaleString()} unit="LKR" note={paid ? `${plural(paid, 'client')} paid` : 'Nothing yet'} />
                        <Stat label="To check" icon={FileSearch} tone="amber" value={sum(rows, 'sent').toLocaleString()} unit="LKR" note={toCheck.length ? `${plural(toCheck.length, 'payment')} sent by clients` : 'Nothing waiting'} />
                        <Stat label="Still to come" icon={Clock} tone="red" value={sum(owing, 'open').toLocaleString()} unit="LKR" note={[late && `${late} overdue`, owing.length - late && `${owing.length - late} not due yet`].filter(Boolean).join(', ') || 'All paid'} />
                    </div>
                    <div className="f-grid">
                        {toCheck.length > 0 && <CheckCard key={toCheck[Math.min(at, toCheck.length - 1)].p.id} list={toCheck} at={Math.min(at, toCheck.length - 1)} onAt={setAt} onDone={done} />}
                        <div className="w-col f-main">
                            <Card title={monthName(month)} sub={here.length ? `${lkr(sum(here, 'amount'))} in all` : undefined}>
                                {!rows.length && <Empty icon={Banknote} title="No payments here" text={data.noFee.length ? 'Set a monthly fee for a client and it shows up here.' : 'Clients with a monthly fee show up here.'} />}
                                {rows.length > 0 && <div className="f-row f-head"><span>Client</span><span>LKR</span><span>Status</span><span>Details</span><span /></div>}
                                {rows.map(r => {
                                    const s = statusOf(r, today);
                                    const last = [...r.payments].reverse().find(p => p.status === 'received');
                                    return (
                                        <div key={r.id} className="f-row">
                                            <button className="c-open" onClick={() => setOpen(r)}><Face name={r.clientName} size={40} /><span className="c-strong">{r.clientName}</span></button>
                                            <b className="f-num">{r.amount.toLocaleString()}</b>
                                            <span className="f-state"><span className={`w-chip ${s.tone}`}>{s.label}</span></span>
                                            <span className="w-sub f-what">{details(r, today, month)}</span>
                                            <span className="f-act">{r.sent ? <button className="w-btn" onClick={() => show(r)}>Check</button> : !r.left && last ? <button className="w-btn" onClick={() => setReceipt({ row: r, p: last })}>Receipt</button> : r.active && r.open ? <button className="w-btn" onClick={() => setMarking(r)}>Mark paid</button> : null}</span>
                                        </div>
                                    );
                                })}
                            </Card>
                            {data.noFee.length > 0 && <Card title="No monthly fee" sub="Add one with Edit on their page, if they pay you">{data.noFee.map(c => <div key={c.id} className="w-line"><Face name={c.name} size={40} /><div className="w-grow c-strong">{c.name}</div><button className="w-btn" onClick={() => onOpenClient(c.id)}>Open</button></div>)}</Card>}
                        </div>
                        <div className="w-col f-side">
                            <Card title="Where clients pay you" side={canReceive(data.payee) && <button className="w-link" onClick={() => setEditing(true)}>Change</button>}>
                                {canReceive(data.payee) ? (
                                    <div className="f-mine">{data.payee.qr && <img src={data.payee.qr} alt="Your LankaQR" />}<div className="w-grow"><div className="c-strong">{data.payee.name ?? 'LankaQR'}</div>{data.payee.account && <div className="w-sub">{data.payee.bank}<br />{data.payee.account}</div>}<div className="w-sub">Only your clients see this.</div></div></div>
                                ) : <Empty icon={QrCode} title="Add your bank or LankaQR" text="Clients can then pay you from HealthWise and send the slip."><button className="w-btn primary" onClick={() => setEditing(true)}>Add it</button></Empty>}
                            </Card>
                            <FeeCard fee={data.fee} price={price} onDone={done} />
                        </div>
                    </div>
                </>
            )}
            {data && marking && <MarkSheet key={marking === 'choose' ? 'choose' : marking.id} row={marking === 'choose' ? null : marking} rows={markable} today={today} onPick={r => setMarking(r ?? 'choose')} onClose={() => setMarking(null)} onDone={done} />}
            {data && open && <MonthSheet row={open} data={data} onClose={() => setOpen(null)} onDone={done} onClient={() => onOpenClient(open.clientId)} onMark={() => { setMarking(open); setOpen(null); }} />}
            {data && editing && <PayeeSheet payee={data.payee} sub="Only your clients see this. Add a LankaQR, a bank account or both." save={api.coaching.savePayee} onClose={() => setEditing(false)} onDone={() => { setEditing(false); load(); }} />}
            {receipt && <Receipt payment={receipt.p} month={receipt.row.month} from={receipt.row.clientName} to={trainerName} onClose={() => setReceipt(null)} />}
        </div>
    );
}

/** On Today: money that needs the trainer. */
export function PayBanner({ toCheck, feeOwed, onOpen }: { toCheck: number; feeOwed: number; onOpen: () => void }) {
    if (!toCheck && !feeOwed) return null;
    return (
        <button className="c-banner" style={{ marginBottom: 18 }} onClick={onOpen}><span className="w-tile amber" style={{ width: 42, height: 42 }}><Banknote size={20} /></span>
            <span className="w-grow"><span className="c-strong">{toCheck ? `${plural(toCheck, 'payment')} to check` : `HealthWise fee: ${lkr(feeOwed)}`}</span><span className="w-sub" style={{ display: 'block' }}>{toCheck ? 'Your clients say they paid' : 'See it in Payments'}</span></span><ChevronRight size={18} /></button>
    );
}
