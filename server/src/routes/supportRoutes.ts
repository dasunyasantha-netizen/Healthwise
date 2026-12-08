import { NextFunction, Request, Response, Router } from 'express';
import prisma from '../prisma';
import { answerFee, feeSlip, listFees, savePlatformPay } from '../controllers/paymentController';
import { AuthRequest, authenticateToken } from '../middleware/authMiddleware';
import { isIdentityRefusal, verifySyswiseIdentity } from '../lib/syswiseIdentity';

/**
 * In-app Support Access (required in every Pickiti app): the people who use HealthWise,
 * for a Pickiti superuser to choose from. Viewing as one of them still needs a running
 * SysWise support session (passkey, reason, 15 minutes), which sso-login checks.
 */
const syswiseApi = () => (process.env.SYSWISE_API_URL || 'http://localhost:8000').replace(/\/$/, '');
const router = Router();

/** Asked fresh each time, so someone who stops being a superuser loses this at once. */
const superuser = async (req: AuthRequest, res: Response, next: NextFunction) => {
    const { userId, previewMode, syswiseToken } = req.user!;
    const refuse = () => { res.status(403).json({ error: 'Only Pickiti superusers can open this.' }); };
    if (previewMode) return refuse();
    const identity = await verifySyswiseIdentity('healthwise', syswiseToken);
    if (isIdentityRefusal(identity)) {
        res.status(identity.status === 401 ? 409 : identity.status).json({ error: identity.status === 401 ? 'Open HealthWise from Pickiti again.' : identity.error });
        return;
    }
    if (!identity.isSuperuser || identity.id !== userId) return refuse();
    next();
};

const run = (handler: (req: any, res: Response, next: NextFunction) => unknown) => async (req: Request, res: Response, next: NextFunction) => {
    try { await handler(req, res, next); } catch (error) {
        console.error('Support error:', error);
        if (!res.headersSent) res.status(503).json({ error: "That didn't work right now. Please try again shortly." });
    }
};

router.use(run(authenticateToken), run(superuser));

// What trainers pay Pickiti
router.get('/fees', run(listFees));
router.put('/fees/payee', run(savePlatformPay));
router.get('/fees/:id/slip', run(feeSlip));
router.post('/fees/:id/answer', run(answerFee));

router.get('/users', async (req: AuthRequest, res: Response) => {
    const { userId, syswiseToken } = req.user!;
    try {
        const upstream = await fetch(`${syswiseApi()}/api/auth/users/`, { headers: { Authorization: `Bearer ${syswiseToken}` }, signal: AbortSignal.timeout(15000) });
        const people: any = upstream.ok ? await upstream.json() : null;
        if (!Array.isArray(people)) throw new Error(`SysWise users: ${upstream.status}`);
        const [sessions, trainers] = await Promise.all([
            prisma.session.findMany({ select: { userId: true } }),
            prisma.trainer.findMany({ where: { active: true }, select: { userId: true } }),
        ]);
        const here = new Set(sessions.map(s => s.userId));
        const training = new Set(trainers.map(t => t.userId));
        res.json(people.filter(p => here.has(Number(p.id)) && Number(p.id) !== userId).map(p => ({
            id: Number(p.id), phone: String(p.phone || ''), trainer: training.has(Number(p.id)),
            name: [p.first_name, p.last_name].filter(Boolean).join(' ') || String(p.username || p.id),
        })).sort((a, b) => a.name.localeCompare(b.name)));
    } catch (error) {
        console.error('Support users error:', error);
        res.status(503).json({ error: 'The list could not be loaded right now. Please try again shortly.' });
    }
});

export default router;
