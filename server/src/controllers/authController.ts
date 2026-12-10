import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../prisma';
import { SupportClaim, isSupportRefusal, verifySupportToken } from '../lib/supportAccess';
import { isIdentityRefusal, verifySyswiseIdentity } from '../lib/syswiseIdentity';

const SYSWISE_API = process.env.SYSWISE_API_URL || 'http://localhost:8000';

// Superuser "view as" support: verify the caller is a SysWise superuser and load the
// target user they want to preview. Both checks go through SysWise with the caller's
// own token, so a non-superuser can never obtain a preview session.
async function resolvePreviewTarget(ssoToken: string, previewUserId: unknown):
    Promise<{ target?: any; error?: { status: number; message: string } }> {
    const profileRes = await fetch(`${SYSWISE_API}/api/auth/profile/`, {
        headers: { Authorization: `Bearer ${ssoToken}` },
    });
    const profile: any = await profileRes.json().catch(() => null);
    if (!profileRes.ok || !profile?.is_superuser) {
        return { error: { status: 403, message: 'Only SysWise superusers can preview another account' } };
    }

    const targetId = parseInt(String(previewUserId), 10);
    if (isNaN(targetId)) {
        return { error: { status: 400, message: 'previewUserId must be an integer' } };
    }

    const targetRes = await fetch(`${SYSWISE_API}/api/auth/users/${targetId}/`, {
        headers: { Authorization: `Bearer ${ssoToken}` },
    });
    const target: any = await targetRes.json().catch(() => null);
    if (!targetRes.ok) {
        return { error: { status: targetRes.status, message: 'Could not load preview user' } };
    }
    return { target };
}

type Outcome = { status: number; body: Record<string, unknown> };
const refuse = (status: number, error: string): Outcome => ({ status, body: { error } });

/**
 * Sign in with a SysWise user JWT: ask SysWise who it belongs to, keep the user's
 * session, and mint the HealthWise token. Shared by sso-login and the launch-code
 * exchange so both paths resolve identity the same way.
 */
async function signInWithSyswise(ssoToken: unknown, previewUserId?: unknown, supportToken?: unknown, expectUserId?: number): Promise<Outcome> {
    // Who is signing in comes only from SysWise, never from the request body.
    const identity = await verifySyswiseIdentity('healthwise', ssoToken);
    if (isIdentityRefusal(identity)) return refuse(identity.status, identity.error);
    if (typeof ssoToken !== 'string') return refuse(400, 'No token provided');   // narrows; verify already refused
    // A launch code's token must belong to the user SysWise said it was issued for.
    if (expectUserId !== undefined && expectUserId !== identity.id) {
        console.error('Launch code exchange: profile user does not match the exchanged user');
        return refuse(401, 'Your session is invalid. Please sign in to SysWise again.');
    }

    let effectiveUserId: number = identity.id;
    let userName = [identity.firstName, identity.lastName].filter(Boolean).join(' ') || identity.username || 'SysWise User';
    let userEmail = identity.email;
    let userPhone = identity.phone;
    let previewMode = false;
    let saveChanges = false;
    let support: SupportClaim | undefined;
    let expiresIn = 24 * 60 * 60;

    if (previewUserId) {
        const { target, error } = await resolvePreviewTarget(ssoToken, previewUserId);
        if (error) return refuse(error.status, error.message);
        // Only through a running SysWise Support Access session for this customer.
        const session = await verifySupportToken('healthwise', supportToken, Number(target.id));
        if (isSupportRefusal(session)) return refuse(session.status, session.error);
        support = session.claim;
        expiresIn = Math.min(expiresIn, session.expiresIn);
        effectiveUserId = target.id;
        userName = [target.first_name, target.last_name].filter(Boolean).join(' ') || target.username || 'SysWise User';
        userEmail = target.email || '';
        userPhone = target.phone || '';
        previewMode = true;
        saveChanges = session.allowChanges;
    }

    // In preview mode the session cache is NOT touched — writing the superuser's
    // token under the target's id would clobber the target's own session.
    if (!previewMode) {
        await prisma.session.upsert({
            where: { userId: effectiveUserId },
            update: { syswiseToken: ssoToken },
            create: { userId: effectiveUserId, syswiseToken: ssoToken },
        });
    }

    const hwToken = jwt.sign(
        { userId: effectiveUserId, previewMode, previewSaveChanges: saveChanges, syswiseToken: ssoToken, support,
          // For the app's own screens only; the server asks SysWise again before it trusts either
          previewName: previewMode ? userName : undefined, superuser: !previewMode && identity.isSuperuser },
        process.env.JWT_SECRET as string,
        { expiresIn }
    );

    return { status: 200, body: {
        token: hwToken,
        user: { id: effectiveUserId, name: userName, email: userEmail, phone: userPhone }
    } };
}

export const ssoLogin = async (req: Request, res: Response) => {
    const { token, syswise_token, previewUserId, supportToken } = req.body;
    try {
        const { status, body } = await signInWithSyswise(token || syswise_token, previewUserId, supportToken);
        res.status(status).json(body);
    } catch (error) {
        console.error('SSO login error:', error);
        res.status(500).json({ error: 'SSO login failed' });
    }
};

// SysWise launch codes are short URL-safe strings; anything else is not worth a round trip.
const LAUNCH_CODE = /^[A-Za-z0-9_\-.~]{8,256}$/;
const EXPIRED_LINK = 'This sign-in link has expired or was already used. Please open HealthWise from SysWise again.';
const UNAVAILABLE = 'Sign-in is temporarily unavailable. Please try again shortly.';

type Exchanged = { token: string; userId?: number };

/** Redeem a one-time SysWise launch code, server to server, for the user's SysWise JWT. */
async function redeemLaunchCode(code: string): Promise<Exchanged | Outcome> {
    const serviceKey = process.env.SYSWISE_SERVICE_KEY;
    if (!serviceKey) {
        console.error('Launch code exchange: SYSWISE_SERVICE_KEY is not set');
        return refuse(503, UNAVAILABLE);
    }
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 8000);
    let res: globalThis.Response;
    try {
        res = await fetch(`${SYSWISE_API.replace(/\/$/, '')}/api/auth/launch-code/exchange/`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Service-Key': serviceKey },
            body: JSON.stringify({ code }),
            signal: abort.signal,
        });
    } catch {
        return refuse(503, UNAVAILABLE);
    } finally {
        clearTimeout(timer);
    }
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
        // 400/401/403: the code is bad, used or expired — or our service key is not accepted.
        console.error(`Launch code exchange refused by SysWise (${res.status}): ${typeof data?.error === 'string' ? data.error : 'no detail'}`);
        return [400, 401, 403].includes(res.status) ? refuse(401, EXPIRED_LINK) : refuse(503, UNAVAILABLE);
    }
    if (typeof data?.token !== 'string' || !data.token) {
        console.error('Launch code exchange: SysWise answered without a token');
        return refuse(503, UNAVAILABLE);
    }
    const userId = data.user?.id;
    return { token: data.token, userId: Number.isInteger(userId) && userId > 0 ? userId : undefined };
}

export const syswiseExchange = async (req: Request, res: Response) => {
    const code = req.body?.code;
    if (typeof code !== 'string' || !LAUNCH_CODE.test(code)) {
        res.status(400).json({ error: 'A valid launch code is required' });
        return;
    }
    try {
        const exchanged = await redeemLaunchCode(code);
        if ('status' in exchanged) {
            res.status(exchanged.status).json(exchanged.body);
            return;
        }
        // The returned JWT goes through exactly the sso-login path (identity from SysWise /profile/).
        const { status, body } = await signInWithSyswise(exchanged.token, undefined, undefined, exchanged.userId);
        res.status(status).json(status === 200 ? { token: body.token, syswiseToken: exchanged.token, user: body.user } : body);
    } catch (error) {
        console.error('Launch code exchange error:', error);
        res.status(500).json({ error: 'SSO login failed' });
    }
};
