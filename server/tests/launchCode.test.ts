// Run: npm run test:launch   (no database: the session upsert is stubbed; SysWise is faked)
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import jwt from 'jsonwebtoken';

const listen = (server: http.Server) =>
    new Promise<string>(done => server.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));

// A fake SysWise: the exchange endpoint and the profile endpoint, steered per test.
const sys = {
    exchange: { status: 200, body: {} as any },
    profile: { status: 200, body: {} as any },
    seen: [] as { path: string; key?: string; auth?: string; body?: any }[],
};

async function main() {
    const fake = http.createServer((req, res) => {
        let raw = '';
        req.on('data', c => { raw += c; });
        req.on('end', () => {
            const body = raw ? JSON.parse(raw) : undefined;
            sys.seen.push({ path: req.url || '', key: req.headers['x-service-key'] as string, auth: req.headers.authorization, body });
            const answer = req.url === '/api/auth/launch-code/exchange/' && req.method === 'POST' ? sys.exchange
                : req.url === '/api/auth/profile/' ? sys.profile : { status: 404, body: { error: 'nope' } };
            res.writeHead(answer.status, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(answer.body));
        });
    });
    process.env.SYSWISE_API_URL = await listen(fake);
    process.env.JWT_SECRET = 'test-secret';
    process.env.SYSWISE_SERVICE_KEY = 'test-service-key';

    // Imported after the env is set: the controller reads SYSWISE_API_URL at load.
    const prisma = (await import('../src/prisma')).default;
    const upserts: any[] = [];
    Object.defineProperty(prisma, 'session', { value: { upsert: async (args: any) => { upserts.push(args); return {}; } } });
    const authRoutes = (await import('../src/routes/authRoutes')).default;

    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRoutes);
    const server = http.createServer(app);
    const base = await listen(server);
    const post = async (path: string, body: unknown) => {
        const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        return { status: res.status, body: await res.json().catch(() => null) as any };
    };
    const exchange = (code: unknown) => post('/api/auth/syswise/exchange', { code });
    const reset = () => {
        sys.seen.length = 0; upserts.length = 0;
        sys.exchange = { status: 200, body: { token: 'sys.jwt.ann', user: { id: 4201, username: 'ann' } } };
        sys.profile = { status: 200, body: { id: 4201, first_name: 'Ann', last_name: 'Lee', username: 'ann', email: 'ann@example.test', phone: '0770000000', is_superuser: false } };
    };
    const CODE = 'Abc_123-xyz.~LaunchCode';

    // 1. Malformed codes never reach SysWise.
    reset();
    for (const bad of [undefined, '', 'short', 'has space in it', 'x'.repeat(300), 12345678, { code: 'x' }]) {
        const r = await exchange(bad);
        assert.equal(r.status, 400, `bad code ${JSON.stringify(bad)}`);
    }
    assert.equal(sys.seen.length, 0, 'no SysWise calls for malformed codes');

    // 2. Happy path: code redeemed with the service key, identity from /profile/, HealthWise token minted.
    reset();
    let r = await exchange(CODE);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(sys.seen.map(s => s.path), ['/api/auth/launch-code/exchange/', '/api/auth/profile/']);
    assert.equal(sys.seen[0].key, 'test-service-key');
    assert.deepEqual(sys.seen[0].body, { code: CODE });
    assert.equal(sys.seen[1].auth, 'Bearer sys.jwt.ann', 'identity checked with the exchanged JWT');
    assert.equal(r.body.syswiseToken, 'sys.jwt.ann');
    assert.deepEqual(r.body.user, { id: 4201, name: 'Ann Lee', email: 'ann@example.test', phone: '0770000000' });
    const claims: any = jwt.verify(r.body.token, 'test-secret');
    assert.equal(claims.userId, 4201);
    assert.equal(claims.syswiseToken, 'sys.jwt.ann');
    assert.equal(claims.previewMode, false);
    assert.equal(upserts.length, 1);
    assert.deepEqual(upserts[0].create, { userId: 4201, syswiseToken: 'sys.jwt.ann' });

    // 3. Used/expired code (SysWise 400/401/403) -> 401 with a plain message, no session.
    for (const status of [400, 401, 403]) {
        reset();
        sys.exchange = { status, body: { error: 'Invalid or expired code' } };
        r = await exchange(CODE);
        assert.equal(r.status, 401, `SysWise ${status}`);
        assert.match(r.body.error, /expired or was already used/);
        assert.equal(r.body.token, undefined);
        assert.equal(upserts.length, 0);
    }

    // 4. SysWise broken -> 503; answer without a token -> 503.
    reset();
    sys.exchange = { status: 500, body: { error: 'boom' } };
    assert.equal((await exchange(CODE)).status, 503);
    reset();
    sys.exchange = { status: 200, body: { user: { id: 4201 } } };
    assert.equal((await exchange(CODE)).status, 503);

    // 5. Identity still comes only from /profile/ and fails closed.
    reset();
    sys.profile = { status: 401, body: { detail: 'bad token' } };
    r = await exchange(CODE);
    assert.equal(r.status, 401);
    assert.equal(upserts.length, 0);
    reset();
    sys.profile = { status: 500, body: {} };
    assert.equal((await exchange(CODE)).status, 503);
    reset();
    sys.profile.body.app_restrictions = ['healthwise'];
    assert.equal((await exchange(CODE)).status, 403);

    // 6. Exchanged user must match the profile user.
    reset();
    sys.exchange.body.user.id = 9999;
    r = await exchange(CODE);
    assert.equal(r.status, 401);
    assert.equal(upserts.length, 0);

    // 7. No service key configured -> 503 without calling SysWise.
    reset();
    delete process.env.SYSWISE_SERVICE_KEY;
    assert.equal((await exchange(CODE)).status, 503);
    assert.equal(sys.seen.length, 0);
    process.env.SYSWISE_SERVICE_KEY = 'test-service-key';

    // 8. The existing token-in-body sign-in is unchanged.
    reset();
    r = await post('/api/auth/sso-login', { token: 'sys.jwt.ann' });
    assert.equal(r.status, 200);
    assert.equal((jwt.verify(r.body.token, 'test-secret') as any).userId, 4201);
    assert.equal(r.body.syswiseToken, undefined);
    reset();
    r = await post('/api/auth/sso-login', { syswise_token: 'sys.jwt.ann' });
    assert.equal(r.status, 200);
    reset();
    assert.equal((await post('/api/auth/sso-login', {})).status, 400);

    // 9. SysWise unreachable -> 503.
    reset();
    fake.close();
    fake.closeAllConnections();
    await new Promise(done => fake.once('close', done));
    assert.equal((await exchange(CODE)).status, 503);

    server.close();
    console.log('launch code exchange: all checks passed');
}

main().catch(e => { console.error(e); process.exit(1); }).then(() => process.exit(0));
