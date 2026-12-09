import { getBaseUrl } from './api';

/**
 * SysWise opens HealthWise with ?launch_code=<one-time code> instead of a token.
 * The server redeems it with SysWise and hands back the real tokens in the body.
 */
export type Redeemed = { token: string; syswiseToken: string; user: { id: number; name: string; email: string; phone?: string } };

export const launchCodeFromUrl = (): string | null => new URLSearchParams(window.location.search).get('launch_code');

/** Drop launch_code from the address bar, keeping everything else. */
export function stripLaunchCode(): void {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('launch_code')) return;
    url.searchParams.delete('launch_code');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
}

// A code works once: dev StrictMode runs the boot effect twice, so share the one request.
let pending: { code: string; result: Promise<Redeemed> } | null = null;

export function redeemLaunchCode(code: string): Promise<Redeemed> {
    if (pending?.code === code) return pending.result;
    // Plain fetch, not api.ts: its 401 handling would bounce to sign-in and could loop.
    const result = fetch(`${getBaseUrl()}/auth/syswise/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
    }).then(async res => {
        const data = await res.json().catch(() => null);
        if (!res.ok || typeof data?.token !== 'string' || typeof data?.syswiseToken !== 'string' || !data.user) {
            throw new Error(data?.error || 'Sign-in failed. Please open HealthWise from SysWise again.');
        }
        return data as Redeemed;
    }, () => { throw new Error('Could not reach HealthWise. Check your connection and try again.'); });
    pending = { code, result };
    return result;
}
