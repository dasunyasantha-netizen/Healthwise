// Run: npm run test:sessions   (needs the local healthwise database)
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../src/prisma';
import { purgeUser } from '../src/lib/accountDeletion';
import { plusDays } from '../src/lib/plans';
import { cleanHours, cleanWhen, now, overlaps } from '../src/lib/sessions';
import calendarRoutes from '../src/routes/calendarRoutes';
import coachRoutes from '../src/routes/coachRoutes';

const TRAINER = 990501, ANN = 990502, BEN = 990503, OTHER = 990504;
const ALL = [TRAINER, ANN, BEN, OTHER];
const ds = (n: number) => plusDays(now().date, n);
const clean = async () => { for (const id of ALL) await purgeUser(id); };
const EVERY = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map(d => [d, [['06:00', '10:00']]]));

async function main() {
    assert.match(process.env.DATABASE_URL || '', /@(localhost|127\.0\.0\.1)[:/]/, 'local database only');
    delete process.env.SYSWISE_SERVICE_KEY;

    assert.match(`${now().date} ${now().time}`, /^\d{4}-\d\d-\d\d \d\d:\d\d$/);
    assert.deepEqual(cleanHours({ 1: [['16:00', '20:00'], ['06:00', '10:00'], ['07:00', '08:00']], 2: [['10:00', '09:00']], 3: 'x', 9: [['06:00', '10:00']] }), { 1: [['06:00', '10:00'], ['16:00', '20:00']] });
    assert.equal(cleanWhen({ date: ds(1), time: '23:30' }, 60), null, 'ends the same day');
    const a = { date: ds(1), time: '07:00', minutes: 60 };
    assert.equal(overlaps(a, { ...a, time: '08:00' }), false, 'back to back is fine');
    assert.equal(overlaps(a, { ...a, time: '08:00' }, 15), true, 'but not with a break');

    const app = express();
    app.use(express.json());
    app.use('/coaching', coachRoutes);
    app.use('/calendar', calendarRoutes);
    const server = http.createServer(app);
    const base = await new Promise<string>(done => server.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));
    const call = async (as: number, method: string, path: string, body?: unknown) => {
        const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ userId: as }, process.env.JWT_SECRET!)}` }, body: body === undefined ? undefined : JSON.stringify(body) });
        return { status: res.status, body: await res.json().catch(() => null) as any };
    };
    const mine = async (as: number) => (await call(as, 'GET', '/coaching/my-sessions')).body.sessions as any[];
    const theirs = async () => (await call(TRAINER, 'GET', `/coaching/sessions?from=${ds(0)}&days=42`)).body;

    await clean();
    try {
        for (const userId of ALL) await prisma.session.create({ data: { userId, syswiseToken: 'x' } });
        for (const userId of [TRAINER, OTHER]) await prisma.trainer.create({ data: { userId, name: `Coach ${userId}`, freeUntil: new Date() } });
        const join = (trainerId: number, clientId: number, clientName: string) => prisma.trainerClient.create({ data: { trainerId, clientId, clientName, status: 'active', startedAt: new Date() } });
        const ann = await join(TRAINER, ANN, 'Ann Perera'), ben = await join(TRAINER, BEN, 'Ben Silva');
        const ask = (as: number, link: string, date: string, time: string, more = {}) => call(as, 'POST', `/coaching/trainers/${link}/sessions`, { date, time, ...more });
        const free = async (as: number, link: string, date: string) => (await call(as, 'GET', `/coaching/trainers/${link}/slots`)).body.days.find((d: any) => d.date === date)?.times.filter((t: any) => !t.taken).map((t: any) => t.time);

        // Nobody can ask before the trainer opens hours
        assert.equal((await call(ANN, 'GET', '/coaching/sessions')).status, 403, 'trainers only');
        assert.equal((await ask(ANN, ann.id, ds(1), '06:00')).status, 409);
        assert.equal((await call(ANN, 'GET', '/coaching')).body.trainers[0].booking, false);
        assert.equal((await call(TRAINER, 'PUT', '/coaching/sessions/hours', { minutes: 60, breakMinutes: 15, place: 'Sugathadasa', hours: EVERY })).status, 200);
        assert.equal((await call(ANN, 'GET', '/coaching')).body.trainers[0].booking, true);
        assert.deepEqual(await free(ANN, ann.id, ds(1)), ['06:00', '07:15', '08:30']);
        assert.equal((await call(BEN, 'GET', `/coaching/trainers/${ann.id}/slots`)).status, 404, 'only my own trainer link');

        // Asking, and what the other client sees
        assert.equal((await ask(ANN, ann.id, ds(1), '06:30')).status, 409, 'only offered times');
        assert.equal((await ask(ANN, ann.id, ds(40), '06:00')).status, 409, 'not too far ahead');
        assert.equal((await ask(ANN, ann.id, ds(1), '07:15', { note: 'Knee is better' })).status, 201);
        assert.equal((await ask(ANN, ann.id, ds(1), '07:15')).status, 409, 'not twice');
        assert.deepEqual(await free(BEN, ben.id, ds(1)), ['06:00', '07:15', '08:30'], 'a request blocks nobody else');
        assert.equal((await ask(BEN, ben.id, ds(1), '07:15')).status, 201);
        assert.equal((await call(TRAINER, 'GET', '/coaching')).body.requests, 2);

        // Accepting
        let t = await theirs();
        const [annAsk, benAsk] = t.waiting;
        assert.deepEqual([annAsk.clientName, annAsk.note, annAsk.clash], ['Ann Perera', 'Knee is better', null]);
        assert.equal((await call(OTHER, 'POST', `/coaching/sessions/${annAsk.id}/accept`)).status, 404);
        assert.equal((await call(ANN, 'POST', `/coaching/my-sessions/${annAsk.id}/accept`)).status, 404, 'a client cannot accept their own request');
        assert.equal((await call(TRAINER, 'POST', `/coaching/sessions/${annAsk.id}/accept`)).status, 200);
        assert.deepEqual((await mine(ANN)).map(s => [s.status, s.place, s.trainerId]), [['booked', 'Sugathadasa', ann.id]]);
        assert.deepEqual(await free(BEN, ben.id, ds(1)), ['06:00', '08:30']);
        t = await theirs();
        assert.equal(t.waiting[0].clash, 'Ann Perera');
        const clash = await call(TRAINER, 'POST', `/coaching/sessions/${benAsk.id}/accept`, {});
        assert.deepEqual([clash.status, clash.body.clash], [409, true]);

        // Another time, which the client accepts
        assert.equal((await call(TRAINER, 'POST', `/coaching/sessions/${benAsk.id}/offer`, { date: ds(1), time: '08:30' })).status, 200);
        assert.equal((await mine(BEN))[0].status, 'offered');
        assert.deepEqual(await free(ANN, ann.id, ds(1)), ['06:00'], 'an offered time is held');
        assert.equal((await call(TRAINER, 'POST', `/coaching/sessions/${benAsk.id}/accept`, {})).status, 404, 'the trainer cannot accept for them');
        assert.equal((await call(ANN, 'POST', `/coaching/my-sessions/${benAsk.id}/accept`)).status, 404);
        assert.equal((await call(BEN, 'POST', `/coaching/my-sessions/${benAsk.id}/accept`)).status, 200);

        // Asking to move keeps the old time until the trainer accepts
        assert.equal((await ask(ANN, ann.id, ds(2), '06:00', { movesId: benAsk.id })).status, 409, "not someone else's session");
        assert.equal((await ask(ANN, ann.id, ds(2), '06:00', { movesId: annAsk.id })).status, 201);
        assert.equal((await ask(ANN, ann.id, ds(2), '07:15', { movesId: annAsk.id })).status, 201);
        assert.deepEqual((await mine(ANN)).map(s => [s.date, s.time, s.status]), [[ds(1), '07:15', 'booked'], [ds(2), '07:15', 'requested']], 'a second try replaces the first');
        const move = (await theirs()).waiting[0];
        assert.deepEqual([move.moves.date, move.moves.time], [ds(1), '07:15']);
        assert.equal((await call(TRAINER, 'POST', `/coaching/sessions/${move.id}/accept`, {})).status, 200);
        assert.deepEqual((await mine(ANN)).map(s => [s.date, s.status]), [[ds(2), 'booked']]);

        // Closed days, and the limit on waiting requests
        await call(TRAINER, 'PUT', '/coaching/sessions/day-off', { date: ds(3), off: true });
        assert.equal(await free(ANN, ann.id, ds(3)), undefined);
        await call(TRAINER, 'PUT', '/coaching/sessions/day-off', { date: ds(3), off: false });
        for (const [n, status] of [[3, 201], [4, 201], [5, 201], [6, 201], [7, 201], [8, 409]]) assert.equal((await ask(ANN, ann.id, ds(n), '06:00')).status, status);
        for (const s of (await mine(ANN)).filter(x => x.status === 'requested')) assert.equal((await call(ANN, 'DELETE', `/coaching/my-sessions/${s.id}`)).status, 200);
        assert.equal((await theirs()).waiting.length, 0);

        // Weekly sessions the trainer books
        const add = (more = {}) => call(TRAINER, 'POST', '/coaching/sessions', { clientId: ben.id, date: ds(4), time: '17:00', weeks: 4, ...more });
        assert.equal((await add({ clientId: 'nope' })).status, 404);
        assert.equal((await add({ date: ds(-1) })).status, 409, 'not in the past');
        assert.equal((await add()).status, 201);
        assert.equal((await add({ clientId: ann.id, weeks: 1, date: ds(11) })).body.clash, true);
        assert.equal((await add({ clientId: ann.id, weeks: 1, date: ds(11), anyway: true })).status, 201, 'two people together');
        const weekly = (await mine(BEN)).filter(s => s.weekly);
        assert.deepEqual(weekly.map(s => s.date), [ds(4), ds(11), ds(18), ds(25)]);
        assert.equal((await call(TRAINER, 'PUT', `/coaching/sessions/${weekly[0].id}`, { date: ds(5), time: '17:00', place: 'Home' })).status, 200);
        assert.equal((await call(TRAINER, 'DELETE', `/coaching/sessions/${weekly[2].id}?later=1`)).status, 200);
        assert.deepEqual((await mine(BEN)).filter(s => s.weekly).map(s => [s.date, s.place]), [[ds(5), 'Home'], [ds(11), 'Sugathadasa']]);

        // The client's calendar
        const day = (await call(ANN, 'GET', `/calendar/day/${ds(2)}`)).body;
        assert.deepEqual(day.sessions.map((s: any) => [s.time, s.status, s.trainerName]), [['07:15', 'booked', `Coach ${TRAINER}`]]);
        const month = (await call(ANN, 'GET', `/calendar/month?year=${ds(2).slice(0, 4)}&month=${Number(ds(2).slice(5, 7))}`)).body;
        assert.equal(month.days[ds(2)].hasSession, true);

        // Leaving cancels what is coming
        await call(ANN, 'DELETE', `/coaching/trainers/${ann.id}`);
        assert.equal(await prisma.trainingSession.count({ where: { linkId: ann.id, status: { in: ['requested', 'offered', 'booked'] } } }), 0);
        assert.ok((await theirs()).sessions.every((s: any) => s.clientId === ben.id));
        console.log('sessions: all checks passed');
    } finally { await clean(); server.close(); }
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
