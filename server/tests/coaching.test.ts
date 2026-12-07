// Run: npm run test:coaching   (needs the local healthwise database)
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../src/prisma';
import { handleDeletion, purgeUser } from '../src/lib/accountDeletion';
import { summarise } from '../src/lib/coaching';
import coachRoutes from '../src/routes/coachRoutes';
import supportRoutes from '../src/routes/supportRoutes';

const TRAINER = 990301, CLIENT = 990302, OTHER = 990303, BOSS = 990304;
const ALL = [TRAINER, CLIENT, OTHER, BOSS];
const PEOPLE = ALL.map(id => ({ id, first_name: 'Person', last_name: String(id), phone: `+94770${id}`, relation: 'known' }));
const today = new Date().toISOString().slice(0, 10);

/** Stands in for SysWise. A person's token is just their id. */
const syswise = http.createServer((req, res) => {
    const id = Number((req.headers.authorization || '').replace('Bearer ', ''));
    const send = (status: number, body: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (!ALL.includes(id)) return send(401, {});
    if (req.url!.startsWith('/api/auth/profile/')) return send(200, { id, first_name: 'Person', is_superuser: id === BOSS });
    if (req.url!.startsWith('/api/auth/users/')) return id === BOSS ? send(200, PEOPLE) : send(403, {});
    if (req.url!.startsWith('/api/auth/search/')) return send(200, PEOPLE);
    send(404, {});
});
const listen = (s: http.Server) => new Promise<string>(done => s.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));
const clean = async () => { for (const id of ALL) await purgeUser(id); };

async function main() {
    assert.match(process.env.DATABASE_URL || '', /@(localhost|127\.0\.0\.1)[:/]/, 'local database only');
    delete process.env.SYSWISE_SERVICE_KEY;   // no real notifications
    process.env.SYSWISE_API_URL = await listen(syswise);
    const app = express();
    app.use(express.json());
    app.use('/coaching', coachRoutes);
    app.use('/support', supportRoutes);
    const server = http.createServer(app);
    const base = await listen(server);
    const call = async (as: number, method: string, path: string, body?: unknown, claims = {}) => {
        const res = await fetch(base + path, {
            method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ userId: as, syswiseToken: String(as), ...claims }, process.env.JWT_SECRET!)}` },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        return { status: res.status, body: await res.json().catch(() => null) as any };
    };

    await clean();
    try {
        for (const userId of ALL) await prisma.session.create({ data: { userId, syswiseToken: String(userId) } });
        await prisma.workoutSession.create({ data: { userId: CLIENT, date: today, status: 'completed' } });
        await prisma.mealLog.create({ data: { userId: CLIENT, date: today, mealType: 'lunch', foodItems: 'Rice' } });
        await prisma.healthMeasurement.create({ data: { userId: CLIENT, date: today, weight: 70, systolicBp: 120, bodyFatPercentage: 20 } });

        // Trainer mode
        assert.equal((await call(TRAINER, 'GET', '/coaching/clients')).status, 403, 'clients need trainer mode');
        assert.equal((await call(TRAINER, 'PUT', '/coaching/trainer', { name: ' ' })).status, 400);
        const first = (await call(TRAINER, 'PUT', '/coaching/trainer', { name: 'Coach' })).body;
        assert.equal((await call(TRAINER, 'PUT', '/coaching/trainer', { name: 'Coach K' })).body.freeUntil, first.freeUntil, 'free months start once');
        await call(OTHER, 'PUT', '/coaching/trainer', { name: 'Other coach' });

        // Inviting
        assert.ok(!(await call(TRAINER, 'GET', '/coaching/people?q=person')).body.some((p: any) => p.id === TRAINER || /\+94770990/.test(p.phone)), 'not yourself, and numbers are hidden');
        assert.equal((await call(TRAINER, 'POST', '/coaching/clients', { personId: TRAINER, q: 'person' })).status, 400);
        assert.equal((await call(TRAINER, 'POST', '/coaching/clients', { personId: 123, q: 'person' })).status, 404);
        const invited = await call(TRAINER, 'POST', '/coaching/clients', { personId: CLIENT, q: 'person', clientName: 'Fake', status: 'active', shareMeals: true, workoutsPerWeek: 3 });
        assert.equal(invited.status, 201);
        assert.equal(invited.body.name, `Person ${CLIENT}`, 'the name comes from SysWise');
        assert.equal(invited.body.status, 'invited');
        const id = invited.body.id;
        assert.equal((await call(TRAINER, 'POST', '/coaching/clients', { personId: CLIENT, q: 'person' })).status, 409);

        // Before an answer
        assert.equal((await call(TRAINER, 'GET', `/coaching/clients/${id}`)).status, 404, 'nothing to see before they accept');
        assert.equal((await call(TRAINER, 'GET', '/coaching/clients')).body.clients[0].workouts, null);
        assert.equal((await call(TRAINER, 'POST', `/coaching/trainers/${id}/accept`, { shares: { meals: true } })).status, 404, 'a trainer cannot accept for them');
        assert.equal((await call(OTHER, 'POST', `/coaching/trainers/${id}/accept`, {})).status, 404);

        // Saying no, then a wait
        assert.equal((await call(CLIENT, 'POST', `/coaching/trainers/${id}/decline`)).status, 200);
        assert.equal((await call(TRAINER, 'POST', '/coaching/clients', { personId: CLIENT, q: 'person' })).status, 409, 'no asking again straight away');
        await prisma.trainerClient.update({ where: { id }, data: { endedAt: new Date(Date.now() - 8 * 86_400_000) } });
        assert.equal((await call(TRAINER, 'POST', '/coaching/clients', { personId: CLIENT, q: 'person' })).status, 201);

        // Only what they share
        assert.equal((await call(CLIENT, 'POST', `/coaching/trainers/${id}/accept`, { shares: { workouts: true, body: true, meals: 'yes' } })).status, 200);
        let seen = (await call(TRAINER, 'GET', `/coaching/clients/${id}`)).body;
        assert.equal(seen.workouts.length, 1);
        assert.deepEqual(Object.keys(seen.body[0]).sort(), ['date', 'waist', 'weight'], 'weight and waist, nothing more');
        for (const k of ['meals', 'habits', 'fasts', 'vitals']) assert.equal(seen[k], null, `${k} stays hidden`);
        assert.equal((await call(OTHER, 'GET', `/coaching/clients/${id}`)).status, 404, 'another trainer sees nothing');
        assert.equal((await call(TRAINER, 'PUT', `/coaching/trainers/${id}/shares`, { shares: { meals: true } })).status, 404, 'a trainer cannot change sharing');
        await call(CLIENT, 'PUT', `/coaching/trainers/${id}/shares`, { shares: { meals: true } });
        seen = (await call(TRAINER, 'GET', `/coaching/clients/${id}`)).body;
        assert.equal(seen.meals.length, 1);
        assert.equal(seen.workouts, null, 'switched off means gone');
        const list = (await call(TRAINER, 'GET', '/coaching/clients')).body;
        assert.equal(list.clients[0].workouts, null);
        assert.deepEqual(list.recent, []);

        // Notes are the trainer's own
        const note = await call(TRAINER, 'POST', `/coaching/clients/${id}/notes`, { text: 'Left knee' });
        assert.equal(note.status, 201);
        assert.equal((await call(OTHER, 'DELETE', `/coaching/clients/${id}/notes/${note.body.id}`)).status, 404);
        assert.ok(!JSON.stringify((await call(CLIENT, 'GET', '/coaching')).body).includes('Left knee'));
        assert.equal((await call(TRAINER, 'POST', `/coaching/clients/${id}/remind`)).status, 503, 'no reminders without the key');

        // Leaving
        await call(CLIENT, 'DELETE', `/coaching/trainers/${id}`);
        assert.equal((await call(TRAINER, 'GET', `/coaching/clients/${id}`)).status, 404, 'leaving ends access');
        assert.equal((await prisma.trainerClient.findUnique({ where: { id } }))!.shareMeals, false);

        // Closing and purging an account
        await call(TRAINER, 'POST', '/coaching/clients', { personId: CLIENT, q: 'person' });
        await call(CLIENT, 'POST', `/coaching/trainers/${id}/accept`, { shares: { meals: true } });
        await handleDeletion(CLIENT, 'account.closed');
        assert.equal((await call(TRAINER, 'GET', `/coaching/clients/${id}`)).status, 404, 'closing the account ends access');
        await handleDeletion(CLIENT, 'account.purged');
        assert.equal(await prisma.trainerClient.count({ where: { clientId: CLIENT } }), 0);
        await handleDeletion(TRAINER, 'account.purged');
        assert.equal(await prisma.trainer.count({ where: { userId: TRAINER } }), 0);

        // Support Access list
        assert.equal((await call(OTHER, 'GET', '/support/users')).status, 403);
        assert.equal((await call(OTHER, 'GET', '/support/users', undefined, { superuser: true })).status, 403, 'the token claim is only for display');
        assert.equal((await call(OTHER, 'GET', '/support/users', undefined, { previewMode: true, syswiseToken: String(BOSS) })).status, 403, 'not during a support visit');
        const users = await call(BOSS, 'GET', '/support/users');
        assert.deepEqual(users.body.map((u: any) => u.id), [OTHER], 'only people who use HealthWise');

        // Who needs attention (Monday 7 December 2026)
        const on = (dates: string[], last: string | null, target: number | null, since = '2026-10-01') => summarise(dates, last, target, since, '2026-12-07');
        assert.equal(on(['2026-11-30', '2026-12-02', '2026-12-06'], '2026-12-06', 3).attention, null);
        assert.equal(on(['2026-12-06'], '2026-12-06', 3).attention, 'Missed 2 of 3 last week');
        assert.equal(on([], '2026-11-27', 3).attention, 'No workout for 10 days');
        assert.equal(on([], null, 3, '2026-12-05').attention, null, 'a new client gets a week');
        assert.equal(on([], null, 3).attention, 'No workouts yet');
        console.log('coaching: all checks passed');
    } finally { await clean(); server.close(); syswise.close(); }
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
