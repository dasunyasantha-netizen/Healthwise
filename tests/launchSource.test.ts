// Run: npm test   (Node's own test runner; Node strips the TypeScript types)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeLauncherOrigin, launcherHomeUrl, STAGING_ORIGIN } from '../src/services/launchSource.ts';

const LIVE = 'https://syswise.lk';
const LOOKALIKES = [
  'https://staging.syswise.lk.evil.com',
  'https://evil-staging.syswise.lk',
  'http://staging.syswise.lk',
  'https://staging.syswise.lk:8443',
];

test('a live page accepts live and local launchers, as before', () => {
  assert.equal(safeLauncherOrigin('https://syswise.lk/pickiti', LIVE), LIVE);
  assert.equal(safeLauncherOrigin('https://www.syswise.lk', LIVE), 'https://www.syswise.lk');
  assert.equal(safeLauncherOrigin('http://localhost:3100', LIVE), 'http://localhost:3100');
  assert.equal(safeLauncherOrigin('http://127.0.0.1:3100', LIVE), 'http://127.0.0.1:3100');
  assert.equal(safeLauncherOrigin('http://localhost:3101', LIVE), null);
  assert.equal(safeLauncherOrigin('http://syswise.lk', LIVE), null);
  assert.equal(safeLauncherOrigin('not a url', LIVE), null);
  assert.equal(safeLauncherOrigin('', LIVE), null);
});

test('a live page refuses staging as a launcher', () => {
  assert.equal(safeLauncherOrigin(STAGING_ORIGIN, LIVE), null);
  assert.equal(safeLauncherOrigin(`${STAGING_ORIGIN}/pickiti`, LIVE), null);
  assert.equal(safeLauncherOrigin(STAGING_ORIGIN, 'https://www.syswise.lk'), null);
  assert.equal(safeLauncherOrigin(STAGING_ORIGIN, 'http://localhost:3700'), null);
  assert.equal(safeLauncherOrigin(STAGING_ORIGIN, ''), null);
});

test('a staging page accepts staging (exact origin only)', () => {
  assert.equal(STAGING_ORIGIN, 'https://staging.syswise.lk');
  assert.equal(safeLauncherOrigin(STAGING_ORIGIN, STAGING_ORIGIN), STAGING_ORIGIN);
  assert.equal(safeLauncherOrigin(`${STAGING_ORIGIN}/pickiti?x=1`, STAGING_ORIGIN), STAGING_ORIGIN);
});

test('staging look-alikes are refused on live and on staging pages', () => {
  for (const own of [LIVE, STAGING_ORIGIN]) {
    for (const bad of LOOKALIKES) {
      assert.equal(safeLauncherOrigin(bad, own), null, `${bad} on ${own}`);
    }
  }
  // A page whose own origin merely looks like staging does not unlock staging.
  for (const own of LOOKALIKES) {
    assert.equal(safeLauncherOrigin(STAGING_ORIGIN, own), null, `staging on ${own}`);
  }
});

function withPage(origin: string, stored: Record<string, string>, run: () => void) {
  const url = new URL(origin);
  const g = globalThis as any;
  const before = { window: g.window, localStorage: g.localStorage };
  g.window = { location: { origin: url.origin, hostname: url.hostname, search: '' } };
  g.localStorage = {
    getItem: (k: string) => (k in stored ? stored[k] : null),
    setItem: (k: string, v: string) => { stored[k] = v; },
  };
  try { run(); } finally { g.window = before.window; g.localStorage = before.localStorage; }
}

test('Back to Pickiti on staging goes to staging, never to live', () => {
  withPage('https://staging.syswise.lk/healthwise/', {}, () => {
    assert.equal(launcherHomeUrl('pickiti'), 'https://staging.syswise.lk/pickiti');
  });
  withPage('https://staging.syswise.lk/healthwise/', { healthwise_launcher_origin: STAGING_ORIGIN }, () => {
    assert.equal(launcherHomeUrl('pickiti'), 'https://staging.syswise.lk/pickiti');
    assert.equal(launcherHomeUrl('syswise'), 'https://staging.syswise.lk/apps');
  });
});

test('Back to Pickiti on live is unchanged and ignores a stored staging origin', () => {
  withPage('https://syswise.lk/healthwise/', {}, () => {
    assert.equal(launcherHomeUrl('pickiti'), 'https://syswise.lk/pickiti');
  });
  withPage('https://syswise.lk/healthwise/', { healthwise_launcher_origin: STAGING_ORIGIN }, () => {
    assert.equal(launcherHomeUrl('pickiti'), 'https://syswise.lk/pickiti');
  });
  withPage('http://localhost:3700/', {}, () => {
    assert.equal(launcherHomeUrl('pickiti'), 'http://localhost:3100/pickiti');
  });
});
