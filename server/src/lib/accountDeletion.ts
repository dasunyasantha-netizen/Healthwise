import crypto from 'crypto';
import prisma from '../prisma';
import { endLinks } from './plans';

/**
 * SysWise account deletion. SysWise calls POST /api/syswise/account-deleted with
 * `account.closed` when someone deletes their account (end their sessions) and
 * `account.purged` 30 days later (remove their data). Health records are
 * personal, so a purge removes all of them.
 */
export type DeletionEvent = 'account.closed' | 'account.purged';

export function deletionKeyMatches(presented: unknown): boolean {
    const key = process.env.SYSWISE_DELETION_KEY || '';
    if (!key || typeof presented !== 'string') return false;
    const a = Buffer.from(presented);
    const b = Buffer.from(key);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * SEC L3: verify a deletion webhook. Prefer the HMAC signature (timestamp.userId.event)
 * when present and reject stale (>5 min) or forged calls; otherwise fall back to the bare
 * X-Deletion-Key header until SYSWISE_DELETION_REQUIRE_SIGNATURE is set, so a mixed-version
 * rollout never drops a legitimate call.
 */
export function deletionRequestValid(
    headers: Record<string, unknown>,
    userId: number,
    event: string,
): boolean {
    const key = process.env.SYSWISE_DELETION_KEY || '';
    if (!key) return false;
    const sig = headers['x-deletion-signature'];
    const ts = headers['x-deletion-timestamp'];
    if (typeof sig === 'string' && typeof ts === 'string') {
        const tsNum = Number(ts);
        if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) return false;
        const expected = crypto.createHmac('sha256', key).update(`${ts}.${userId}.${event}`).digest('hex');
        const a = Buffer.from(sig);
        const b = Buffer.from(expected);
        return a.length === b.length && crypto.timingSafeEqual(a, b);
    }
    const requireSig = ['1', 'true', 'yes'].includes((process.env.SYSWISE_DELETION_REQUIRE_SIGNATURE || '').toLowerCase());
    if (requireSig) return false;
    return deletionKeyMatches(headers['x-deletion-key']);
}

export async function endSessions(userId: number): Promise<void> {
    await prisma.session.deleteMany({ where: { userId } });
    // A closed account stops training and being trained straight away, so nobody keeps seeing the records
    await endLinks({ OR: [{ trainerId: userId }, { clientId: userId }], status: { in: ['invited', 'active'] } });
}

export async function purgeUser(userId: number): Promise<void> {
    await prisma.$transaction(async (tx) => {
        await tx.habitCompletion.deleteMany({ where: { userId } });
        await tx.habit.deleteMany({ where: { userId } });
        await tx.workoutSession.deleteMany({ where: { userId } }); // logs and sets cascade
        await tx.workoutPlan.deleteMany({ where: { userId } }); // plan exercises cascade
        await tx.exerciseNote.deleteMany({ where: { userId } });
        await tx.mealLog.deleteMany({ where: { userId } });
        await tx.fastingSession.deleteMany({ where: { userId } });
        await tx.healthMeasurement.deleteMany({ where: { userId } });
        // Their own custom exercises go too, unless someone else's plan or log uses one.
        const custom = await tx.exercise.findMany({ where: { createdByUserId: userId, isSystem: false }, select: { id: true } });
        for (const { id } of custom) {
            const used = (await tx.workoutPlanExercise.count({ where: { exerciseId: id } }))
                + (await tx.workoutExerciseLog.count({ where: { exerciseId: id } }));
            if (used) await tx.exercise.update({ where: { id }, data: { createdByUserId: null } });
            else await tx.exercise.delete({ where: { id } });
        }
        await tx.trainerClient.deleteMany({ where: { clientId: userId } }); // the trainer's notes about them cascade
        await tx.trainer.deleteMany({ where: { userId } }); // their client list, meal plans and videos cascade
        await tx.payImage.deleteMany({ where: { userId } }); // their slips and LankaQR
        await tx.settings.deleteMany({ where: { userId } });
        await tx.session.deleteMany({ where: { userId } });
    });
}

export async function handleDeletion(userId: number, event: DeletionEvent): Promise<void> {
    if (event === 'account.purged') await purgeUser(userId);
    else await endSessions(userId);
}
