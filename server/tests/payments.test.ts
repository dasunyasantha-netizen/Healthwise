// Run: npm run test:payments   (needs the local healthwise database)
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { addMonths, format, parseISO } from 'date-fns';
import express from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../src/prisma';
import { purgeUser } from '../src/lib/accountDeletion';
import { plusDays } from '../src/lib/plans';
import { now } from '../src/lib/sessions';
import coachRoutes from '../src/routes/coachRoutes';
import supportRoutes from '../src/routes/supportRoutes';

const TRAINER = 990601, CLIENT = 990602, OTHER = 990603, BOSS = 990604;
const ALL = [TRAINER, CLIENT, OTHER, BOSS];
const today = now().date, month = today.slice(0, 7);
const before = (n: number) => format(addMonths(parseISO(`${month}-01`), -n), 'yyyy-MM');
const SLIP = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(200)]).toString('base64')}`;

/** Stands in for SysWise. A person's token is just their id. */
const syswise = http.createServer((req, res) => {
    const id = Number((req.headers.authorization || '').replace('Bearer ', ''));
    const known = ALL.includes(id) && req.url!.startsWith('/api/auth/profile/');
    res.writeHead(known ? 200 : 401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(known ? { id, first_name: 'Person', is_superuser: id === BOSS } : {}));
});
const listen = (s: http.Server) => new Promise<string>(done => s.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));
const clean = async () => { for (const id of ALL) await purgeUser(id); };

async function main() {
    assert.match(process.env.DATABASE_URL || '', /@(localhost|127\.0\.0\.1)[:/]/, 'local database only');
    delete process.env.SYSWISE_SERVICE_KEY;   // no real notifications
    process.env.SYSWISE_API_URL = await listen(syswise);
    const app = express();
    app.use(express.json({ limit: '10mb' }));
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
    const platform = await prisma.platformPay.findUnique({ where: { id: 1 } });

    await clean();
    try {
        for (const userId of ALL) await prisma.session.create({ data: { userId, syswiseToken: String(userId) } });
        await call(TRAINER, 'PUT', '/coaching/trainer', { name: 'Coach K' });
        await call(OTHER, 'PUT', '/coaching/trainer', { name: 'Other coach' });
        const link = await prisma.trainerClient.create({ data: { trainerId: TRAINER, clientId: CLIENT, clientName: 'Person C', status: 'active', startedAt: addMonths(new Date(), -5), monthlyFee: 12000, dueDay: 1 } });
        const list = async () => (await call(TRAINER, 'GET', '/coaching/payments')).body;
        const mine = async () => (await call(CLIENT, 'GET', '/coaching/my-payments')).body.trainers[0];
        const thisMonth = async () => (await list()).rows.find((r: any) => r.month === month);

        // Months
        let row = await thisMonth();
        assert.equal((await list()).rows.length, 1, 'starts at this month, not five months back');
        assert.deepEqual([row.amount, row.dueDate, row.left], [12000, today, 12000], 'never due before it was added');
        await list();
        assert.equal(await prisma.trainingMonth.count({ where: { linkId: link.id, month } }), 1, 'added once');
        assert.equal((await call(CLIENT, 'GET', '/coaching')).body.due[0].amount, 12000, 'Home mentions it');
        assert.equal((await call(CLIENT, 'GET', '/coaching/payments')).status, 403);

        // Where to pay
        assert.equal((await call(TRAINER, 'PUT', '/coaching/payments/payee', { bank: 'Test Bank' })).status, 400);
        assert.equal((await call(TRAINER, 'PUT', '/coaching/payments/payee', { bank: 'Test Bank', name: 'Coach K', account: '12ab567' })).status, 400);
        assert.equal((await call(TRAINER, 'PUT', '/coaching/payments/payee', { qr: 'data:image/svg+xml;base64,PHN2Zz4=' })).status, 400);
        assert.equal((await call(TRAINER, 'PUT', '/coaching/payments/payee', { qr: `data:image/png;base64,${Buffer.alloc(300, 60).toString('base64')}` })).status, 400, 'only real pictures');
        assert.equal((await call(TRAINER, 'PUT', '/coaching/payments/payee', { bank: 'Test Bank', name: 'Coach K', account: '1000 2000', qr: SLIP })).status, 200);
        assert.equal((await call(TRAINER, 'PUT', '/coaching/payments/payee', { bank: 'Test Bank', name: 'Coach K', account: '1000 2001' })).body.qr, SLIP, 'the QR stays');
        assert.equal((await mine()).payee.account, '1000 2001');
        const home = (await call(TRAINER, 'GET', '/coaching')).body;
        assert.ok(!('payAccount' in home.trainer));

        // The client pays part, with a slip
        const pay = (body: object, as = CLIENT) => call(as, 'POST', `/coaching/my-payments/${row.id}`, { method: 'bank', amount: 5000, ...body });
        assert.equal((await pay({}, OTHER)).status, 404);
        assert.equal((await pay({ amount: 12001 })).status, 400);
        assert.equal((await pay({ method: 'card' })).status, 400);
        assert.equal((await pay({ slip: 'data:text/html;base64,AAAA' })).status, 400);
        assert.equal((await pay({ slip: SLIP })).status, 201);
        row = await thisMonth();
        assert.deepEqual([row.sent, row.received, row.left, row.open], [5000, 0, 12000, 7000]);
        assert.equal((await call(TRAINER, 'GET', '/coaching')).body.toCheck, 1);
        const sent = row.payments[0].id;
        assert.equal((await call(TRAINER, 'GET', `/coaching/slips/${sent}`)).body.image, SLIP);
        assert.equal((await call(CLIENT, 'GET', `/coaching/slips/${sent}`)).status, 200);
        assert.equal((await call(OTHER, 'GET', `/coaching/slips/${sent}`)).status, 404, 'slips are private');
        assert.equal((await call(OTHER, 'POST', `/coaching/payments/${sent}/answer`, { received: true })).status, 409);
        assert.equal((await call(CLIENT, 'POST', `/coaching/payments/${sent}/answer`, { received: true })).status, 403, 'nobody confirms their own');
        assert.equal((await call(TRAINER, 'POST', `/coaching/payments/months/${row.id}/mark`, { amount: 1000, method: 'cash', paidOn: today })).status, 409, 'check the slip first');

        // Received, undone, refused, sent again
        const answer = (id: string, body: object) => call(TRAINER, 'POST', `/coaching/payments/${id}/answer`, body);
        const twice = await Promise.all([answer(sent, { received: true }), answer(sent, { received: false })]);
        assert.deepEqual(twice.map(t => t.status).sort(), [200, 409], 'answered once');
        if (twice[0].status !== 200) await prisma.clientPayment.update({ where: { id: sent }, data: { status: 'received' } });
        assert.equal((await call(CLIENT, 'DELETE', `/coaching/my-payments/${sent}`)).status, 409);
        assert.equal((await call(TRAINER, 'DELETE', `/coaching/payments/${sent}`)).status, 200);
        assert.equal((await thisMonth()).sent, 5000, 'back to be checked');
        assert.equal((await answer(sent, { received: false, reason: 'Not in my account' })).status, 200);
        assert.equal((await mine()).months.find((m: any) => m.month === month).payments[0].reason, 'Not in my account');
        const taps = await Promise.all([pay({ amount: 12000 }), pay({ amount: 12000 }), pay({ amount: 12000 })]);
        assert.equal(taps.filter(t => t.status === 201).length, 1, 'a double tap counts once');
        const again = (await thisMonth()).payments.find((p: any) => p.status === 'sent').id;
        assert.equal((await call(OTHER, 'DELETE', `/coaching/my-payments/${again}`)).status, 409);
        assert.equal((await call(CLIENT, 'DELETE', `/coaching/my-payments/${again}`)).status, 200);

        // The trainer marks it
        const mark = (body: object, as = TRAINER) => call(as, 'POST', `/coaching/payments/months/${row.id}/mark`, { amount: 4000, method: 'cash', paidOn: today, ...body });
        assert.equal((await mark({}, OTHER)).status, 404);
        assert.equal((await mark({ paidOn: plusDays(today, 1) })).status, 400);
        assert.equal((await mark({ amount: 12001 })).status, 409);
        assert.equal((await mark({})).status, 201);
        assert.equal((await thisMonth()).left, 8000);
        assert.equal((await call(TRAINER, 'PUT', `/coaching/payments/months/${row.id}`, { amount: 3000 })).status, 409);
        assert.equal((await call(TRAINER, 'PUT', `/coaching/payments/months/${row.id}`, { amount: 10000 })).status, 200);
        assert.equal((await mark({ amount: 6000 })).status, 201);
        assert.equal((await pay({})).status, 409, 'already paid');
        assert.equal((await call(TRAINER, 'POST', `/coaching/payments/months/${row.id}/remind`)).status, 503, 'no notifications here');

        // Changing the fee: paid months stay, missed ones keep the old fee, months without a fee are never charged
        await prisma.trainingMonth.update({ where: { id: row.id }, data: { month: before(3) } });
        const edit = (monthlyFee: number | null) => call(TRAINER, 'PUT', `/coaching/clients/${link.id}`, { monthlyFee, dueDay: 31 });
        await edit(15000);
        const amounts = async () => Object.fromEntries((await prisma.trainingMonth.findMany({ where: { linkId: link.id, month: { lte: month } } })).map(m => [m.month, m.amount]));
        assert.deepEqual(await amounts(), { [before(3)]: 10000, [before(2)]: 12000, [before(1)]: 12000, [month]: 15000 });
        await edit(null);
        assert.ok(!((await amounts())[month]));
        await prisma.trainingMonth.deleteMany({ where: { linkId: link.id, month: { in: [before(1), before(2)] } } });
        await edit(9000);
        assert.deepEqual(await amounts(), { [before(3)]: 10000, [month]: 9000 });
        assert.equal((await list()).rows.length, 1, 'older paid months are not in this month');

        // Leaving keeps receipts, hides bank details
        const now_ = await thisMonth();
        await call(CLIENT, 'POST', `/coaching/my-payments/${now_.id}`, { amount: 9000, method: 'qr' });
        await call(TRAINER, 'DELETE', `/coaching/clients/${link.id}`);
        const left = await mine();
        assert.deepEqual([left.active, left.payee, left.months.length], [false, null, 2]);
        assert.equal((await call(CLIENT, 'POST', `/coaching/my-payments/${now_.id}`, { amount: 1, method: 'qr' })).status, 404);
        const waiting = (await thisMonth()).payments[0].id;
        assert.equal((await answer(waiting, { received: true })).status, 200, 'a waiting slip can still be answered');

        // The HealthWise fee
        await prisma.platformPay.deleteMany({});
        await prisma.trainerClient.update({ where: { id: link.id }, data: { status: 'active', endedAt: null } });
        const fee = async () => (await list()).fee;
        assert.deepEqual([(await fee()).owed, (await fee()).bills.length], [0, 0], 'free at first');
        await prisma.trainer.update({ where: { userId: TRAINER }, data: { freeUntil: addMonths(parseISO(today), -1) } });
        let f = await fee();
        assert.equal(f.owed, f.bills.length * 200);
        assert.ok(f.bills.length >= 1);
        assert.deepEqual([f.canPay, f.paused], [false, false], 'nobody is paused before there is a way to pay');
        assert.equal((await call(TRAINER, 'POST', '/coaching/payments/fee', { slip: SLIP })).status, 409);
        assert.equal((await call(TRAINER, 'GET', '/support/fees')).status, 403);
        assert.equal((await call(BOSS, 'GET', '/support/fees', undefined, { previewMode: true })).status, 403);
        assert.equal((await call(TRAINER, 'PUT', '/support/fees/payee', { bank: 'X', name: 'X', account: '99999' })).status, 403);
        assert.equal((await call(BOSS, 'PUT', '/support/fees/payee', { bank: 'Test Bank', name: 'Pickiti', account: '55555' })).status, 200);
        assert.equal((await fee()).paused, false, 'full time to pay from now');
        await prisma.platformPay.update({ where: { id: 1 }, data: { since: addMonths(new Date(), -3) } });
        assert.equal((await fee()).paused, true);
        assert.equal((await call(TRAINER, 'POST', '/coaching/clients', { personId: OTHER, q: 'person' })).status, 402);
        assert.equal((await call(TRAINER, 'POST', '/coaching/plans', {})).status, 402);
        assert.equal((await call(TRAINER, 'POST', '/coaching/payments/fee', {})).status, 400);
        assert.equal((await call(TRAINER, 'POST', '/coaching/payments/fee', { slip: SLIP })).status, 200);
        f = await fee();
        assert.deepEqual([f.owed, f.paused, f.bills[0].status], [0, false, 'sent']);
        const check = async () => (await call(BOSS, 'GET', '/support/fees')).body.toCheck.find((x: any) => x.trainerName === 'Coach K');
        let c = await check();
        assert.equal(c.amount, f.bills.length * 200, 'one slip, all its months');
        assert.equal((await call(BOSS, 'GET', `/support/fees/${c.slipId}/slip`)).body.image, SLIP);
        assert.equal((await call(BOSS, 'POST', `/support/fees/${c.slipId}/answer`, { paid: false, reason: 'Not found' })).status, 200);
        assert.equal((await fee()).bills[0].reason, 'Not found');
        await call(TRAINER, 'POST', '/coaching/payments/fee', { slip: SLIP });
        c = await check();
        assert.equal((await call(BOSS, 'POST', `/support/fees/${c.slipId}/answer`, { paid: true })).status, 200);
        assert.equal((await call(BOSS, 'POST', `/support/fees/${c.slipId}/answer`, { paid: false })).status, 409);
        assert.equal((await fee()).bills[0].status, 'paid');

        await clean();
        assert.equal(await prisma.payImage.count({ where: { userId: { in: ALL } } }), 0, 'slips go with the account');
        console.log('payments: all checks passed');
    } finally {
        await clean();
        await prisma.platformPay.deleteMany({});
        if (platform) await prisma.platformPay.create({ data: platform });
        server.close(); syswise.close();
    }
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
