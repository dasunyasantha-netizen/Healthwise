import { useState } from 'react';
import { CirclePlay, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { confirmDialog, notifyDialog } from '../components/ConfirmDialog';
import { Card, Empty, PageHead, plural, Seg, Video } from '../wide/ui';
import { Field, Problem, Sheet } from './parts';
import { TrainerVideo, VIDEO, VideoKind, youtubeUrl } from './planParts';
import { Loading, useLibrary } from './Plans';

const KINDS = (Object.keys(VIDEO) as VideoKind[]).map(id => ({ id, label: VIDEO[id].label }));

function EditVideo({ video, onClose, onDone }: { video: TrainerVideo; onClose: () => void; onDone: () => void }) {
    const [v, setV] = useState({ title: video.title, kind: video.kind, minutes: video.minutes ? String(video.minutes) : '', note: video.note ?? '' });
    const [problem, setProblem] = useState('');
    const save = () => api.coaching.updateVideo(video.id, { ...v, minutes: v.minutes || null }).then(onDone).catch(e => setProblem(e.message));
    const remove = async () => {
        if (!await confirmDialog({ title: 'Remove this video?', message: 'It stays on YouTube.', confirmLabel: 'Remove', tone: 'danger' })) return;
        try { await api.coaching.deleteVideo(video.id); onDone(); } catch (e: any) { onClose(); notifyDialog({ title: "Can't remove it yet", message: e.message }); }
    };
    return (
        <Sheet title="Edit video" onClose={onClose} onSubmit={save} foot={<><button type="button" className="w-btn c-quiet" onClick={remove}><Trash2 size={16} /> Remove</button><button className="w-btn primary grow">Save</button></>}>
            <Field label="Name"><input className="input" value={v.title} maxLength={120} onChange={e => setV({ ...v, title: e.target.value })} /></Field>
            <div className="c-field"><span>Use it for</span><Seg className="v-kinds" label="Use it for" value={v.kind} onChange={kind => setV({ ...v, kind })} options={KINDS} /></div>
            <Field label="Minutes" hint="(optional)"><input className="input" type="number" inputMode="numeric" min={1} max={600} value={v.minutes} onChange={e => setV({ ...v, minutes: e.target.value })} /></Field>
            <Field label="Tell your clients" hint="(optional)"><textarea className="input" rows={2} maxLength={300} value={v.note} placeholder="Lie down, dim the lights and turn the sound low." onChange={e => setV({ ...v, note: e.target.value })} /></Field>
            <Problem text={problem} />
        </Sheet>
    );
}

export default function Videos() {
    const { lib, problem, load } = useLibrary();
    const [url, setUrl] = useState('');
    const [kind, setKind] = useState<VideoKind>('workout');
    const [only, setOnly] = useState<'all' | VideoKind>('all');
    const [editing, setEditing] = useState<TrainerVideo | null>(null);
    const [busy, setBusy] = useState(false);
    const [wrong, setWrong] = useState('');

    const add = async () => {
        setBusy(true); setWrong('');
        try { const v = await api.coaching.addVideo({ url, kind }); setUrl(''); setOnly('all'); await load(); setEditing(v); } catch (e: any) { setWrong(e.message); }
        setBusy(false);
    };
    const count = (k: VideoKind) => lib?.videos.filter(v => v.kind === k).length ?? 0;
    const shown = lib?.videos.filter(v => only === 'all' || v.kind === only) ?? [];
    return (
        <div className="w-page">
            <PageHead title="Videos" sub="Your YouTube videos, played inside HealthWise." />
            <Card className="v-add">
                <form onSubmit={e => { e.preventDefault(); add(); }}>
                    <Field label="Paste a YouTube link"><input className="input" type="url" inputMode="url" value={url} placeholder="https://youtu.be/…" onChange={e => setUrl(e.target.value)} /></Field>
                    <div className="c-field"><span>Use it for</span><Seg className="v-kinds" label="Use it for" value={kind} onChange={setKind} options={KINDS} /></div>
                    <button className="w-btn primary" disabled={busy || !url.trim()}><Plus size={17} /> {busy ? 'Checking…' : 'Add video'}</button>
                </form>
                <Problem text={wrong} />
                <p className="w-sub">Upload to your own YouTube channel first. Public and Unlisted videos work. Private ones don't.</p>
            </Card>
            {!lib && <div style={{ marginTop: 18 }}><Loading problem={problem} retry={load} /></div>}
            {lib && !lib.videos.length && <Card className="v-none"><Empty icon={CirclePlay} title="No videos yet" text="Add a workout, a stretch or a meditation, then put it in a client's plan." /></Card>}
            {lib && lib.videos.length > 0 && <>
                <div className="c-tools" style={{ marginTop: 18 }}><div className="c-scroll"><Seg label="Show" value={only} onChange={setOnly} options={[{ id: 'all', label: `All ${lib.videos.length}` }, ...KINDS.filter(k => count(k.id)).map(k => ({ id: k.id, label: `${k.label} ${count(k.id)}` }))]} /></div></div>
                <div className="p-grid v-grid">{shown.map(v => (
                    <Card key={v.id} className="v-card">
                        <Video url={youtubeUrl(v.youtubeId)} title={v.title} />
                        <div className="v-foot"><div className="w-grow"><div className="w-name">{v.title}</div><div className="w-sub">{[VIDEO[v.kind].label, v.minutes && `${v.minutes} min`, v.clients > 0 && plural(v.clients, 'client')].filter(Boolean).join(', ')}</div></div>
                            <button className="w-iconbtn" aria-label={`Edit ${v.title}`} onClick={() => setEditing(v)}><Pencil size={16} /></button></div>
                    </Card>))}</div>
            </>}
            {editing && <EditVideo video={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); load(); }} />}
        </div>
    );
}
