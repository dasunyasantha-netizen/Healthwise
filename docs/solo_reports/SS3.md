# SS3 – HealthWise: staging must not point at the live site

Branch `dennis/fixed-addresses`, commit `37b965f` (code) + this report. Nothing pushed or deployed.

## What changed

| File | Change |
|---|---|
| `index.html` | `<script src="https://syswise.lk/pickiti/display.js">` → `<script src="/pickiti/display.js">` (page's own origin). |
| `vite.config.ts` | Dev server proxies only `/pickiti/display.js` to SysWise on `http://localhost:3100`. Production config unchanged. |
| `src/services/launchSource.ts` | `safeLauncherOrigin(value, ownOrigin = window.location.origin)` also accepts `https://staging.syswise.lk`, only when the page's own origin is exactly that (full-origin compare). Live and local rules unchanged. The fallback (`launcherHomeUrl`) already used the page's own origin off-localhost, so no change was needed there. |
| `tests/launchSource.test.ts` | New. Live page refuses staging; staging page accepts staging; both refuse `https://staging.syswise.lk.evil.com`, `https://evil-staging.syswise.lk`, `http://staging.syswise.lk`, `https://staging.syswise.lk:8443`; a look-alike page origin does not unlock staging; Back to Pickiti on staging → `https://staging.syswise.lk/pickiti`, on live unchanged even with a stored staging origin. |
| `tests/fixedAddresses.test.ts` | New guard. Scans `index.html`, `vite.config.ts`, `src/`, `public/`, `server/src/` for `https://syswise.lk` / `www.` / `//syswise.lk`. Explicit allow-list (file + exact line fragment + reason): canonical link, JSON-LD (`index.html`), CORS default list (`server/src/index.ts`, overridden by `CORS_ORIGINS`). Unused allow-list entries also fail. |
| `package.json` | New `npm test` (`node --test` on the two files above; Node 24 strips the TS types, no new dependency). The repo had no front-end test command before. |

No CSP exists in the repo. The service worker (vite-plugin-pwa `generateSW`; `public/sw.js`) never named the old address; `display.js` is not precached and is outside `/healthwise/`.

## Results

- `npm test`: 9 pass, 0 fail. Mutation check: putting the old `display.js` address back fails 2 tests; replacing the staging rule with a suffix match fails 4 tests.
- `npx tsc --noEmit` (front end): exit 0. `server`: `tsc --noEmit` exit 0, `npm run build` exit 0.
- `npm run build`: exit 0. `dist/index.html:11` is exactly `<script src="/pickiti/display.js"></script>` (no `/healthwise/` prefix, not bundled). The only `https://syswise.lk` left in `dist/` are the canonical link and JSON-LD. Vite prints a harmless notice that the classic script "can't be bundled without type=module", which is intended.
- Dev server (port 3799, SysWise **not** running): `/` 200, `/src/main.tsx` 200, `/pickiti/display.js` 500 in 0.47 s (proxy ECONNREFUSED); a classic script failing does not stop the app. With a stand-in server on :3100 the proxy returns its file (200). Checked over HTTP, not in a browser.

Evidence: `.ai-workspace/solo/evidence/` (baseline-*, after-*, dev-server.txt; not committed).

## Known failures that were there before (unchanged)

- `server: npm run test:launch` fails `400 !== 401` at `tests/launchCode.test.ts:88`: commit `8487a2d` changed the endpoint to 400/403 but the test still expects 401. Not touched (outside SS3).
- `server: test:deletion/coaching/plans/fields/sessions/payments/live` need a local database (`DATABASE_URL`, no `server/.env` in the worktree); they stop at their "local database only" guard. Not run.

## Environment-overridable defaults that still point at https://syswise.lk (step 4)

- `server/src/index.ts:26-27` – `CORS_ORIGINS` default `https://syswise.lk,https://www.syswise.lk,http://localhost:3100,http://localhost:3700,http://127.0.0.1:3700`. Staging's front end and API share one origin, so same-origin calls work even if staging is not listed; if staging's `.env` sets `CORS_ORIGINS`, it must not list the live origins only by mistake, and it **replaces** (not extends) the default list.

No other runtime default points at the live site (`SYSWISE_API_URL` defaults to `http://localhost:8000`).

## Questions / notes

- `server/.env.example` describes `CORS_ORIGINS` as "Extra allowed browser origins", but the code replaces the default list. Left as is (the order only asks this for paywise/restaurant); worth a one-line doc fix later.
- `deploy.sh`/`deploy.ps1` and the docs print live URLs; they are deploy scripts/docs and allowed.
