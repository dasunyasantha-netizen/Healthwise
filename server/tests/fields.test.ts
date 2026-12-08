// Run: npm run test:fields   (needs the local healthwise database)
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../src/prisma';
import { purgeUser } from '../src/lib/accountDeletion';
import exerciseRoutes from '../src/routes/exerciseRoutes';
import habitRoutes from '../src/routes/habitRoutes';
import mealRoutes from '../src/routes/mealRoutes';
import measurementRoutes from '../src/routes/measurementRoutes';
import workoutRoutes from '../src/routes/workoutRoutes';

const ME = 990501, VICTIM = 990502, TRAINER = 990503;
const ALL = [ME, VICTIM, TRAINER];
const DATE = '2026-12-01';
const clean = async () => { for (const id of ALL) await purgeUser(id); };

async function main() {
    assert.match(process.env.DATABASE_URL || '', /@(localhost|127\.0\.0\.1)[:/]/, 'local database only');

    const app = express();
    app.use(express.json());
    app.use('/exercises', exerciseRoutes);
    app.use('/habits', habitRoutes);
    app.use('/meals', mealRoutes);
    app.use('/measurements', measurementRoutes);
    app.use('/workouts', workoutRoutes);
    const server = http.createServer(app);
    const base = await new Promise<string>(done => server.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));
    const call = async (method: string, path: string, body: unknown) => {
        const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ userId: ME }, process.env.JWT_SECRET!)}` }, body: JSON.stringify(body) });
        return { status: res.status, body: await res.json().catch(() => null) as any };
    };
    const exercise = (createdByUserId: number) => prisma.exercise.create({ data: { name: `Custom ${createdByUserId}`, category: 'Strength', primaryMuscle: 'Core', secondaryMuscles: [], bodyPartFocus: 'Core', equipment: 'None', trackingType: 'reps_weight', createdByUserId } });

    await clean();
    try {
        for (const userId of ALL) await prisma.session.create({ data: { userId, syswiseToken: 'x' } });
        const [mine, secret, coached] = [await exercise(ME), await exercise(VICTIM), await exercise(TRAINER)];
        const theirPlan = await prisma.workoutPlan.create({ data: { userId: VICTIM, name: 'Secret', exercises: { create: { exerciseId: secret.id } } } });
        const theirs = await prisma.workoutSession.create({ data: { userId: VICTIM, date: DATE, exerciseLogs: { create: { exerciseId: secret.id } } }, include: { exerciseLogs: true } });
        const theirLog = theirs.exerciseLogs[0].id;

        // Logging a workout, as the web app does it
        const plan = (await call('POST', '/workouts/plans', { name: 'Legs', date: null, isTemplate: true, exercises: [{ exerciseId: mine.id, targetSets: 3, targetReps: 10, targetWeight: null, targetTimeSeconds: null, restSeconds: 90 }] })).body;
        assert.equal((await call('PUT', `/workouts/plans/${plan.id}`, { name: 'Legs 2', exercises: [{ exerciseId: mine.id, targetSets: 4 }] })).body.exercises[0].targetSets, 4);
        const session = (await call('POST', '/workouts/sessions', { workoutPlanId: plan.id, date: DATE })).body;
        const log = (await call('POST', `/workouts/sessions/${session.id}/exercise-logs`, { exerciseId: mine.id, orderIndex: 0 })).body;
        const set = (await call('POST', `/workouts/exercise-logs/${log.id}/sets`, { setNumber: 1, completed: false })).body;
        assert.deepEqual([set.setNumber, set.weight, set.completed], [1, null, false]);
        for (const data of [{ weight: 42.5 }, { reps: 8 }, { timeSeconds: 30 }, { timeSeconds: null }, { completed: true }]) {
            const saved = await call('PUT', `/workouts/set-logs/${set.id}`, data);
            assert.equal(saved.status, 200);
            for (const [k, v] of Object.entries(data)) assert.equal(saved.body[k], v);
        }
        assert.equal((await call('PUT', `/workouts/exercise-logs/${log.id}`, { completed: true })).body.completed, true);
        assert.equal((await call('POST', `/workouts/sessions/${session.id}/complete`, {})).body.status, 'completed');
        const reopened = (await call('PUT', `/workouts/sessions/${session.id}`, { status: 'in_progress', endedAt: null })).body;
        assert.deepEqual([reopened.status, reopened.endedAt], ['in_progress', null]);

        // Fields that are not theirs to set, and writes to linked records, are ignored
        const sneaky = { id: 'x', userId: VICTIM, workoutPlanId: theirPlan.id, workoutPlan: { update: { name: 'Hacked' } }, exerciseLogs: { connect: { id: theirLog } } };
        assert.equal((await call('PUT', `/workouts/sessions/${session.id}`, { ...sneaky, notes: 'ok' })).body.notes, 'ok');
        const after = await prisma.workoutSession.findUniqueOrThrow({ where: { id: session.id }, include: { workoutPlan: true, exerciseLogs: true } });
        assert.deepEqual([after.userId, after.workoutPlan?.name, after.exerciseLogs.length], [ME, 'Legs 2', 1]);
        const movedLog = (await call('PUT', `/workouts/exercise-logs/${log.id}`, { workoutSessionId: theirs.id, exerciseId: secret.id, exercise: { update: { name: 'Hacked' } }, sets: { deleteMany: {} } })).body;
        assert.deepEqual([movedLog.workoutSessionId, movedLog.exercise.name, movedLog.sets.length], [session.id, mine.name, 1]);
        assert.equal((await call('PUT', `/workouts/set-logs/${set.id}`, { workoutExerciseLogId: theirLog })).body.workoutExerciseLogId, log.id);
        assert.equal((await call('POST', `/workouts/exercise-logs/${log.id}/sets`, { setNumber: 2, workoutExerciseLogId: theirLog })).body.workoutExerciseLogId, log.id);

        // Wrong types are refused
        for (const data of [{ weight: '50' }, { weight: { increment: 5 } }, { reps: 2.5 }, { reps: 2 ** 31 }, { completed: null }]) assert.equal((await call('PUT', `/workouts/set-logs/${set.id}`, data)).status, 400, JSON.stringify(data));
        for (const data of [{ status: 'won' }, { endedAt: 'soon' }, { date: 'today' }, { notes: 'a\0b' }]) assert.equal((await call('PUT', `/workouts/sessions/${session.id}`, data)).status, 400, JSON.stringify(data));
        assert.equal((await call('POST', `/workouts/exercise-logs/${log.id}/sets`, {})).status, 400);

        // Someone else's workouts and exercises can't be used
        for (const workoutPlanId of [theirPlan.id, { not: '' }]) assert.ok((await call('POST', '/workouts/sessions', { workoutPlanId, date: DATE })).status >= 400);
        assert.equal((await call('POST', `/workouts/sessions/${session.id}/exercise-logs`, { exerciseId: secret.id })).status, 404);
        assert.equal((await call('POST', '/workouts/plans', { name: 'Copy', exercises: [{ exerciseId: secret.id }] })).status, 400);
        assert.equal((await call('PUT', `/workouts/plans/${plan.id}`, { exercises: [{ exerciseId: secret.id }] })).status, 400);
        assert.equal(await prisma.workoutPlanExercise.count({ where: { workoutPlanId: plan.id } }), 1, 'a refused change leaves the workout as it was');

        // A workout from their trainer can be, with the trainer's own exercises in it
        await prisma.trainer.create({ data: { userId: TRAINER, name: 'Coach', freeUntil: new Date() } });
        const sent = await prisma.workoutPlan.create({ data: { userId: TRAINER, name: 'Sent', exercises: { create: { exerciseId: coached.id } } } });
        const start = () => call('POST', '/workouts/sessions', { workoutPlanId: sent.id, date: DATE });
        assert.equal((await start()).status, 404, 'not before it is sent');
        const link = await prisma.trainerClient.create({ data: { trainerId: TRAINER, clientId: ME, clientName: 'Me', status: 'active', plans: { create: { startDate: DATE, endDate: DATE, items: { create: { workoutPlanId: sent.id, days: [2] } } } } } });
        const started = await start();
        assert.equal(started.status, 201);
        await prisma.clientPlan.updateMany({ where: { linkId: link.id }, data: { status: 'stopped' } });
        assert.equal((await call('POST', `/workouts/sessions/${started.body.id}/exercise-logs`, { exerciseId: coached.id, orderIndex: 0 })).status, 201, 'a started workout goes on when the plan stops');
        assert.equal((await start()).status, 404);

        // Meals, habits, measurements and exercises
        const records: [string, object, object, object][] = [
            ['/meals', { date: DATE, time: '', mealType: 'lunch', foodItems: 'Rice', calories: 500.5, protein: null, notes: null }, { waterMl: 250 }, { calories: '500' }],
            ['/habits', { name: 'Walk', description: '', frequency: 'selected_days', selectedDays: [0, 6], targetValue: null, unit: null, startDate: DATE, reminderTime: null, motivationMsg: null, active: true }, { name: 'Run' }, { selectedDays: ['1'] }],
            ['/measurements', { date: DATE, weight: 70.5, height: 170, waist: null, restingHeartRate: 60, notes: null }, { weight: 71 }, { systolicBp: 120.5 }],
        ];
        for (const [path, data, change, wrong] of records) {
            const made = await call('POST', path, { ...data, userId: VICTIM, id: 'x' });
            assert.deepEqual([made.status, made.body.userId], [201, ME], path);
            assert.notEqual(made.body.id, 'x');
            const changed = await call('PUT', `${path}/${made.body.id}`, { ...change, userId: VICTIM, completions: { create: { userId: VICTIM, date: DATE } } });
            assert.deepEqual([changed.status, changed.body.userId], [200, ME], path);
            for (const [k, v] of Object.entries(change)) assert.equal(changed.body[k], v);
            assert.equal((await call('PUT', `${path}/${made.body.id}`, wrong)).status, 400, path);
            assert.equal((await call('POST', path, {})).status, 400, path);
        }
        assert.equal(await prisma.habitCompletion.count({ where: { userId: VICTIM } }), 0);
        const measured = await prisma.healthMeasurement.findFirstOrThrow({ where: { userId: ME } });
        assert.equal(measured.bmi, 24.4);
        const edited = (await call('PUT', `/exercises/${mine.id}`, { name: 'Plank', isSystem: true, createdByUserId: VICTIM, notes: { create: { userId: VICTIM, note: 'x', date: DATE } } })).body;
        assert.deepEqual([edited.name, edited.isSystem, edited.createdByUserId], ['Plank', false, ME]);
        assert.equal(await prisma.exerciseNote.count({ where: { userId: VICTIM } }), 0);
        console.log('fields: all checks passed');
    } finally {
        await clean();
        await prisma.exercise.deleteMany({ where: { name: { in: ALL.map(id => `Custom ${id}`) }, createdByUserId: null } });
        server.close();
    }
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
