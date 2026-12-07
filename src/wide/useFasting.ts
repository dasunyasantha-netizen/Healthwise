import { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api';
import { FastingSession } from '../types';

export const FAST_HOURS = [12, 14, 16, 18, 20, 24];

export function useFasting() {
    const [active, setActive] = useState<FastingSession | null>(null);
    const [history, setHistory] = useState<FastingSession[]>([]);
    const [loaded, setLoaded] = useState(false);
    const [busy, setBusy] = useState(false);
    const [now, setNow] = useState(() => Date.now());

    const load = useCallback(async () => {
        try {
            const [a, h] = await Promise.all([api.fasting.active(), api.fasting.list()]);
            setActive(a);
            setHistory(h.filter((s: FastingSession) => s.status !== 'active'));
        } catch { /* keep what is on screen */ } finally { setLoaded(true); }
    }, []);
    useEffect(() => { load(); }, [load]);

    useEffect(() => {
        if (!active) return;
        setNow(Date.now());
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, [active]);

    const run = (work: () => Promise<unknown>) => async () => {
        if (busy) return;
        setBusy(true);
        try { await work(); await load(); } catch { /* the card stays as it was */ } finally { setBusy(false); }
    };

    const elapsed = active ? Math.max(0, now - new Date(active.startTime).getTime()) : 0;
    return {
        active, history, loaded, busy, elapsed,
        share: active ? Math.min(elapsed / (active.targetHours * 3600000), 1) : 0,
        start: (targetHours: number) => run(() => api.fasting.start({ targetHours }))(),
        end: run(() => api.fasting.end(active!.id)),
        cancel: run(() => api.fasting.cancel(active!.id)),
        remove: (id: string) => run(() => api.fasting.delete(id))(),
    };
}

export type Fasting = ReturnType<typeof useFasting>;
