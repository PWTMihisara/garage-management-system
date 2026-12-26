# Customer management — issue #1

Customer management extends the session-authenticated workspace. Administrators
use **Customers** to create walk-in contact records, search a paginated directory,
view/edit profiles and archive records. Customers use **My profile** to view/edit
or archive their own record. Mechanics cannot use customer endpoints or screens.
Walk-in creation does not create a login, and matching contact emails never link
an existing account automatically.

## API and permissions

All paths below use `/api/v1`. Reads require a valid session. Writes also require
the exact allowed Origin and the current session-bound CSRF token.

| Method | Path             | Access and result                                      |
| ------ | ---------------- | ------------------------------------------------------ |
| POST   | `/customers`     | Admin creates a walk-in; 201 with `{ data: customer }` |
| GET    | `/customers`     | Admin directory; customer sees only their own profile  |
| GET    | `/customers/:id` | Admin or owning customer; 200                          |
| PATCH  | `/customers/:id` | Admin or owning customer; 200                          |
| DELETE | `/customers/:id` | Admin or owning customer; archive, 204                 |

Creation requires `fullName`, `email` and `phone`; `address` is optional. PATCH
accepts a nonempty subset of these fields. Names are trimmed (120 characters),
contact emails normalized (254 characters), phone separators removed (optional
`+`, 7–15 digits) and addresses trimmed (500 characters). Empty addresses clear
the field. Passwords, roles, account links and archival fields are never accepted.
Contact email is separate from `User.email`; editing it does not change login
credentials. Updating a linked profile name updates the account display name in
the same transaction.

List queries accept `page` (default 1, maximum 100000), `limit` (default 20,
maximum 100), `search` (maximum 120 characters) and `includeArchived` (`true` or
`false`). Search is a case-insensitive literal substring of name, email or phone,
not a client-provided regular expression. Sorting is name then ID. Results use
`{ data: [...], meta: { page, limit, total } }`. Counts and rows are separate reads;
concurrent changes can alter the total between requests. Detail queries accept
only `includeArchived`. Only administrators can request archived records.

Responses expose ID, contact fields, `hasAccount` and timestamps. They omit
account IDs, session information and serialization counters. Unknown input/query
fields and malformed IDs return 400. Missing sessions return 401, forbidden roles
return 403, and another customer's record returns 404. Archived profiles cannot
be edited. The React UI includes loading, empty, retry and field-error states;
failed writes are never automatically replayed.

## Archival and dependent modules

DELETE is logical archival, never physical deletion. It retains the customer,
vehicles and service history. Future uncancelled appointments and nonterminal
repair jobs block archival with `409 RECORD_IN_USE`, including references through
archived vehicles. The check uses `vehicles.customerId`, `appointments.vehicleId`
and `jobs.vehicleId`; appointments use `slotStart` and `status`. Job terminal
statuses are `completed` and `cancelled`. Unknown job statuses block archival.

For a linked customer, archival sets `archivedAt`, disables their customer account
and removes all server sessions in one MongoDB transaction. Any failure rolls
back every change. Session-revocation events are emitted after commit. The
self-service UI returns to sign-in; subsequent requests from other browser tabs
fail authentication. There is no restore, account reassignment or hard-delete UI.
An administrator repeating DELETE on an archived record receives 204.

**Required integration for issues #2, #3 and #4:** dependent vehicle, appointment
and job writes must call `lockActiveCustomer(Customer, customerId, { session })`
from `server/src/modules/customers/references.js` inside the **same active MongoDB
transaction** as the dependent write. Pass that session to every write and
reference check. Resolve the vehicle's customer on the server. The helper rejects
archived customers and touches a shared counter so archival and new work cannot
both commit against conflicting snapshots. Use it for ownership-dependent
creation and changes that introduce active work. Do not bypass this protocol with
a raw collection write or a separate transaction. This module cannot protect
against future writers that bypass the lock. Those modules are not implemented
in this branch; the database test simulates a cooperating booking writer.

Contact edits use last-write-wins semantics for the same field. The UI sends only
changed fields, preserving unrelated contact fields; it does not claim optimistic
version conflict detection.

## Verification

No new package dependencies are required. Run from the repository root:

```sh
npm run check
npm --prefix server run test:customers:unit
npm run test:apps
npm run build
docker compose up --build -d --wait
npm run test:db
```

HTTP tests exercise the actual authentication middleware, customer router and
service with test repositories: CRUD envelopes, validation, CSRF, role/ownership
boundaries, archive conflicts and loss of access after self-archival. Real MongoDB
tests cover literal search, contact/account separation, transaction rollback,
session removal, retained history, active-work checks and archival racing with a
cooperating writer. Database tests use a uniquely named `garage_customers_test_`
database and drop only that isolated database. They require a replica set.

For manual verification, use the staff seed procedure in [authentication](auth.md)
with your own local credentials. Check:

1. Admin: create a walk-in, view/edit it, search by name/email/phone and paginate.
2. Admin: archive a record, confirm it disappears by default, then enable
   **Include archived** and inspect the retained, read-only record.
3. Customer: edit your own contact details; reload and verify persistence. A
   changed display name appears in the account menu; contact email changes do
   not alter the original sign-in email.
4. Customer: archive your own profile, confirm sign-out and failed subsequent
   login. Use a disposable fictional account for this check.
5. Mechanic: customer management is unavailable; direct customer API access
   returns 403. Other customers' IDs return 404 to a signed-in customer.
6. Check a narrow viewport, keyboard navigation, inline validation and retry
   states. Active-work and concurrent-write cases are covered by DB fixtures
   until the dependent business modules provide their own UI.

Local unit/build results do not replace successful HTTP, database and manual
browser runs. See [setup](../setup.md) for environment and Docker troubleshooting.
