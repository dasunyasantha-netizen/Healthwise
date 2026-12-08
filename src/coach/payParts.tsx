import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { differenceInCalendarDays, format, isSameYear, parseISO } from 'date-fns';
import { Check, Copy, Download, ImagePlus, Landmark, QrCode, Share2, Trash2 } from 'lucide-react';
import { notifyDialog } from '../components/ConfirmDialog';
import { Empty } from '../wide/ui';
import { Field, lkr, Problem, Sheet } from './parts';

// ─── TYPES ───────────────────────────────────────────────────────────────────

export type Method = 'qr' | 'bank' | 'cash';
export interface Payee { bank: string | null; name: string | null; account: string | null; branch: string | null; qr: string | null }
export interface Payment { id: string; amount: number; method: Method; status: 'sent' | 'received' | 'refused'; paidOn: string; reason: string | null; hasSlip: boolean; byTrainer: boolean; at: string }
/** One month a client owes. left: not received yet. open: also not waiting to be checked. */
export interface Month { id: string; month: string; amount: number; dueDate: string; received: number; sent: number; left: number; open: number; payments: Payment[] }

export const METHOD: Record<Method, string> = { qr: 'LankaQR', bank: 'Bank transfer', cash: 'Cash' };
export const canReceive = (p: Payee | null) => Boolean(p && (p.qr || p.account));

/** The store app can't offer its own fees for sale, so paying Pickiti happens on the website. */
export const inStoreApp = () => /PickitiApp\//.test(navigator.userAgent) || Boolean((window as any).Capacitor?.isNativePlatform?.()) || document.referrer.startsWith('android-app://');

export const monthName = (m: string) => { const d = parseISO(`${m}-01`); return format(d, isSameYear(d, new Date()) ? 'MMMM' : 'MMMM yyyy'); };
export const shortDay = (d: string) => format(parseISO(d), 'd MMM');

export function dueText(due: string, today: string): string {
    const days = differenceInCalendarDays(parseISO(due), parseISO(today));
    return days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : days < 0 ? `Was due ${shortDay(due)}` : `Due ${shortDay(due)}`;
}

export function statusOf(m: Month, today: string): { label: string; tone: string } {
    if (!m.amount) return { label: 'Not charged', tone: '' };
    if (!m.left) return { label: 'Paid', tone: 'ok' };
    if (m.sent) return { label: 'To check', tone: 'warn' };
    if (m.dueDate < today) return { label: 'Overdue', tone: 'red' };
    return { label: m.received ? 'Part paid' : m.dueDate === today ? 'Unpaid' : 'Not due yet', tone: '' };
}

// ─── PICTURES ────────────────────────────────────────────────────────────────

/** Makes a photo small enough to send. Redrawing it also drops hidden details such as the location. */
async function shrink(file: File, side: number): Promise<string> {
    const url = URL.createObjectURL(file);
    try {
        const img = new Image();
        img.src = url;
        await img.decode();
        for (let max = side; ; max = Math.round(max * 0.75)) {
            const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
            const ctx = canvas.getContext('2d')!;
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const out = canvas.toDataURL('image/jpeg', 0.85);
            if (out.length < 1_500_000 || max < 500) return out;
        }
    } finally { URL.revokeObjectURL(url); }
}

export function PicturePicker({ value, onChange, title, sub, side = 1500 }: { value: string | null; onChange: (v: string | null) => void; title: string; sub: string; side?: number }) {
    const [problem, setProblem] = useState('');
    const choose = async (file?: File) => {
        if (!file) return;
        setProblem('');
        try { onChange(await shrink(file, side)); } catch { setProblem("That file couldn't be opened. Choose a photo or a screenshot."); }
    };
    return (
        <div>
            <div className={`f-drop${value ? ' has' : ''}`}>
                <label>
                    <input type="file" accept="image/*" className="c-sr" onChange={e => { choose(e.target.files?.[0]); e.target.value = ''; }} />
                    {value ? <img src={value} alt="" /> : <span className="w-tile gold" style={{ width: 42, height: 42 }}><ImagePlus size={20} /></span>}
                    <span className="w-grow"><span className="c-strong">{value ? 'Picture added' : title}</span><span className="w-sub" style={{ display: 'block' }}>{value ? 'Tap to choose another' : sub}</span></span>
                </label>
                {value && <button type="button" className="w-iconbtn plain" aria-label="Remove the picture" onClick={() => onChange(null)}><Trash2 size={17} /></button>}
            </div>
            <Problem text={problem} />
        </div>
    );
}

/** A slip, loaded only when someone looks at it. Tap to see it full size. */
export function Slip({ id, load }: { id: string; load: (id: string) => Promise<{ image: string }> }) {
    const [image, setImage] = useState('');
    const [problem, setProblem] = useState('');
    const [big, setBig] = useState(false);
    useEffect(() => {
        let live = true;
        setImage(''); setProblem('');
        load(id).then(r => { if (live) setImage(r.image); }).catch(e => { if (live) setProblem(e.message); });
        return () => { live = false; };
    }, [id]);
    if (problem) return <p className="f-slip w-sub">{problem}</p>;
    if (!image) return <div className="f-slip"><div className="spinner" /></div>;
    return (
        <>
            <button type="button" className="f-slip" aria-label="See the slip full size" onClick={() => setBig(true)}><img src={image} alt="Payment slip" /></button>
            {big && createPortal(<Sheet title="Payment slip" onClose={() => setBig(false)}><img src={image} alt="Payment slip" className="f-big" /></Sheet>, document.body)}
        </>
    );
}

// ─── HOW TO PAY ──────────────────────────────────────────────────────────────

export async function copyText(text: string): Promise<boolean> {
    try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

async function saveQr(image: string, name: string) {
    const file = new File([await (await fetch(image)).blob()], `${name.replace(/[^\w]+/g, '-')}-LankaQR.jpg`, { type: 'image/jpeg' });
    if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
        try { await navigator.share({ files: [file] }); } catch { /* they closed it */ }
        return;
    }
    if (inStoreApp()) return notifyDialog({ title: 'Take a screenshot', message: 'Then choose Scan QR in your bank app and pick the screenshot.', icon: <QrCode size={22} /> });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export function QrDetails({ payee, amount }: { payee: Payee; amount: number }) {
    return (
        <div className="f-qr">
            <img src={payee.qr!} alt={`LankaQR for ${payee.name ?? 'this payment'}`} />
            <div className="c-strong">{[payee.name, lkr(amount)].filter(Boolean).join(', ')}</div>
            <button type="button" className="w-btn" onClick={() => saveQr(payee.qr!, payee.name ?? 'payment')}><Download size={16} /> Save QR</button>
            <p className="w-sub">Or take a screenshot. Open your bank app, choose Scan QR and pick the picture.</p>
        </div>
    );
}

export function BankDetails({ payee, amount }: { payee: Payee; amount: number }) {
    const [copied, setCopied] = useState('');
    const row = (label: string, value: string | null, copy?: string) => value && (
        <div className="w-line">
            <div className="w-grow"><div className="w-sub" style={{ margin: 0 }}>{label}</div><div className="c-strong">{value}</div></div>
            {copy && <button type="button" className="w-btn" aria-label={`Copy ${label.toLowerCase()}`} onClick={async () => { if (await copyText(copy)) { setCopied(label); setTimeout(() => setCopied(''), 1800); } }}>{copied === label ? <><Check size={15} /> Copied</> : <><Copy size={15} /> Copy</>}</button>}
        </div>
    );
    return <div className="f-bank">{row('Bank', [payee.bank, payee.branch].filter(Boolean).join(', '))}{row('Account name', payee.name)}{row('Account number', payee.account, payee.account?.replace(/\D/g, ''))}{row('Amount', lkr(amount), String(amount))}</div>;
}

/** Bank details and LankaQR of whoever gets the money. */
export function PayeeSheet({ payee, sub, save, onClose, onDone }: { payee: Payee; sub: string; save: (data: unknown) => Promise<unknown>; onClose: () => void; onDone: () => void }) {
    const [v, setV] = useState({ bank: payee.bank ?? '', name: payee.name ?? '', account: payee.account ?? '', branch: payee.branch ?? '' });
    const [qr, setQr] = useState(payee.qr);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const set = (key: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [key]: e.target.value });
    const send = async () => {
        setBusy(true); setProblem('');
        try { await save({ ...v, ...(qr === payee.qr ? {} : { qr }) }); onDone(); } catch (e: any) { setProblem(e.message); setBusy(false); }
    };
    return (
        <Sheet title="Where to pay you" sub={sub} onClose={onClose} onSubmit={send} foot={<button className="w-btn primary grow" disabled={busy}><Check size={16} /> {busy ? 'Saving…' : 'Save'}</button>}>
            <div style={{ marginBottom: 16 }}><PicturePicker value={qr} onChange={setQr} side={1100} title="Add your LankaQR" sub="A screenshot from your bank app" /></div>
            <Field label="Account name"><input className="input" value={v.name} maxLength={80} autoComplete="off" onChange={set('name')} /></Field>
            <Field label="Account number"><input className="input" value={v.account} maxLength={30} inputMode="numeric" autoComplete="off" onChange={set('account')} /></Field>
            <div className="c-pair">
                <Field label="Bank"><input className="input" value={v.bank} maxLength={60} placeholder="Commercial Bank" onChange={set('bank')} /></Field>
                <Field label="Branch" hint="(optional)"><input className="input" value={v.branch} maxLength={60} placeholder="Colombo 7" onChange={set('branch')} /></Field>
            </div>
            <Problem text={problem} />
        </Sheet>
    );
}

export const NoPayee = ({ text, children }: { text: string; children?: ReactNode }) => <Empty icon={Landmark} title="No bank details yet" text={text}>{children}</Empty>;

// ─── RECEIPT ─────────────────────────────────────────────────────────────────

export function Receipt({ payment: p, month, from, to, onClose, children }: { payment: Payment; month: string; from: string; to: string; onClose: () => void; children?: ReactNode }) {
    const lines: [string, string][] = [['For', `${format(parseISO(`${month}-01`), 'MMMM yyyy')} training`], ['From', from], ['To', to], ['Paid by', METHOD[p.method]], ['Paid on', format(parseISO(p.paidOn), 'd MMMM yyyy')], ['Receipt', p.id.slice(0, 8).toUpperCase()]];
    const share = async () => {
        const text = [`Receipt: ${lkr(p.amount)}`, ...lines.map(([a, b]) => `${a}: ${b}`)].join('\n');
        if (navigator.share) { try { await navigator.share({ text }); } catch { /* they closed it */ } return; }
        if (await copyText(text)) notifyDialog({ title: 'Receipt copied', message: 'Paste it anywhere you like.' });
    };
    return (
        <Sheet title="Receipt" onClose={onClose} foot={<>{children}<button type="button" className="w-btn primary grow" onClick={share}><Share2 size={16} /> Share</button></>}>
            <div className="f-receipt"><span><Check size={22} strokeWidth={3} /></span><b>{lkr(p.amount)}</b><small>Received</small></div>
            {lines.map(([a, b]) => <div key={a} className="w-line"><div className="w-grow w-sub" style={{ margin: 0 }}>{a}</div><div className="c-strong" style={{ textAlign: 'right' }}>{b}</div></div>)}
        </Sheet>
    );
}
