import { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import { ArrowLeft, Banknote, Check, FileSearch, QrCode, TriangleAlert, Users } from 'lucide-react';
import { api } from '../services/api';
import { notifyDialog } from '../components/ConfirmDialog';
import { Card, Empty, PageHead, plural, Stat } from '../wide/ui';
import { ago, Face, Field, lkr, lower, Sheet } from './parts';
import { Payee, PayeeSheet, shortDay, Slip } from './payParts';

interface Bill { id: string; trainerName: string; from: string; clients: number; amount: number; paidAt: string | null }
interface ToCheck { slipId: string; trainerName: string; amount: number; sentAt: string; months: string[] }
interface Data { payee: Payee; canPay: boolean; toCheck: ToCheck[]; owed: Bill[]; paid: Bill[]; trainers: number; free: number; clients: number }

/** For Pickiti superusers: what trainers pay for HealthWise, and where they pay it. */
export default function FeesPage({ onBack }: { onBack: () => void }) {
    const [data, setData] = useState<Data | null>(null);
    const [problem, setProblem] = useState('');
    const [editing, setEditing] = useState(false);
    const [refusing, setRefusing] = useState<ToCheck | null>(null);
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const load = useCallback(() => { setProblem(''); api.support.fees().then(setData).catch((e: any) => setProblem(e.message)); }, []);
    useEffect(load, [load]);
    const answer = async (x: ToCheck, paid: boolean) => {
        setBusy(true);
        try { await api.support.answerFee(x.slipId, { paid, reason }); } catch (e: any) { await notifyDialog({ title: "Couldn't do that", message: e.message }); }
        setBusy(false); setRefusing(null); setReason(''); load();
    };
    const sum = (list: { amount: number }[]) => list.reduce((n, x) => n + x.amount, 0);
    const line = (b: Bill) => <div key={b.id} className="w-line"><Face name={b.trainerName} size={40} /><div className="w-grow"><div className="c-strong">{b.trainerName}</div><div className="w-sub">{plural(b.clients, 'client')}, month from {shortDay(b.from)}{b.paidAt && `. Paid ${format(new Date(b.paidAt), 'd MMM')}`}</div></div><b className="f-num">{lkr(b.amount)}</b></div>;
    return (
        <div className="w-page">
            <button className="w-link c-back" onClick={onBack}><ArrowLeft size={17} /> Back</button>
            <PageHead title="Trainer fees" sub="What trainers pay Pickiti for HealthWise" />
            {!data && !problem && <div className="loading-full" style={{ minHeight: 240 }}><div className="spinner" /></div>}
            {problem && <Card><Empty icon={TriangleAlert} title="Couldn't load the fees" text={problem}><button className="w-btn" onClick={load}>Try again</button></Empty></Card>}
            {data && !problem && (
                <>
                    <div className="w-stats c-three">
                        <Stat label="Trainers" icon={Users} tone="green" value={data.trainers} note={`${data.free} in their free months, ${plural(data.clients, 'client')} in all`} />
                        <Stat label="To check" icon={FileSearch} tone="amber" value={sum(data.toCheck).toLocaleString()} unit="LKR" note={data.toCheck.length ? plural(data.toCheck.length, 'slip') : 'Nothing waiting'} />
                        <Stat label="Not paid yet" icon={Banknote} tone="red" value={sum(data.owed).toLocaleString()} unit="LKR" note={data.owed.length ? plural(data.owed.length, 'bill') : 'Nothing owed'} />
                    </div>
                    <div className="w-grid c-client">
                        <div className="w-col">
                            {data.toCheck.map(x => (
                                <Card key={x.slipId} title={x.trainerName} sub={`${lkr(x.amount)} for ${plural(x.months.length, 'month')}, sent ${lower(ago(x.sentAt))}`}>
                                    <Slip id={x.slipId} load={api.support.feeSlip} />
                                    <div className="w-row-actions" style={{ marginTop: 14 }}><button className="w-btn primary grow" disabled={busy} onClick={() => answer(x, true)}><Check size={16} /> Received</button><button className="w-btn" disabled={busy} onClick={() => setRefusing(x)}>Not received</button></div>
                                </Card>
                            ))}
                            <Card title="Not paid yet">{data.owed.length ? data.owed.map(line) : <p className="w-text">Nothing owed right now.</p>}</Card>
                            <Card title="Paid">{data.paid.length ? data.paid.map(line) : <p className="w-text">Paid fees show up here.</p>}</Card>
                        </div>
                        <Card title="Where trainers pay" side={data.canPay && <button className="w-link" onClick={() => setEditing(true)}>Change</button>}>
                            {data.canPay ? <div className="f-mine">{data.payee.qr && <img src={data.payee.qr} alt="Pickiti's LankaQR" />}<div className="w-grow"><div className="c-strong">{data.payee.name ?? 'LankaQR'}</div>{data.payee.account && <div className="w-sub">{data.payee.bank}<br />{data.payee.account}</div>}</div></div>
                                : <Empty icon={QrCode} title="Add Pickiti's bank or LankaQR" text="Trainers can't pay the fee until you do, and nobody is paused for being late."><button className="w-btn primary" onClick={() => setEditing(true)}>Add it</button></Empty>}
                        </Card>
                    </div>
                </>
            )}
            {data && editing && <PayeeSheet payee={data.payee} sub="Trainers who owe a fee see this." save={api.support.savePayee} onClose={() => setEditing(false)} onDone={() => { setEditing(false); load(); }} />}
            {refusing && (
                <Sheet title={`Not received from ${refusing.trainerName}?`} sub="They are asked to check and send it again." onClose={() => setRefusing(null)} onSubmit={() => answer(refusing, false)} foot={<button className="w-btn primary grow" disabled={busy}>Not received</button>}>
                    <Field label="Reason" hint="(optional)"><input className="input" value={reason} maxLength={200} onChange={e => setReason(e.target.value)} /></Field>
                </Sheet>
            )}
        </div>
    );
}
