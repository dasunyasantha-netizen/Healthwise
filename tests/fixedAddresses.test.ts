// Run: npm test
// Guard: runtime code must not call, load or redirect to a fixed live SysWise address
// (https://syswise.lk or https://www.syswise.lk). Staging serves the same paths on its own
// origin, so a fixed live address would send staging users to the live site.
// Docs, tests, deploy scripts and .env.example are not runtime code and are not scanned.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Runtime code: the page, its build config, the front end, its public files and the API server.
const SCAN_FILES = ['index.html', 'vite.config.ts'];
const SCAN_DIRS = ['src', 'public', 'server/src'];
const SCAN_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|html|json|css)$/;

const FIXED_LIVE = /(?:https?:)?\/\/(?:www\.)?syswise\.lk(?![\w.-])/i;

// Each allowed line: file + a piece of that line + why it is allowed. Keep this short.
const ALLOWED: { file: string; line: string; reason: string }[] = [
  {
    file: 'index.html',
    line: '<link rel="canonical" href="https://syswise.lk/healthwise/" />',
    reason: 'canonical SEO link; the canonical address is the live site on purpose',
  },
  {
    file: 'index.html',
    line: '{"@context":"https://schema.org","@type":"SoftwareApplication","name":"HealthWise","url":"https://syswise.lk/healthwise/"',
    reason: 'JSON-LD structured data for search engines',
  },
  {
    file: 'server/src/index.ts',
    line: "|| 'https://syswise.lk,https://www.syswise.lk,http://localhost:3100,",
    reason: 'CORS origin allow-list default; CORS_ORIGINS in the environment overrides it',
  },
];

function runtimeFiles(): string[] {
  const out = SCAN_FILES.filter((f) => fs.existsSync(path.join(ROOT, f)));
  for (const dir of SCAN_DIRS) {
    const abs = path.join(ROOT, dir);
    if (!fs.existsSync(abs)) continue;
    for (const rel of fs.readdirSync(abs, { recursive: true }) as string[]) {
      const file = path.join(dir, rel).split(path.sep).join('/');
      if (file.includes('node_modules/')) continue;
      if (SCAN_EXT.test(file) && fs.statSync(path.join(ROOT, file)).isFile()) out.push(file);
    }
  }
  return out;
}

test('runtime code has no fixed live SysWise address outside the allow-list', () => {
  const used = new Set<number>();
  const offending: string[] = [];
  const files = runtimeFiles();
  assert.ok(files.includes('src/services/launchSource.ts'), 'scanner found the front-end sources');
  assert.ok(files.includes('server/src/index.ts'), 'scanner found the server sources');
  for (const file of files) {
    const lines = fs.readFileSync(path.join(ROOT, file), 'utf8').split(/\r?\n/);
    lines.forEach((text, i) => {
      if (!FIXED_LIVE.test(text)) return;
      const hit = ALLOWED.findIndex((a) => a.file === file && text.includes(a.line));
      if (hit === -1) offending.push(`${file}:${i + 1}: ${text.trim()}`);
      else used.add(hit);
    });
  }
  assert.deepEqual(offending, [], 'fixed https://syswise.lk address in runtime code; use the page origin or an env-overridable default');
  const stale = ALLOWED.filter((_, i) => !used.has(i)).map((a) => `${a.file}: ${a.line}`);
  assert.deepEqual(stale, [], 'allow-list entries that no longer match anything; remove them');
});

test('index.html loads display.js from the page origin', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /<script src="\/pickiti\/display\.js"><\/script>/);
});

test('the guard pattern catches the forms it should', () => {
  for (const bad of ['https://syswise.lk/pickiti/display.js', "fetch('https://www.syswise.lk/api')", 'src="//syswise.lk/x"', 'HTTPS://SYSWISE.LK']) {
    assert.ok(FIXED_LIVE.test(bad), bad);
  }
  for (const ok of ['https://staging.syswise.lk/pickiti', "hostname === 'syswise.lk'", 'https://syswise.lk.example.com']) {
    assert.ok(!FIXED_LIVE.test(ok), ok);
  }
});
