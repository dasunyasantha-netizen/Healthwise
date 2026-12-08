// Run: npm run test:plans   (needs the local healthwise database)
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { addDays, format, getISODay } from 'date-fns';
import jwt from 'jsonwebtoken';
import prisma from '../src/prisma';
import { handleDeletion, purgeUser } from '../src/lib/accountDeletion';
import { cleanDays, videoId } from '../src/lib/plans';
import coachRoutes from '../src/routes/coachRoutes';
import workoutRoutes from '../src/routes/workoutRoutes';

const TRAINER = 990401, CLIENT = 990402, OTHER = 990403, OTHER_CLIENT = 990404;
const ALL = [TRAINER, CLIENT, OTHER, OTHER_CLIENT];
const ds = (n: number) => format(addDays(new Date(), n), 'yyyy-MM-dd');
const wd = (n: number) => getISODay(addDays(new Date(), n));
const EVERY = [1, 2, 3, 4, 5, 6, 7];
const clean = async () => { for (const id of ALL) await purgeUser(id); };

async function main() {
    assert.match(process.env.DATABASE_URL || '', /@(localhost|127\.0\.0\.1)[:/]/, 'local database only');
    delete process.env.SYSWISE_SERVICE_KEY;

    for (const url of ['https://youtu.be/dQw4w9WgXcQ?si=x', 'https://www.youtube.com/watch?app=desktop&v=dQw4w9WgXcQ', 'youtube.com/shorts/dQw4w9WgXcQ', 'https://m.youtube.com/live/dQw4w9WgXcQ']) assert.equal(videoId(url), 'dQw4w9WgXcQ', url);
    for (const url of ['https://evil.example/watch?v=dQw4w9WgXcQ', 'https://evil.example/?u=https://youtu.be/dQw4w9WgXcQ', 'javascript:alert(1)', 'https://vimeo.com/123', null]) assert.equal(videoId(url), null, String(url));
    assert.deepEqual(cleanDays([7, '1', 1, 0, 8, 'x', 2.5]), [1, 7]);

    const app = express();
    app.use(express.json());
    app.use('/coaching', coachRoutes);
    app.use('/workouts', workoutRoutes);
    const server = http.createServer(app);
    const base = await new Promise<string>(done => server.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));
    const call = async (as: number, method: string, path: string, body?: unknown) => {
        const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ userId: as }, process.env.JWT_SECRET!)}` }, body: body === undefined ? undefined : JSON.stringify(body) });
        return { status: res.status, body: await res.json().catch(() => null) as any };
    };
    const mine = async (date = ds(0)) => (await call(CLIENT, 'GET', `/coaching/plan?date=${date}`)).body;
    const todays = async () => (await mine()).tasks.filter((t: any) => t.date === ds(0));

    await clean();
    try {
        for (const userId of ALL) await prisma.session.create({ data: { userId, syswiseToken: 'x' } });
        for (const userId of [TRAINER, OTHER]) await prisma.trainer.create({ data: { userId, name: `Coach ${userId}`, freeUntil: new Date() } });
        const link = await prisma.trainerClient.create({ data: { trainerId: TRAINER, clientId: CLIENT, clientName: 'Client', status: 'active', startedAt: new Date() } });
        const otherLink = await prisma.trainerClient.create({ data: { trainerId: OTHER, clientId: OTHER_CLIENT, clientName: 'Theirs', status: 'active' } });
        const workout = await prisma.workoutPlan.create({ data: { userId: TRAINER, name: 'Legs', isTemplate: true } });
        const theirs = await prisma.workoutPlan.create({ data: { userId: OTHER, name: 'Secret' } });
        const video = await prisma.trainerVideo.create({ data: { trainerId: TRAINER, youtubeId: 'dQw4w9WgXcQ', title: 'Body scan', kind: 'meditation' } });

        // Meal plans
        assert.equal((await call(CLIENT, 'GET', '/coaching/library')).status, 403, 'trainers only');
        assert.equal((await call(TRAINER, 'POST', '/coaching/meal-plans', { name: 'Lean', meals: [] })).status, 400);
        const meals = EVERY.flatMap(weekday => [{ weekday, mealType: 'breakfast', food: 'Kola kenda', calories: 300 }, { weekday, mealType: 'dinner', food: 'Soup', calories: '' }, { weekday, mealType: 'brunch', food: 'No' }]);
        const meal = (await call(TRAINER, 'POST', '/coaching/meal-plans', { name: 'Lean', note: 'Drink water', meals })).body;
        assert.equal(meal.meals.length, 14, 'unknown meal types are dropped');
        assert.equal((await call(OTHER, 'PUT', `/coaching/meal-plans/${meal.id}`, { name: 'Mine now', meals })).status, 404);
        assert.equal((await call(OTHER, 'PUT', `/coaching/videos/${video.id}`, { title: 'Mine now' })).status, 404);

        // Sending
        const items = [{ kind: 'workout', refId: workout.id, days: EVERY }, { kind: 'meals', refId: meal.id, days: [wd(0)] }, { kind: 'video', refId: video.id, days: [wd(1)], time: '21:30' }];
        const send = (over = {}, as = TRAINER) => call(as, 'POST', '/coaching/plans', { items, startDate: ds(0), endDate: ds(27), clients: [{ id: link.id }], ...over });
        assert.equal((await send({ clients: [{ id: otherLink.id }] })).status, 400, "not someone else's client");
        assert.equal((await send({ clients: [{ id: link.id }, { id: otherLink.id }] })).status, 409);
        assert.equal((await send({ items: [{ kind: 'workout', refId: theirs.id, days: EVERY }] })).status, 400, "not someone else's workout");
        assert.equal((await send({ items: [...items, items[0]] })).status, 400, 'no duplicates');
        assert.equal((await send({ endDate: ds(-1) })).status, 400);
        assert.equal((await send({ endDate: ds(400) })).status, 400);
        assert.equal((await send({ items: [{ ...items[0], days: [] }] })).status, 400);
        assert.equal((await send()).status, 201);

        // What the client gets
        let list = await todays();
        assert.deepEqual(list.map((t: any) => t.mealType ?? t.kind), ['workout', 'breakfast', 'dinner']);
        assert.equal((await mine()).workouts[0].name, 'Legs');
        const tomorrow = (await mine(ds(1))).tasks.filter((t: any) => t.date === ds(1));
        assert.deepEqual(tomorrow.map((t: any) => t.kind), ['workout', 'video']);
        assert.equal((await call(OTHER_CLIENT, 'GET', '/coaching/plan')).body.tasks.length, 0);

        // Ticking
        const tick = (t: any, over = {}, as = CLIENT) => call(as, 'POST', '/coaching/plan/ticks', { itemId: t.itemId, date: t.date, mealType: t.mealType, done: true, ...over });
        const breakfast = list[1];
        assert.equal((await tick(breakfast, {}, OTHER_CLIENT)).status, 404, 'only your own plan');
        assert.equal((await tick(breakfast, {}, TRAINER)).status, 404, 'a trainer cannot tick for them');
        assert.equal((await tick(tomorrow[1])).status, 400, 'not before the day');
        assert.equal((await tick(breakfast, { date: ds(-1) })).status, 404, 'not before the plan started');
        assert.equal((await tick(breakfast, { mealType: 'lunch' })).status, 404);
        await Promise.all([tick(breakfast), tick(breakfast), tick(breakfast)]);
        const logs = await prisma.mealLog.findMany({ where: { userId: CLIENT } });
        assert.equal(logs.length, 1, 'three quick taps log one meal');
        assert.deepEqual([logs[0].foodItems, logs[0].calories, logs[0].mealType], ['Kola kenda', 300, 'breakfast']);
        assert.equal((await todays())[1].done, true);
        await tick(breakfast, { done: false });
        assert.equal(await prisma.mealLog.count({ where: { userId: CLIENT } }), 0, 'unticking takes the meal out of the log');
        await tick(breakfast);
        await prisma.workoutSession.create({ data: { userId: CLIENT, workoutPlanId: workout.id, date: ds(0), status: 'completed' } });
        assert.deepEqual([(await todays())[0].done, (await todays())[0].logged], [true, true], 'a finished workout counts by itself');

        // What the trainer sees follows sharing
        const seen = async () => (await call(TRAINER, 'GET', `/coaching/clients/${link.id}/progress`)).body.days.at(-1);
        assert.deepEqual(await seen(), { date: ds(0), due: 0, done: 0 }, 'nothing shared, nothing counted');
        assert.equal((await call(TRAINER, 'GET', '/coaching/library')).body.plans[0].due, 0);
        await prisma.trainerClient.update({ where: { id: link.id }, data: { shareMeals: true } });
        assert.deepEqual(await seen(), { date: ds(0), due: 2, done: 1 });
        await prisma.trainerClient.update({ where: { id: link.id }, data: { shareWorkouts: true } });
        assert.deepEqual(await seen(), { date: ds(0), due: 3, done: 2 });
        assert.equal((await call(OTHER, 'GET', `/coaching/clients/${link.id}/progress`)).status, 404);

        // Changing keeps what was ticked
        const plan = (await call(TRAINER, 'GET', '/coaching/library')).body.plans[0];
        assert.equal((await call(OTHER, 'PUT', `/coaching/plans/${plan.id}`, { items, startDate: ds(0), endDate: ds(6) })).status, 404);
        assert.equal((await call(TRAINER, 'PUT', `/coaching/plans/${plan.id}`, { items: [items[1], { ...items[2], days: [wd(0)] }], startDate: ds(0), endDate: ds(6) })).status, 200);
        list = await todays();
        assert.deepEqual(list.map((t: any) => [t.mealType ?? t.kind, t.done]), [['breakfast', true], ['dinner', false], ['video', false]]);
        await tick(list[2], { feeling: 'calm' });
        assert.equal((await call(TRAINER, 'GET', `/coaching/clients/${link.id}/progress`)).body.feelings[0].feeling, 'calm');

        // In use means it stays
        assert.equal((await call(TRAINER, 'DELETE', `/coaching/videos/${video.id}`)).status, 409);
        assert.equal((await call(TRAINER, 'DELETE', `/coaching/meal-plans/${meal.id}`)).status, 409);
        assert.equal((await call(OTHER, 'DELETE', `/coaching/meal-plans/${meal.id}`)).status, 200);
        assert.ok(await prisma.mealPlan.findUnique({ where: { id: meal.id } }), "another trainer can't delete it");

        // A new plan takes over on its first day; own days apply to one client only
        assert.equal((await send({ startDate: ds(2), endDate: ds(8), items: [items[0]], clients: [{ id: link.id, days: [[wd(3)]] }] })).status, 201);
        const plans = await prisma.clientPlan.findMany({ where: { linkId: link.id, status: 'active' }, include: { items: true }, orderBy: { startDate: 'asc' } });
        assert.deepEqual(plans.map(p => [p.startDate, p.endDate]), [[ds(0), ds(1)], [ds(2), ds(8)]]);
        assert.deepEqual(plans[1].items[0].days, [wd(3)]);
        assert.equal((await call(TRAINER, 'DELETE', `/workouts/plans/${workout.id}`)).status, 409, 'a workout in use stays');

        // Leaving ends the plan, and coming back starts clean
        await call(CLIENT, 'DELETE', `/coaching/trainers/${link.id}`);
        assert.equal((await mine()).tasks.length, 0);
        await prisma.trainerClient.update({ where: { id: link.id }, data: { status: 'active' } });
        assert.equal((await mine()).tasks.length, 0, 'an old plan does not come back');

        await send();
        await handleDeletion(TRAINER, 'account.closed');
        assert.equal((await mine()).tasks.length, 0);
        await handleDeletion(TRAINER, 'account.purged');
        assert.equal(await prisma.trainerVideo.count({ where: { trainerId: TRAINER } }) + await prisma.mealPlan.count({ where: { trainerId: TRAINER } }) + await prisma.clientPlan.count({ where: { linkId: link.id } }), 0);
        assert.equal(await prisma.workoutSession.count({ where: { userId: CLIENT } }), 1, "the client's own records stay");
        console.log('plans: all checks passed');
    } finally { await clean(); server.close(); }
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
