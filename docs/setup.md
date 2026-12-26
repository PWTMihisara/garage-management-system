# Foundation setup — issue #7

The foundation includes a React/Vite workspace, a Node.js/Express API, Mongoose
connection management and a single-node MongoDB replica set. Customer, vehicle,
appointment, authentication, job, stock and real-time features are separate work.
The initial screen labels those modules as planned and shows actual API and
database connection results; it does not display fabricated business records.

## Prerequisites

- Node.js 22.14 or newer; use Node.js 22 to match `.nvmrc` and CI.
- npm and Docker with Compose v2, including a running Docker engine.
- Free local ports 5173 (client), 3000 (API), 27017 (MongoDB).
- Access to the npm registry and Docker Hub for the initial installation.

The three npm packages are independent. Run commands below from the repository
root (`garage-management-system/`), not its parent planning folder.

## Install

```sh
npm ci
npm --prefix server ci
npm --prefix client ci
cp server/.env.example server/.env
cp client/.env.example client/.env
```

If application lockfiles have not yet been generated, use `npm --prefix server
install` and `npm --prefix client install` once instead of `ci`, then retain the
generated lockfiles before committing. Never commit `.env` files.

## Run separate development processes

Start the transaction-capable database and wait for primary election:

```sh
docker compose up -d --wait mongodb
docker compose run --rm mongo-init
```

In one terminal start the API:

```sh
npm run dev:server
```

In another terminal start the React client:

```sh
npm run dev:client
```

Open <http://localhost:5173>. The status panel calls `/api/v1/health` and
`/api/v1/ready` through Vite's same-origin proxy. Use **Check again** to refresh
after stopping/restarting a service. There is an eight-second request timeout.
Authentication now opens before the workspace. Register a fictional customer, or
explicitly seed admin/mechanic accounts using the [authentication guide](modules/auth.md).

The server connects to MongoDB and checks for a writable replica-set primary
before listening. A failed startup exits with a sanitized error. The process
closes HTTP connections and MongoDB on SIGINT/SIGTERM. On a later database outage,
liveness remains independent of readiness; readiness reports `503`.

### Configuration

| Setting              | Default / purpose                                            |
| -------------------- | ------------------------------------------------------------ |
| `NODE_ENV`           | `development`; also accepts `test` and `production`          |
| `HOST`               | `127.0.0.1`; Docker sets `0.0.0.0` inside the container      |
| `PORT`               | `3000`; validated integer from 1 to 65535                    |
| `MONGODB_URI`        | Required; copy the local example before starting             |
| `MONGODB_TIMEOUT_MS` | `5000`; initial connection timeout, range 100–30000          |
| `API_PROXY_TARGET`   | Vite-only server setting; `http://127.0.0.1:3000` by default |

The example URI uses `directConnection=true` so host Node.js can reach the Docker
member at `127.0.0.1` even though the replica set advertises `mongodb:27017` on its
internal network. Container-to-container connections use `mongodb` directly.
Do not expose an unauthenticated database publicly. This Compose configuration
binds published ports to loopback and is for local development only. A single
member supports transactions but provides no high availability.

For an existing external replica set (including Atlas), set a suitable URI in
`server/.env`; do not copy the local `directConnection` option blindly. A writable
replica-set primary is required. No database credentials are sent to the browser.

## Run all three services with Docker

After the application lockfiles exist:

```sh
docker compose up --build -d --wait
docker compose ps
```

Open <http://localhost:5173>. `mongo-init` completes before the API starts, and the
client waits for API readiness. These containers run the development frontend;
this is not a production deployment. Rebuild after source changes with
`docker compose up --build -d`. Local Node.js development above supports watch
mode without rebuilding images.

Stop containers while retaining the database:

```sh
docker compose down
```

The named `garage-mongodb` volume preserves data across restarts. Removing it
deletes the development database; routine shutdown does not remove it.

## API contract

| Endpoint                          | Result                                                                     |
| --------------------------------- | -------------------------------------------------------------------------- |
| `GET /api/v1/health`              | `200 { "data": { "status": "ok" } }`; liveness only                        |
| `GET /api/v1/ready`               | `200 { "data": { "status": "ready" } }` for a writable replica-set primary |
| `GET /api/v1/ready` during outage | `503` with `error.code = DATABASE_UNAVAILABLE`                             |
| Unknown routes                    | `404` with `error.code = NOT_FOUND`                                        |
| Invalid JSON / oversized body     | `400 VALIDATION_ERROR` / `413 PAYLOAD_TOO_LARGE`                           |

Health/readiness are public, contain no configuration or secrets, and use
`Cache-Control: no-store`. Unexpected failures return a generic JSON `500` error.
The body limit is 32 KiB. Business API conventions remain in the
[shared API contract](architecture/api-contract.md).

## Module handoff

```text
client/src/
  main.jsx                    React entry point
  App.jsx                     Workspace composition
  components/                 Shared presentational UI
  lib/api.js                  Same-origin JSON/session/CSRF-capable HTTP client
  lib/status.js               Service status checks
  features/<feature>/         Auth/customers/vehicles/appointments/jobs/parts
server/src/
  index.js                    Config, database, HTTP server and shutdown
  app.js                      Exported Express factory; no network/database side effects
  config/env.js               Validated runtime settings
  config/database.js          Mongoose connection/readiness lifecycle
  modules/<feature>/          Router, controller, service, model and validation
```

Export a feature router and add it to the existing `routes` array in `index.js`
after implementing the feature. Preserve `authentication.middleware` and the
`/auth` router during composition. Routers mount under `/api/v1`; health/readiness
paths are reserved. No placeholder business endpoints are mounted. Feature owners
must add `requireAuth(...)`, record ownership and business validation before
registering private routes; session context/CSRF checks alone are not role guards.

The HTTP client sends `credentials: 'include'`, accepts `csrfToken` per request,
encodes JSON and retains list metadata. It supports AbortSignal cancellation,
no-content responses and structured `ApiError` values. Session issuance, token
storage and authorization are not implemented by this helper. Vite proxies `/api`
including WebSocket upgrades; Socket.IO itself belongs to issue #9.

## Verify

```sh
npm run check
npm run test:apps
npm run build
npm run test:db
```

`test:apps` runs isolated Express HTTP tests and client HTTP/status tests without a
database. Server tests cover health/readiness recovery, sanitized failures, route
composition, invalid/oversized JSON and configuration validation. Client tests
cover session/CSRF headers, list metadata, error handling, cancellation, unsafe
URLs and database readiness distinct from API liveness.

`test:db` requires the running replica set and `server/.env`. It verifies committed
writes persist and aborted writes roll back using a generated temporary collection;
only that test collection is removed. It does not wipe the application database.
Failure to configure MongoDB fails this test instead of silently skipping it.

The existing CI runs package tests and builds when application packages and
lockfiles are present. Its standalone MongoDB service still needs the separate
issue #10 replica-set update before the real transaction test is added to CI.

### Verification evidence

On 26 December 2026 the user ran installation and verification in their own
terminal. The following are observed command results, not inferred from source:

| Check                           | Observed result                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------ |
| Client `npm ci` and `npm audit` | Passed; zero vulnerabilities reported after the Vite 8.2.6 patch                     |
| `npm run test:apps`             | Passed: 11 server tests and 9 client tests                                           |
| `npm run build`                 | Passed with installed Vite 8.2.6                                                     |
| `npm run test:db`               | Passed: real replica-set commit and rollback test                                    |
| Docker image builds             | Client and API images built with Node.js 22                                          |
| MongoDB and API containers      | Both healthy in the user's `docker compose ps` output                                |
| React container                 | Rebuilt after the permissions fix; HTTP health check passes and container is healthy |
| Root `npm run check`            | Passed in the editing shell: lint, formatting, hygiene and 20 policy tests           |

The client image installed dependencies as root before switching to `USER node`.
Vite needs writable config/dependency cache directories under `/app` and
`/app/node_modules`; source review identified this permission problem. The image
now owns `/app` as `node`, installs dependencies as that user and checks config
loading/write access during its build. Compose also checks the client's actual
HTTP response, so `--wait` verifies frontend readiness. The editing shell cannot
read Docker logs or run the engine, so the precise original runtime error was not
available here. The user's subsequent Node.js 22 image build passed the config and
write-access smoke check. `docker compose up --build -d --wait client` then passed,
and `docker compose ps` showed client, API and MongoDB all healthy. `mongo-init`
exited successfully, as expected for the one-time replica-set initializer.

Rebuild only the client and verify all services:

```sh
docker compose up --build -d --wait client
docker compose ps
```

The user subsequently supplied a browser screenshot of <http://localhost:5173>
showing the rendered workspace, **API service: Connected** and **Database:
Connected**. This confirms the manual browser check and successful health/readiness
requests through the frontend proxy. Automated browser interaction was not run.
Local foundation implementation and runtime verification are complete. If a future
client start fails, collect its error with `docker compose logs --tail=100 client`.

Clean npm installations inside the client/API Node.js 22 images have passed. A
fresh Git checkout and CI run after the user's commit/PR are separate delivery
checks; the current code remains uncommitted at the user's request.

The initial Vite 8.2.1 warning was addressed by pinning Vite 8.2.6, beyond the
affected range in the
[official advisory](https://github.com/vitejs/vite/security/advisories/GHSA-p4f5-76q4-ffq7).

No issue closure, commit or push was performed as part of this implementation.
