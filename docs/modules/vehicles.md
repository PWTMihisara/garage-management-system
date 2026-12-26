# Vehicle management — issue #2

Administrators use **Vehicles**; customers use **My vehicles**. Both roles can
register, view, edit and archive permitted vehicles. The directory supports
pagination and search by registration, make or model. Administrators select an
active customer through a searchable, paginated picker during registration.
Customers never select ownership: the server derives it from their login.
The existing customer screens and registration/login flows remain available.

## API

All paths use `/api/v1`, a valid session and the shared JSON/error envelopes.
Writes also require an allowed exact Origin and session-bound CSRF token.

| Method | Route                | Behavior                                                   |
| ------ | -------------------- | ---------------------------------------------------------- |
| POST   | `/vehicles`          | Admin or customer; create, 201                             |
| GET    | `/vehicles`          | Admin directory or customer's own vehicles; paginated, 200 |
| GET    | `/vehicles/:id`      | Admin, owning customer or assigned mechanic; 200           |
| PATCH  | `/vehicles/:id`      | Admin or owning customer; partial edit, 200                |
| DELETE | `/vehicles/:id`      | Admin or owning customer; safe archive, 204                |
| GET    | `/vehicles/:id/jobs` | Authorized service history; paginated, 200                 |

Create fields are `registrationNumber`, `make`, `model` and optional `year`.
Administrators must additionally provide `customerId`. A customer supplying
`customerId` is rejected, even if it is their own ID. PATCH never accepts
`customerId`, audit/archive fields or counters. Ownership transfer is outside this
module. All references use exact 24-hex-character IDs.

Registrations are trimmed, uppercased and stripped of whitespace and hyphens;
`caa-1234` and `CAA 1234` both become `CAA1234`. The normalized value must contain
3–20 ASCII letters/digits. This is a project identifier rule, not a comprehensive
validation of national registration formats. Make/model are trimmed required
strings, each at most 120 characters. Year must be an integer from 1900 to the
current year plus one. Omitting year on creation leaves it empty; PATCH with
`year: null` clears it. Unknown fields and invalid values return 400.

The database unique registration index applies across active and archived
records. Concurrent duplicate creation or conflicting edits return generic
`409 REGISTRATION_CONFLICT` without disclosing another customer's record.
The UI explains the duplicate and does not automatically retry writes.

List query parameters are `page` (default 1, maximum 100000), `limit` (default 20,
maximum 100), `search` (maximum 120 characters), administrator-only `customerId`
and administrator-only `includeArchived=true`. Search is literal, case-insensitive
text; registration search uses the same normalization as registration input.
Results sort by registration then ID. Lists use
`{ data: [...], meta: { page, limit, total } }`; counts and rows are separate reads,
so concurrent changes can affect totals between requests. Detail queries accept
only `includeArchived`. History queries accept `page`, `limit`, `includeArchived`.
Unknown filters fail validation. Missing/inaccessible references return 404;
forbidden roles/filters return 403 and missing sessions return 401.

## Service history and permissions

Vehicle responses expose ID, customer ID, registration, make/model/year and
creation/update/archive dates, without account/session data or lock counters.
Only an owning customer can access their vehicle and history. Customers cannot
read another customer's record by changing an ID. Mechanics cannot list or
modify vehicles; detail access requires an existing job assigned to that mechanic.
Their history is restricted to their own assigned jobs, including retained
historical assignments. Job authorization must continue to be checked by #4.

History reads the agreed `jobs` collection and retains archived completed jobs.
All authorized users receive summary, status, customer note and dates. Customer
responses omit internal notes and mechanic IDs at both database projection and
response construction. Admin/assigned mechanic responses may contain internal
notes for their authorized jobs. The current history screen shows summary,
status, customer note and date. Creating/editing jobs remains issue #4; until
jobs exist, the screen shows an explicit empty state. The database tests supply
fictional history fixtures to verify retention and privacy.

## Safe archival and future modules

Archival retains the vehicle, registration and all job/appointment references.
Future uncancelled appointments or nonterminal jobs block it with
`409 RECORD_IN_USE`. Terminal jobs are `completed` and `cancelled`; unknown job
statuses block archival. Reads include archived jobs as history, but archived
vehicles disappear from active lists. Only admins can use **Include archived** to
view them. No restore or ownership-transfer endpoint is introduced. Repeated
admin DELETE on an archived record returns 204. Vehicle archival never disables
the customer's account or logs them out.

Vehicle writes check an active actor inside a MongoDB transaction. Creation and
editing lock the active referenced customer. Thus archived customers cannot
receive new vehicles or vehicle edits. Admins can still archive their retained
active vehicles. Both vehicle and customer archival retain service history.

**Required integration for appointment/job writers (#3/#4):** call
`lockActiveVehicle(Vehicle, Customer, vehicleId, { session, customerId?, userId? })`
from `server/src/modules/vehicles/references.js` inside the same MongoDB transaction
as every dependent write that introduces active work. For customers, pass their
server-derived customer ID and user ID. The helper checks active references,
locks the customer first and then the vehicle, and returns the vehicle document.
Use the same session for all related writes. The customer and vehicle counters
serialize these operations against either archival operation. Do not use raw
independent writes that bypass the locks. Existing future modules must adopt this
protocol; this module cannot enforce it against writers that bypass it.

Contact-like vehicle edits use last-write-wins semantics for the same field. The
UI sends only changed fields so unrelated values are preserved. This is not a
version-conflict mechanism for job progress or bookings.

## Verification

No new dependencies are required. From the repository root:

```sh
npm run check
npm --prefix server run test:vehicles:unit
npm run test:apps
npm run build
docker compose up --build -d --wait
npm run test:db
```

Unit tests cover normalization, boundaries, mass assignment, ownership, duplicates,
archive visibility and safe history projections. HTTP tests exercise actual auth
middleware and the vehicle router/service using test repositories. Real replica-set
tests verify references, transactional uniqueness/rollback, history privacy,
retained registrations, active-work conflicts and archival racing with a
cooperating booking writer. They use a unique `garage_vehicles_test_` database and
drop only that generated database. Other DB test suites use their own databases.

Manual checks after rebuilding Docker images:

1. Admin: register a vehicle for an active customer from the picker, view/edit it,
   search by registration/make/model and paginate.
2. Register the same normalized registration again; confirm a clear conflict.
3. Customer: register a vehicle under **My vehicles**, edit it, reload and confirm
   persistence. Another customer's vehicles must remain unavailable.
4. Archive a disposable vehicle, confirm the customer stays signed in and the
   registration cannot be reused. Admin **Include archived** reveals it read-only.
5. Open service history. It is empty until #4 creates jobs; retained history and
   private-note exclusions are verified by the DB fixtures.
6. Check keyboard navigation, a narrow viewport, field errors, loading/empty states
   and failed request retry. Test active-work blocking through DB fixtures until
   booking/job UIs are implemented.

Agent-shell unit/build results do not replace successful HTTP, MongoDB and manual
browser tests. See [setup](../setup.md) and [authentication](auth.md) for Docker,
local configuration and explicit admin seeding; no default staff password exists.
