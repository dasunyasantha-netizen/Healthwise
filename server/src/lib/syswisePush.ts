import type { AuthRequest } from '../middleware/authMiddleware';

const syswiseApi = () => (process.env.SYSWISE_API_URL || 'http://localhost:8000').replace(/\/$/, '');

/** Phone notifications need this app's SysWise service key. Without it nothing is sent. */
export const canPush = () => Boolean(process.env.SYSWISE_SERVICE_KEY);

/** Fire-and-forget: a notification that fails never affects what the person did. */
export function pushNotice(req: AuthRequest, userId: number, title: string, body: string, path = '/'): void {
    const me = req.user;
    if (!canPush() || !me || me.previewMode || userId === me.userId) return;
    fetch(`${syswiseApi()}/api/notifications/send/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Service-Key': process.env.SYSWISE_SERVICE_KEY as string, 'X-Acting-User': String(me.userId) },
        body: JSON.stringify({ users: [userId], title, body, url: `/healthwise${path}` }),
        signal: AbortSignal.timeout(15000),
    }).catch(err => console.warn('pushNotice failed', err?.message));
}
