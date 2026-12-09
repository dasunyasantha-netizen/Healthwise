# SOLO1 — HealthWise: redeem a one-time SysWise launch code

Branch `dennis/healthwise-sso-launchcode`, commit `7ffc434` (not pushed, merged or deployed).

## What was done
- **New endpoint `POST /api/auth/syswise/exchange`** (`server/src/controllers/authController.ts` → `syswiseExchange`,
  registered in `server/src/routes/authRoutes.ts` next to `/sso-login`, mounted under `/api/auth`).
  In production that is `https://syswise.lk/healthwise-api/api/auth/syswise/exchange`.
  - Body `{ code }`. Codes are checked against `^[A-Za-z0-9_\-.~]{8,256}$` first. Anything else gets 400 and SysWise is not called.
  - Calls `POST {SYSWISE_API_URL}/api/auth/launch-code/exchange/` with header `X-Service-Key: $SYSWISE_SERVICE_KEY`
    and an 8 s timeout.
  - The returned SysWise JWT goes through **the same code `ssoLogin` uses**. That code was moved out of `ssoLogin`
    into `signInWithSyswise()` without changing what it does, and `ssoLogin` now just calls it. So identity
    still comes only from SysWise `/api/auth/profile/` (fail closed), the `Session` row is upserted, and the
    HealthWise JWT is minted exactly as before. `syswiseIdentity.ts` is untouched.
  - Extra check: if the exchange response's `user.id` is not the user that `/profile/` returns, the sign-in is refused (401).
  - Response: `{ token: <HealthWise JWT>, syswiseToken: <SysWise JWT>, user: { id, name, email, phone } }`.
  - Errors: SysWise 400/401/403 → 401 "This sign-in link has expired or was already used…". SysWise 5xx, network
    failure or timeout, a reply with no token, or `SYSWISE_SERVICE_KEY` not set → 503 "Sign-in is temporarily
    unavailable". SysWise's own error text goes to the server log only, never to the client.
- **Front end** (`src/App.tsx`, new `src/services/launchCode.ts`):
  - On boot, if the URL has `?launch_code=`, the app removes **only** that parameter from the URL (`replaceState`,
    so other parameters and the hash stay) and redeems the code.
  - It then stores `healthwise_token` (HealthWise JWT), `syswise_token` (SysWise JWT) and `healthwise_user`, and
    continues through the existing `bootstrapUser`.
  - The redeem request is shared per code, so React StrictMode's double effect in dev does not spend the
    single-use code twice. It uses a plain `fetch` rather than `api.ts`, because `api.ts` sends any 401 to the
    sign-in page.
  - If redeeming fails, the app clears the HealthWise session and shows the error with a "Sign in again" button.
    It deliberately does not redirect on its own: if the exchange kept failing (for example a wrong service
    key), an automatic redirect would bounce between HealthWise and SysWise forever.
  - The `?token=` path is unchanged and still works as a fallback.

## Results
| Check | Result |
|---|---|
| `cd server && npm run test:launch` (new `server/tests/launchCode.test.ts`, fake SysWise, DB upsert stubbed) | all 9 check groups pass |
| Mutation: user-id match check disabled | test fails (200 ≠ 401) → the test catches it; code restored |
| Server `tsc --noEmit` / `tsc` build | OK / OK |
| Web `tsc --noEmit` / `vite build` | OK / OK (`dist/` is gitignored, not committed) |

What the test covers: malformed codes (7 cases, no SysWise call); the success path (service-key header, body,
profile called with the exchanged JWT, HealthWise JWT claims, session upsert); SysWise 400/401/403 → 401;
SysWise 500 or a reply with no token → 503; profile 401 → 401, profile 500 → 503; `app_restrictions` → 403;
user-id mismatch → 401; key not set → 503; `sso-login` with `token` / `syswise_token` / nothing still behaves
as before; SysWise unreachable → 503.

## Settings and keys
- Env var: **`SYSWISE_SERVICE_KEY`** on the HealthWise server. `syswisePush.ts` already uses it. It must be
  registered on SysWise under the name `healthwise`. If it is not set, the exchange returns 503 and logs it.
- localStorage keys reused: `healthwise_token`, `healthwise_user` (same as the `?token=` path) and `syswise_token`
  (the shared SysWise key that `supportAccess.ts` already reads and writes).

## Not verified / open points
- **Not tested end to end against the real SysWise** (no SysWise running here and no real service key). The
  exchange contract was tested only against a fake server built from the order's description. Smoke-test on
  staging or production after deploying.
- Before switching the SysWise `/sso/healthwise` page to send codes, confirm on the server that
  `SYSWISE_SERVICE_KEY` is set and registered as `healthwise`.
- The front-end path was checked by typecheck and build only. It was not clicked through in a browser.
- The existing front end never read `?syswise_token=` from the URL. Only `?token=` (a HealthWise JWT) is handled
  there, and `syswise_token` is accepted only as a body field of `/sso-login`. Both are unchanged.
- Because HealthWise shares the syswise.lk origin, writing `syswise_token` replaces the SysWise shell's access
  token with a fresh one for the same user, the same way `supportAccess.ts`'s refresh already does.
- Not added: rate limiting on the exchange endpoint (HealthWise has no rate limiting anywhere; codes are
  single-use and expire in 60 s on SysWise).

## Recommended next
1. Deploy HealthWise with `SYSWISE_SERVICE_KEY` set, then switch the SysWise SSO page for HealthWise to `?launch_code=`.
2. Once every launcher sends codes, remove the `?token=` fallback in `App.tsx`.
