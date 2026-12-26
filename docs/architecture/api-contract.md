# HTTP API, authorization and event contract

Status: health/readiness, authentication, customer, vehicle and appointment routes are implemented.
Other routes and WebSocket delivery remain proposed integration contracts.
Base path: `/api/v1`. Use JSON and same-origin requests with session cookies.

## Shared conventions

- Success: `{ "data": ... }`; lists also return `meta: { page, limit, total }`.
- Pagination: `page` defaults to 1, `limit` defaults to 20 and is capped at 100.
- Error: `{ "error": { "code": "...", "message": "...", "fields": {} } }`.
  Omit `fields` unless returning validation errors; never return stack traces.
- IDs are strings, timestamps are UTC ISO 8601 strings, and prices are integer
  minor units. Only documented input fields are accepted.
- Return `201` for creation, `200` for reads/updates/idempotent replays, `204` for
  successful archival/logout, `400` for validation, `401` for no valid session,
  `403` for a forbidden role/CSRF failure, `404` for absent/inaccessible records
  and `409` for business conflicts. Use `429` for authentication rate limits.
- Customer ownership comes from the authenticated account, never a submitted
  `userId`. Customer-created vehicles derive `customerId` from that account.
- Existing references must be active and accessible. Reject mass assignment.
- Responses are role-specific: omit hashes/session data everywhere and internal
  notes from customer job responses. Mechanics see customer contact/vehicle
  information only through their assigned jobs.

## Authentication contract — #8

Use an opaque server-side session stored in MongoDB. The browser holds an HttpOnly
session cookie with `SameSite=Lax`, `Path=/` and `Secure` in HTTPS deployments.
Local HTTP development explicitly omits `Secure`; do not store session IDs or
passwords in browser localStorage. Proposed timeouts: 30 minutes idle, eight hours
absolute. Server-side checks enforce expiry independently of database TTL cleanup.

| Method | Route             | Access / result                                                                                                                     |
| ------ | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/auth/csrf`      | Public; establish anonymous session and return `csrfToken`                                                                          |
| POST   | `/auth/register`  | Public + CSRF; `{ fullName, email, phone, password }`; create customer account/profile together, return identity and new CSRF token |
| POST   | `/auth/login`     | Public + CSRF; `{ email, password }`; authenticate, rotate session ID/CSRF token and return identity                                |
| GET    | `/auth/me`        | Signed in; `{ id, role, customerId, displayName }` as appropriate                                                                   |
| POST   | `/auth/logout`    | Signed in + CSRF; destroy session, clear cookie, disconnect its sockets; `204`                                                      |
| GET    | `/auth/mechanics` | Admin only; minimal active mechanic options for job assignment                                                                      |

All POST/PATCH/DELETE routes require a valid `X-CSRF-Token` and an allowed Origin.
After register/login, the client replaces its CSRF token with the returned value.
Use `credentials: 'include'` for the shared HTTP client. Session regeneration and
logout also invalidate the previous live connection. Existing sockets must lose
access on idle/absolute expiry or account deactivation; do not authorize only at
initial handshake. Enforce connection/session limits and check expiry on messages.

Public registration creates only `customer` accounts. The admin and mechanic demo
accounts are created by an explicit local seed/setup command using environment
inputs and fictional data, never fixed production passwords or public role input.
Rate-limit login/register, hash passwords with a suitable password-hashing library,
and use generic failed-login messages. Role changes are outside this initial UI.

Customer registration crosses User/Customer collections; the auth owner calls the
customer service and coordinates the transaction with #1. This is a shared contract,
not permission to edit another member's module without agreement.

HttpOnly/SameSite flags do not replace CSRF protection; see the
[OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

## CRUD routes

The following routes are mandatory for each entity. `DELETE` implements the
logical-deletion rules in the [data model](data-model.md).

| Entity / owner    | Routes                                                                                                                    | Permissions and payload                                                                                                                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Customers — #1    | `POST /customers`, `GET /customers`, `GET /customers/:id`, `PATCH /customers/:id`, `DELETE /customers/:id`                | Admin creates/lists/manages all; customer reads/updates/archives their own profile. Create/update uses contact fields; public clients cannot set `userId`.                                                                    |
| Vehicles — #2     | `POST /vehicles`, `GET /vehicles`, `GET /vehicles/:id`, `PATCH /vehicles/:id`, `DELETE /vehicles/:id`                     | Admin manages all; customer manages own. Create uses `{ registrationNumber, make, model, year? }`, with `customerId` required for admin-created records only. No ownership transfer in the initial UI.                        |
| Appointments — #3 | `POST /appointments`, `GET /appointments`, `GET /appointments/:id`, `PATCH /appointments/:id`, `DELETE /appointments/:id` | Customer manages own eligible bookings; admin manages all. Create uses `{ vehicleId, slotStart, serviceDescription }`. Updates supply `expectedVersion` and allowed slot/description/status fields.                           |
| Jobs — #4         | `POST /jobs`, `GET /jobs`, `GET /jobs/:id`, `PATCH /jobs/:id`, `DELETE /jobs/:id`                                         | Admin creates/assigns/archives; assigned mechanic reads/updates progress/notes; customer reads own customer-safe records. Create uses `{ vehicleId, appointmentId?, mechanicId, summary }`. PATCH requires `expectedVersion`. |
| Parts — #5        | `POST /parts`, `GET /parts`, `GET /parts/:id`, `PATCH /parts/:id`, `DELETE /parts/:id`                                    | Admin only. Create uses `{ sku, name, unitPriceMinor, quantityInStock }`. PATCH updates catalog fields only; stock corrections use the dedicated endpoint.                                                                    |

List endpoints filter by role on the server; customers do not supply another
customer's scope. Mechanics may read vehicle details only when linked to an
assigned job and cannot list unrelated vehicles/appointments/customer records.
Do not expose inventory pricing to customers through private parts endpoints.

Customer contact input is `{ fullName, email, phone, address? }`; PATCH accepts
only changed contact fields. Contact email does not change the sign-in email.
Customers can list only their own profile; mechanics cannot use customer routes.
Customer lists accept `page`, `limit`, literal `search` (name/email/phone) and
admin-only `includeArchived=true`. Detail reads accept only `includeArchived`.
Unknown fields/filters are rejected. See [customer management](../modules/customers.md)
for archive checks and the transaction lock required by dependent writers.

Vehicle registration is normalized to uppercase with whitespace/hyphens removed
(3–20 ASCII letters/digits). The unique index includes archived vehicles. Admin
creation requires a valid active `customerId`; customer creation derives ownership
from the signed-in account and rejects a submitted `customerId`. PATCH cannot
transfer ownership. `year: null` clears the optional year. Vehicle lists accept
`page`, `limit`, literal `search` (registration/make/model), admin-only `customerId`
and admin-only `includeArchived=true`. Assigned mechanics can read vehicle details
and only their assigned jobs in `/vehicles/:id/jobs`, but cannot list or mutate
vehicles. Vehicle history retains archived jobs and hides internal notes and
mechanic IDs from customers. See [vehicles](../modules/vehicles.md) for the shared
transaction lock that future booking/job writers must use.

Appointments reserve one 60-minute garage slot, Monday–Saturday at 09:00–16:00
Asia/Colombo. Only future slots in the rolling next 30 days are accepted. Availability
returns `{ data: { date, timeZone, durationMinutes, slots: [UTC ISO starts] } }` and
is advisory; the partial unique slot index decides concurrent writes. PATCH requires
`expectedVersion`; DELETE requires a JSON `{ expectedVersion }` body and cancels an
eligible future booking. Public creation always starts `requested`; only admins
confirm. Cancelled records are archived and release the slot, while converted
records remain read-only and retain their reservation. Appointment lists accept
`page`, `limit`, `vehicleId`, `status`, Colombo `date` and admin-only
`includeArchived=true`; ownership is enforced for every filter. Job creation must
use the documented same-transaction conversion helper. See
[appointments](../modules/appointments.md) for the exact lifecycle and examples.

## Supporting routes

| Method | Route / owner                                     | Behavior                                                                                                                            |
| ------ | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/health` — #7                                    | Public liveness; no configuration/secrets. Return `{ data: { status: "ok" } }`.                                                     |
| GET    | `/appointments/availability?date=YYYY-MM-DD` — #3 | Signed-in customer/admin; return eligible UTC slot starts for that Colombo calendar date. Booking rechecks availability atomically. |
| GET    | `/vehicles/:id/jobs` — #4 with #2                 | Admin, owning customer or assigned mechanic within their allowed scope; customer-safe history projection.                           |
| POST   | `/jobs/:id/parts` — #5 with #4                    | Admin; `{ partId, quantity, requestKey }`; transactional, idempotent part usage.                                                    |
| GET    | `/jobs/:id/parts` — #5                            | Admin or assigned mechanic; usage records. Customer-facing job data excludes inventory/internal fields.                             |
| POST   | `/parts/:id/adjustments` — #5                     | Admin; `{ delta, reason, requestKey }`; transactional audited stock correction.                                                     |

Register static paths such as `/appointments/availability` before `/:id` handlers.
Filter archived data by default; only admins may use `includeArchived=true`.
Use `customerId`, `vehicleId`, `mechanicId` and `status` filters only where the
principal has permission to the resulting records. Whitelist filters and sort keys.

## Representative payloads

Request to `POST /appointments` (assumes the vehicle belongs to the caller and the
slot remains within the configured booking horizon):

```json
{
  "vehicleId": "507f1f77bcf86cd799439011",
  "slotStart": "2026-12-21T03:30:00.000Z",
  "serviceDescription": "Routine service"
}
```

The example UTC time represents 09:00 in Colombo; tests should generate dates
relative to a controlled clock instead of depending on this fixed example.

Conflicting booking response:

```json
{
  "error": {
    "code": "SLOT_UNAVAILABLE",
    "message": "This appointment slot is no longer available."
  }
}
```

Job status PATCH body:

```json
{
  "status": "in_progress",
  "expectedVersion": 2,
  "customerNote": "Your vehicle is being serviced."
}
```

Core conflict codes: `SLOT_UNAVAILABLE`, `DUPLICATE_REGISTRATION`, `DUPLICATE_SKU`,
`INSUFFICIENT_STOCK`, `INVALID_STATUS_TRANSITION`, `VERSION_CONFLICT`,
`RECORD_IN_USE`, `APPOINTMENT_ALREADY_CONVERTED`, `IDEMPOTENCY_CONFLICT`.
Validation uses `VALIDATION_ERROR`; auth uses `UNAUTHENTICATED`, `FORBIDDEN`
and `CSRF_INVALID`. Return customer-safe messages without leaking other records.

## WebSocket contract — #9

- Socket.IO path: `/api/socket.io`; ensure Vite/prod routing forwards upgrades.
- Authenticate the same server session, validate the Origin and protect handshake
  authorization with a CSRF/session-bound token. Do not put credentials in URLs.
- Establish customer/admin rooms server-side. Mechanics subscribe only to jobs
  currently assigned to them; reject arbitrary client-provided room joins.
- On `job:subscribe` with `{ jobId }`, authorize and acknowledge success/failure.
  Revalidate access when assignments change; remove old mechanic subscriptions.
- Emit `job.status.updated` only after the database update commits. Payload:
  `{ jobId, status, version, updatedAt }`. The client fetches role-specific detail
  through the authorized API; no internal notes or session data enter the event.
- Ignore older/duplicate versions; reload on reconnect, subscription and event gaps.
- Logout, deactivation and session expiry disconnect affected sockets. Reassignment
  revokes a mechanic's subscription without exposing further updates.
- Prove actual WebSocket use with two real clients and transport evidence. Socket.IO
  polling alone does not meet the intended demonstration requirement.

If #8/#9 choose a different authentication mechanism, update this contract together
before implementation; do not mix cookies and bearer tokens independently.
