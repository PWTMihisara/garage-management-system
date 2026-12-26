# Authentication and authorization — issue #8

## Delivered behavior

The React application opens with sign-in and customer-registration screens. A
successful login or registration opens the workspace; its header shows the user's
name/role and a sign-out button. Loading, connection failure, field validation,
invalid credentials, rate limiting and logout errors have visible states.
Credentials are never stored in browser localStorage or sessionStorage.

Public registration accepts only `fullName`, `email`, `phone` and `password` and
creates the `customer` role. Unknown input fields, including `role`, `userId`,
`active` and `passwordHash`, are rejected. Passwords are 12–128 characters on
registration. Names/emails are trimmed, emails are lowercased, and phone separators
are removed before validation. Password characters are preserved exactly.

User creation, linked customer-profile creation and session replacement commit in
one MongoDB transaction. An existing walk-in profile is never linked by matching
its email. The minimal customer model and registration service under
`server/src/modules/customers/` are integration dependencies for issue #1; customer
CRUD, archival and job/booking business rules are not delivered by this task.

## Endpoints

All paths start with `/api/v1`. JSON success/error envelopes follow the shared API
contract. Authentication responses never contain password hashes or session IDs.

| Method and route      | Result                                                                       |
| --------------------- | ---------------------------------------------------------------------------- |
| `GET /auth/csrf`      | Establish/reuse an anonymous or signed-in session; `{ data: { csrfToken } }` |
| `POST /auth/register` | Public + session/CSRF/Origin; `201 { data: { user, csrfToken } }`            |
| `POST /auth/login`    | Public + session/CSRF/Origin; `200 { data: { user, csrfToken } }`            |
| `GET /auth/me`        | Signed in; `{ data: { id, role, displayName, customerId? } }`                |
| `POST /auth/logout`   | Signed in + CSRF/Origin, empty JSON object; `204`                            |
| `GET /auth/mechanics` | Admin only; active `{ id, displayName }` options                             |

Registration conflicts return `409 ACCOUNT_CONFLICT`. Incorrect credentials,
unknown emails and disabled accounts use the same `401 INVALID_CREDENTIALS`
message. Missing sessions use `401 UNAUTHENTICATED`; role failures use `403
FORBIDDEN`; failed mutation verification uses `403 CSRF_INVALID`; excessive
attempts use `429 RATE_LIMITED` and a `Retry-After` header.

The health/readiness endpoints remain public and do not access or create auth
sessions. All other `/api/v1` routes receive the auth context. Future feature
routers must additionally use `requireAuth(...)` and appropriate record guards.

## Session and password design

- Node.js's asynchronous scrypt uses `N=131072`, `r=8`, `p=1`, a fresh random salt
  per password, and a constant-time hash comparison. At most two scrypt operations
  run concurrently in each process; saturation returns `429 AUTH_BUSY`.
- Session cookies hold a random 256-bit opaque token. MongoDB stores only its
  SHA-256 lookup hash, not the raw bearer token. A separate random CSRF token is
  bound to each session.
- Local cookies use `garage.sid`, `HttpOnly`, `SameSite=Lax` and `Path=/`.
  Production uses `__Host-garage.sid` with `Secure` and requires explicit HTTPS
  `APP_ORIGINS`. Production therefore needs an HTTPS origin; Compose is local-only.
- Login and registration replace the previous session and CSRF token atomically.
  A consumed anonymous session cannot be exchanged again. Logout removes the
  session from MongoDB and clears the cookie.
- Idle expiry is 30 minutes, absolute expiry is eight hours. The server checks
  both on every session lookup, independently of MongoDB's eventual TTL cleanup.
  Activity extends idle expiry but cannot extend the absolute deadline.
  The browser cookie expires at the absolute deadline; server-side idle checks
  remain authoritative. Ordinary reads do not rewrite the cookie, so a slow
  response cannot replace a newly rotated token with an older cookie.
- Active account and nonarchived customer-profile status are checked on every
  authenticated lookup; a disabled account or archived profile loses access.
- Each account has at most five active sessions. A transactional user write
  serializes concurrent logins before oldest-session eviction.

These use established APIs and parameter guidance:
[Node.js crypto](https://nodejs.org/api/crypto.html#cryptoscryptpassword-salt-keylen-options-callback),
[OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
and [OWASP sessions](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

## Origin, CSRF and abuse protection

`APP_ORIGINS` is a comma-separated list of exact origins (no wildcard, paths or
trailing slash). Development defaults allow `http://localhost:5173` and
`http://127.0.0.1:5173`. The browser uses the Vite same-origin proxy; the API does
not enable credentialed cross-origin responses.

Every POST/PUT/PATCH/DELETE API request must carry an allowed `Origin`, the current
session's `X-CSRF-Token`. Any request body must use `Content-Type: application/json`;
bodyless DELETE requests are allowed. The frontend
replaces the CSRF token after login/registration and sends cookies using
`credentials: 'include'`. Protected writes are never automatically replayed after
an error. Logout alone can retry once after refreshing a stale CSRF token.

MongoDB-backed fixed-window counters enforce 30 login attempts per source IP and
10 per normalized email in 15 minutes, 10 registrations per IP/hour, and 60 CSRF
bootstrap calls per IP/15 minutes. Counter keys are hashed. Counters persist across
application restarts. `trust proxy` remains disabled, so arbitrary forwarded IP
headers are not trusted. Behind a reverse proxy, its users share that proxy's IP
budget unless a reviewed trusted-proxy configuration is introduced.

## Role and module handoff

Use `requireAuth('admin')`, `requireAuth('mechanic', 'admin')`, or `requireAuth()`
from `server/src/middleware/auth.js`. `assertCustomerScope(user, customerId)` allows
an admin or the owning customer; `assertMechanicAssignment(user, mechanicId)`
allows an admin or the assigned mechanic. Inaccessible records return a generic 404. Future modules derive the customer's scope from `req.user.customerId`, never
from a caller-supplied ownership field, and enforce their business permissions.

`createAuthModule` exports `auth.events`, `auth.resolveSession` and
`auth.revokeUserSessions`. Session rotation, logout, explicit revocation and
observed expiry/deactivation emit `sessionRevoked` with the stored session hash.
The real-time owner (#9) must connect this hook to disconnection, authenticate
handshakes, revalidate each message, enforce connection limits and schedule expiry
disconnects. Socket.IO and an actual live-socket disconnection demonstration are
not part of this implementation; no transport is installed yet.

Frontend modules use `useAuth().request(path, options)` for protected API calls;
it attaches the in-memory CSRF token and returns to sign-in on a 401. The original
`api` helper remains available for public health checks. Client-side gating is
presentation only; the server's role/ownership checks remain authoritative.

## Demo admin and mechanic accounts

Public registration cannot create staff accounts. Set explicit fictional seed
inputs in the ignored `server/.env` file, choosing your own passwords:

```dotenv
SEED_ADMIN_EMAIL=admin@example.test
SEED_ADMIN_NAME=Demo Admin
SEED_ADMIN_PASSWORD=
SEED_MECHANIC_EMAIL=mechanic@example.test
SEED_MECHANIC_NAME=Demo Mechanic
SEED_MECHANIC_PASSWORD=
```

Fill in the password values (12–128 characters) before running:

```sh
npm --prefix server run seed:auth
```

Supply all three inputs for each requested role. The seed inserts accounts in a
transaction, has no built-in passwords and never promotes an existing user or
overwrites credentials. An existing email fails the seed safely. Do not commit
real seed credentials. The script does not print passwords.

## Run and verify

No new npm dependencies were added. Existing lockfiles remain applicable. Rebuild
the running development images after checking out this source:

```sh
docker compose up --build -d --wait
npm run check
npm run test:apps
npm run build
npm run test:db
```

Default API tests include auth middleware/router HTTP tests using a test-only
repository, pure session/permission/validation tests, and real scrypt checks. They
run without MongoDB. `npm --prefix server run test:auth:unit` runs only the pure
auth tests without opening HTTP ports. Client tests cover initialization, token
replacement, failure handling, cancellation and logout recovery.

`test:db` additionally uses a generated `garage_auth_test_*` database to test real
registration/profile transactions, duplicate-email rollback, failed-profile
rollback, password login/session rotation, concurrent session caps, one-time
session exchange and atomic rate-limit increments. Only that generated test
database is dropped; application records are untouched. The existing foundation
transaction test still uses its own generated collection. MongoDB replica-set
access is mandatory; missing access fails rather than silently skipping tests.

Manual browser checks: create a fictional customer, confirm its name/role in the
workspace, reload while signed in, sign out, reject a wrong password, and sign in
again. Seed staff explicitly to verify admin and mechanic identities. Verify
forbidden access through the API as well as the UI. No email delivery, password
reset, MFA, business CRUD or actual WebSocket transport is claimed.

### Verification status

The editing shell cannot bind HTTP ports or access Docker/MongoDB. The user
subsequently supplied successful terminal results for the rebuilt Node.js 22
containers, complete application tests, frontend build and real MongoDB suites.
These runtime results resolve the earlier environment blockers. A browser
screenshot also shows a signed-in customer workspace with API/database connected.
The user also confirmed that reload, sign-out, wrong-password rejection and
re-login all work correctly in the browser. Implementation and acceptance
verification for #8 are complete. The optional staff seed/browser demonstration
has not been separately reported; staff roles and access guards are covered by
the passing automated tests. No independent security review is claimed.

Observed checks on 26 December 2026 (runtime results supplied by the user):

| Check                                           | Result                                                            |
| ----------------------------------------------- | ----------------------------------------------------------------- |
| Root lint/format/hygiene and policy tests       | Passed; 20 policy tests                                           |
| Auth unit tests                                 | Passed; 17 tests including real scrypt verification               |
| Runtime configuration tests                     | Passed; 6 tests                                                   |
| Client tests                                    | Passed; 16 tests                                                  |
| Frontend production build                       | Passed with Vite 8.2.6                                            |
| Default API test suite                          | Passed; all 35 server tests, including the HTTP tests             |
| Complete application test command               | Passed; 35 server plus 16 client tests (51 total)                 |
| Real database suites                            | Passed; all 10 tests, including auth transactions and concurrency |
| Docker Compose rebuild                          | Passed; client, API and MongoDB all healthy                       |
| Browser customer workspace                      | Observed in user screenshot; customer role and connected services |
| Browser reload/logout/invalid password/re-login | User confirmed all checks work correctly                          |
| Dependency lockfile trees                       | Valid; no dependency changes introduced                           |

No commit, push or issue closure has been performed for this task.
