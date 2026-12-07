import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../prisma';
import { guardSupportRequest } from '../lib/supportAccess';

export interface AuthRequest extends Request {
    user?: { userId: number; syswiseToken?: string; previewMode?: boolean };
}

export const authenticateToken = async (req: AuthRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        res.sendStatus(401);
        return;
    }

    let decoded: any;
    try {
        decoded = jwt.verify(token, process.env.JWT_SECRET as string);
    } catch {
        res.sendStatus(403);
        return;
    }

    const userId = decoded.userId as number;

    // Preview tokens (superuser "view as") carry the superuser's own SysWise token and
    // must not read the target's session — it may be stale or absent entirely.
    if (decoded.previewMode) {
        req.user = { userId, syswiseToken: decoded.syswiseToken, previewMode: true };
        next();
        return;
    }

    // Always read fresh syswiseToken from DB — the one embedded in the JWT is stale after re-login.
    // Every SSO login writes this row; it is removed when the SysWise account is closed.
    const session = await prisma.session.findUnique({ where: { userId } });
    if (!session) {
        res.sendStatus(403);
        return;
    }
    req.user = { userId, syswiseToken: session.syswiseToken ?? decoded.syswiseToken };
    next();
};

// Preview tokens (SysWise Support Access): the session must still be running, and
// writes are refused unless it allows changes. Decodes the bearer token itself so it
// can be mounted app-wide ahead of the per-route auth middleware.
export const blockReadOnlyPreviewWrites = (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'OPTIONS') {
        next();
        return;
    }
    const authHeader = req.headers['authorization'];
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!token) {
        next(); // unauthenticated routes (login/SSO) are never previews
        return;
    }

    try {
        const payload = jwt.verify(token, process.env.JWT_SECRET as string) as any;
        if (payload.previewMode) {
            if (req.method !== 'GET' && req.method !== 'HEAD' && !payload.previewSaveChanges) {
                res.status(403).json({ error: 'Preview is read-only. Enable "Save changes" to modify this account.' });
                return;
            }
            void guardSupportRequest('healthwise', payload.support, req, res, next);
            return;
        }
    } catch { /* invalid token — the route's own auth will reject it */ }
    next();
};
