// SysWise Support Access, inside HealthWise: a Pickiti superuser confirms with a reason and
// their passkey, then HealthWise opens as the chosen person for 15 minutes. SysWise decides
// everything; the app's server checks the session on every request.

const OWN_KEY = 'healthwise_own_session';   // the superuser's own sign-in, put back at the end
const TOKEN_KEY = 'healthwise_token';
const USER_KEY = 'healthwise_user';

const local = () => ['localhost', '127.0.0.1'].includes(window.location.hostname);
const syswise = () => (local() ? 'http://localhost:8000' : '');

export function claims(token = localStorage.getItem(TOKEN_KEY)): any {
    try {
        const part = token!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part), c => c.charCodeAt(0))));
    } catch { return null; }
}

// ─── SYSWISE CALLS ───────────────────────────────────────────────────────────

async function renew(): Promise<string | null> {
    const refresh = localStorage.getItem('syswise_refresh');
    if (!refresh) return null;
    const res = await fetch(`${syswise()}/api/auth/token/refresh/`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh }) });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.access) localStorage.setItem('syswise_token', data.access);
    if (data.refresh) localStorage.setItem('syswise_refresh', data.refresh);
    return data.access || null;
}

async function call(path: string, body: unknown): Promise<any> {
    const send = (token: string | null) => fetch(`${syswise()}${path}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token || ''}` }, body: JSON.stringify(body),
    });
    let res = await send(localStorage.getItem('syswise_token'));
    if (res.status === 401) { const token = await renew(); if (token) res = await send(token); }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error('Your Pickiti sign-in has ended. Open Pickiti, sign in, then try again.');
    if (!res.ok) throw new Error(data.error || data.detail || "Support access couldn't start.");
    return data;
}

// ─── PASSKEY ─────────────────────────────────────────────────────────────────

function decode(s: string): ArrayBuffer {
    const b = s.replace(/-/g, '+').replace(/_/g, '/');
    return Uint8Array.from(atob(b + '='.repeat((4 - (b.length % 4)) % 4)), c => c.charCodeAt(0)).buffer;
}
const encode = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function passkey(options: any): Promise<unknown> {
    const cap = (window as any).Capacitor;
    if (cap?.isNativePlatform?.() && cap.isPluginAvailable?.('PickitiPasskeys')) {
        // The Pickiti Android app: Android's own passkeys (the WebView's are unreliable)
        const used = JSON.parse((await cap.Plugins.PickitiPasskeys.get({ request: JSON.stringify(options) })).response);
        const { clientDataJSON, authenticatorData, signature, userHandle } = used.response;
        return { id: used.id, rawId: used.rawId, type: used.type || 'public-key', response: { clientDataJSON, authenticatorData, signature, userHandle: userHandle || null } };
    }
    if (!window.PublicKeyCredential || !navigator.credentials) throw new Error("Passkeys don't work in this browser.");
    const cred = await navigator.credentials.get({ publicKey: {
        ...options, challenge: decode(options.challenge), allowCredentials: (options.allowCredentials || []).map((c: any) => ({ ...c, id: decode(c.id) })),
    } }) as PublicKeyCredential | null;
    if (!cred) throw new Error('No passkey was chosen.');
    const r = cred.response as AuthenticatorAssertionResponse;
    return { id: cred.id, rawId: encode(cred.rawId), type: cred.type, response: {
        clientDataJSON: encode(r.clientDataJSON), authenticatorData: encode(r.authenticatorData), signature: encode(r.signature), userHandle: r.userHandle ? encode(r.userHandle) : null,
    } };
}

// ─── START AND END ───────────────────────────────────────────────────────────

// The whole page, also when this runs inside the phone or tablet frame
const home = () => { (window.top ?? window).location.href = (import.meta as any).env.BASE_URL; };

export async function startSupport(userId: number, reason: string, allowChanges: boolean, apiBase: string): Promise<void> {
    const started = await call('/api/support/access/', { app: 'healthwise', targetUserId: userId, reason, allowChanges });
    const confirmed = await call(`/api/support/access/${started.id}/confirm/`, { credential: await passkey(started.options) });
    const res = await fetch(`${apiBase}/auth/sso-login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: localStorage.getItem('syswise_token'), previewUserId: userId, supportToken: confirmed.supportToken }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.token) throw new Error(data.error || "HealthWise couldn't open that account.");
    localStorage.setItem(OWN_KEY, JSON.stringify({ token: localStorage.getItem(TOKEN_KEY), user: localStorage.getItem(USER_KEY) }));
    localStorage.setItem(TOKEN_KEY, data.token);
    localStorage.setItem(USER_KEY, JSON.stringify(data.user));
    home();
}

/** Back to the superuser's own HealthWise. False when there is nothing to go back to. */
export function leaveSupport(): boolean {
    let own: { token?: string; user?: string } = {};
    try { own = JSON.parse(localStorage.getItem(OWN_KEY) || '{}'); } catch { /* treated as none */ }
    localStorage.removeItem(OWN_KEY);
    if (!claims()?.previewMode || !own.token || !own.user) return false;
    localStorage.setItem(TOKEN_KEY, own.token);
    localStorage.setItem(USER_KEY, own.user);
    home();
    return true;
}

export async function endSupport(): Promise<boolean> {
    const supportToken = claims()?.support?.token;
    // If this call is lost, the session still ends by itself at 15 minutes
    await fetch(`${syswise()}/api/support/access/token/end/`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ supportToken, app: 'healthwise' }) }).catch(() => {});
    return leaveSupport();
}
