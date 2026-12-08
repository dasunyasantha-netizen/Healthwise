// Run: npm run test:live   (needs the local healthwise database)
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../src/prisma';
import { purgeUser } from '../src/lib/accountDeletion';
import { now } from '../src/lib/sessions';
import coachRoutes from '../src/routes/coachRoutes';
import workoutRoutes from '../src/routes/workoutRoutes';

const TRAINER = 990701, CLIENT = 990702, OTHER = 990703;
const ALL = [TRAINER, CLIENT, OTHER];
const clean = async () => { for (const id of ALL) await purgeUser(id); };

async function main() {
    assert.match(process.env.DATABASE_URL || '', /@(localhost|127\.0\.0\.1)[:/]/, 'local database only');
    delete process.env.SYSWISE_SERVICE_KEY;   // no real notifications
    const app = express();
    app.use(express.json());
    app.use('/coaching', coachRoutes);
    app.use('/workouts', workoutRoutes);
    const server = http.createServer(app);
    const base = await new Promise<string>(done => server.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));
    const call = async (as: number, method: string, path: string, body?: unknown) => {
        const res = await fetch(base + path, {
            method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ userId: as }, process.env.JWT_SECRET!)}` },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        return { status: res.status, body: await res.json().catch(() => null) as any };
    };

    await clean();
    try {
        for (const userId of ALL) await prisma.session.create({ data: { userId, syswiseToken: 'x' } });
        await call(TRAINER, 'PUT', '/coaching/trainer', { name: 'Coach K' });
        await call(OTHER, 'PUT', '/coaching/trainer', { name: 'Other coach' });
        const [a, b] = await prisma.exercise.findMany({ where: { isSystem: true, trackingType: 'reps_weight' }, take: 2 });
        const secret = await prisma.exercise.create({ data: { name: 'Other move', category: 'strength', primaryMuscle: 'Back', bodyPartFocus: 'Back', equipment: 'None', trackingType: 'reps_only', createdByUserId: OTHER } });
        const plan = await prisma.workoutPlan.create({ data: { userId: TRAINER, name: 'Legs', exercises: { create: [{ exerciseId: a.id, orderIndex: 0, targetSets: 3, targetReps: 10, targetWeight: 14 }, { exerciseId: b.id, orderIndex: 1 }] } } });
        const otherPlan = await prisma.workoutPlan.create({ data: { userId: OTHER, name: 'Private', exercises: { create: [{ exerciseId: a.id }] } } });
        const link = await prisma.trainerClient.create({ data: { trainerId: TRAINER, clientId: CLIENT, clientName: 'Person C', status: 'active', startedAt: new Date() } });
        // A workout of their own, which they don't share
        await prisma.workoutSession.create({ data: { userId: CLIENT, date: '2026-01-01', startedAt: new Date('2026-01-01'), status: 'completed', exerciseLogs: { create: [{ exerciseId: a.id, sets: { create: [{ setNumber: 1, weight: 99, reps: 9 }] } }] } } });
        const today = now().date;
        await prisma.clientPlan.create({ data: { linkId: link.id, startDate: today, endDate: today, items: { create: [{ workoutPlanId: plan.id, days: [1, 2, 3, 4, 5, 6, 7] }] } } });

        // Starting
        assert.deepEqual((await call(TRAINER, 'GET', `/coaching/live/choices/${link.id}`)).body.map((w: any) => [w.name, w.when]), [['Legs', 'today']]);
        assert.equal((await call(OTHER, 'GET', `/coaching/live/choices/${link.id}`)).status, 404);
        assert.equal((await call(CLIENT, 'POST', '/coaching/live', { clientId: link.id })).status, 403);
        assert.equal((await call(OTHER, 'POST', '/coaching/live', { clientId: link.id })).status, 404);
        assert.equal((await call(TRAINER, 'POST', '/coaching/live', { clientId: link.id, workoutPlanId: otherPlan.id })).status, 404);
        const taps = await Promise.all([1, 2, 3].map(() => call(TRAINER, 'POST', '/coaching/live', { clientId: link.id, workoutPlanId: plan.id })));
        assert.equal(new Set(taps.map(t => t.body.id)).size, 1, 'a double tap starts one');
        const at = `/coaching/live/${taps[0].body.id}`;
        let live = (await call(TRAINER, 'GET', at)).body;
        assert.deepEqual([live.exercises.length, live.exercises[0].target.weight, live.exercises[0].last], [2, 14, null], 'workouts they keep private stay private');
        await prisma.trainerClient.update({ where: { id: link.id }, data: { shareWorkouts: true } });
        assert.equal((await call(TRAINER, 'GET', at)).body.exercises[0].last.sets[0].weight, 99);
        for (const [method, path] of [['GET', at], ['POST', `${at}/end`], ['DELETE', at]]) assert.equal((await call(OTHER, method, path, method === 'POST' ? {} : undefined)).status, 404);
        assert.equal((await call(TRAINER, 'GET', '/coaching')).body.live[0].clientName, 'Person C');
        assert.equal((await call(OTHER, 'GET', '/coaching')).body.live.length, 0);

        // Sets
        const logId = live.exercises[0].id, set = crypto.randomUUID();
        const save = (id: string, body: object, as = TRAINER) => call(as, 'PUT', `${at}/sets/${id}`, { logId, setNumber: 1, weight: 14, reps: 10, ...body });
        assert.equal((await call(TRAINER, 'POST', `${at}/end`, {})).status, 409, 'nothing to save yet');
        assert.equal((await save(set, {}, OTHER)).status, 404);
        assert.equal((await save('1', {})).status, 400);
        assert.equal((await save(set, { reps: null })).status, 400);
        await Promise.all([save(set, {}), save(set, {})]);
        assert.equal((await save(set, { weight: 15.5 })).status, 200);
        live = (await call(TRAINER, 'GET', at)).body;
        assert.deepEqual(live.exercises[0].sets.map((s: any) => [s.weight, s.reps]), [[15.5, 10]], 'sent again, still one set');
        const theirs = await prisma.workoutSetLog.findFirstOrThrow({ where: { weight: 99, workoutExerciseLog: { workoutSession: { userId: CLIENT } } } });
        assert.equal((await save(theirs.id, {})).status, 404, "can't touch another workout's set");
        await call(TRAINER, 'DELETE', `${at}/sets/${theirs.id}`);
        assert.equal((await prisma.workoutSetLog.findUniqueOrThrow({ where: { id: theirs.id } })).weight, 99);
        const extra = crypto.randomUUID();
        await save(extra, { setNumber: 2 });
        await call(TRAINER, 'DELETE', `${at}/sets/${extra}`);
        assert.equal((await call(TRAINER, 'DELETE', `${at}/sets/${extra}`)).status, 200, 'removing twice is fine');

        // Exercises and notes
        assert.equal((await call(TRAINER, 'POST', `${at}/exercises`, { exerciseId: secret.id })).status, 404);
        const added = await call(TRAINER, 'POST', `${at}/exercises`, { exerciseId: b.id });
        assert.equal(added.body.live.exercises.length, 3);
        assert.equal((await call(TRAINER, 'DELETE', `${at}/exercises/${added.body.id}`)).status, 200);
        assert.equal((await call(TRAINER, 'PUT', `${at}/exercises/${logId}/note`, { note: 'Heels lifting' })).status, 200);

        // The client sees it as their own
        const mine = async () => (await call(CLIENT, 'GET', '/workouts/sessions')).body.find((s: any) => s.id === taps[0].body.id);
        assert.deepEqual([(await mine()).status, (await mine()).trainerLink.trainer.name], ['in_progress', 'Coach K']);
        assert.deepEqual(Object.keys((await mine()).trainerLink), ['trainer'], 'nothing else about the link');

        // Ending
        const ended = await call(TRAINER, 'POST', `${at}/end`, {});
        assert.deepEqual(ended.body, { exercises: 1, sets: 1 });
        assert.equal((await call(TRAINER, 'POST', `${at}/end`, {})).status, 404);
        assert.equal((await save(crypto.randomUUID(), {})).status, 404, 'finished workouts are closed to the trainer');
        assert.deepEqual([(await mine()).status, (await mine()).exerciseLogs.length, (await mine()).exerciseLogs[0].notes], ['completed', 1, 'Heels lifting']);

        // Next time shows this one even without sharing; leaving closes it
        await prisma.trainerClient.update({ where: { id: link.id }, data: { shareWorkouts: false } });
        const next = `/coaching/live/${(await call(TRAINER, 'POST', '/coaching/live', { clientId: link.id, workoutPlanId: plan.id })).body.id}`;
        const again = (await call(TRAINER, 'GET', next)).body.exercises[0].last;
        assert.deepEqual([again.sets[0].weight, again.note], [15.5, 'Heels lifting']);
        await call(CLIENT, 'DELETE', `/coaching/trainers/${link.id}`);
        assert.equal((await call(TRAINER, 'GET', next)).status, 404);
        await purgeUser(TRAINER);
        assert.equal((await mine()).trainerLink, null, 'their workouts outlive the trainer');
        console.log('live: all checks passed');
    } finally { await clean(); server.close(); }
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
