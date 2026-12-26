# Appointment management — issue #3

Administrators and customers use **Appointments** in the workspace. The screen
supports booking, date/status filters, pagination, detail reads, editing, admin
confirmation and cancellation. Customers select only their own vehicles; admins
select any active vehicle. Ownership comes from the referenced vehicle, never
from a client-supplied customer or user ID. Mechanics cannot use appointment APIs.

## Schedule and availability

The agreed garage schedule is Monday–Saturday, hourly starts from 09:00 through
16:00 in `Asia/Colombo`; each booking lasts 60 minutes. Sundays are closed. The
initial project uses Colombo's UTC+05:30 offset to construct calendar-day slots;
server validation and browser display explicitly use the IANA `Asia/Colombo`
timezone. Changing operating timezones requires updating this schedule policy.

Slots must be strictly later than the server clock and at most 30 × 24 hours ahead
(the inclusive upper boundary). The last horizon date may therefore have only
some eligible hours. Requests must use UTC ISO timestamps, with zero seconds and
milliseconds; both `...:00Z` and `...:00.000Z` are accepted and normalized. Calendar
rollovers, invalid dates, non-hourly Colombo starts and arbitrary local timestamp
strings are rejected. Availability queries use strict `YYYY-MM-DD` Colombo dates.
A valid Sunday returns an empty slot array. Past or out-of-horizon dates return 400.

GET `/api/v1/appointments/availability?date=YYYY-MM-DD` returns:

```json
{
  "data": {
    "date": "2030-01-07",
    "timeZone": "Asia/Colombo",
    "durationMinutes": 60,
    "slots": ["2030-01-07T03:30:00.000Z"]
  }
}
```

The date is illustrative; use a future eligible date when testing manually.
Availability exposes free starts only, with no other customer's identity or
booking details. It is advisory: all writes recheck the schedule and rely on a
partial unique MongoDB index on `slotStart` where `activeSlot: true`. Simultaneous
requests produce one booking and one `409 SLOT_CONFLICT`. The form refreshes
availability after a slot conflict, preserving the description for another choice.

## HTTP contract

All paths below use `/api/v1`. Session authentication is required; writes also
require an allowed exact Origin and the latest session-bound CSRF token.

| Method | Route                        | Access and response                      |
| ------ | ---------------------------- | ---------------------------------------- |
| GET    | `/appointments/availability` | Admin/customer; free starts for the date |
| POST   | `/appointments`              | Admin/customer; requested booking, 201   |
| GET    | `/appointments`              | Role-scoped list with pagination, 200    |
| GET    | `/appointments/:id`          | Admin or owning customer, 200            |
| PATCH  | `/appointments/:id`          | Eligible role/lifecycle changes, 200     |
| DELETE | `/appointments/:id`          | Eligible cancellation, 204               |

Creation accepts only `vehicleId`, `slotStart` and `serviceDescription` (trimmed,
1–2000 characters). Vehicle and linked customer must be active. Public creation
always starts as `requested`, with server-controlled `activeSlot`, duration,
version and timestamps. Clients cannot inject status, ownership or archive fields.

PATCH accepts `expectedVersion` and one or more of `slotStart`,
`serviceDescription`, `status`. Status input is limited to `confirmed` or
`cancelled`; confirmation is admin-only. Cancellation cannot be combined with
other edits. `vehicleId` is immutable. DELETE requires JSON:

```json
{ "expectedVersion": 0 }
```

The expected version is a nonnegative integer from the latest read. Every mutation
increments `version`; a mismatch returns `409 VERSION_CONFLICT`. Reload details
before trying again. The UI never automatically replays writes. Repeating a
cancellation with the current already-cancelled version is idempotent; replaying
an older version fails. A failed slot move rolls back and retains the old slot.

Lists accept `page` (default 1, maximum 100000), `limit` (default 20, capped at 100),
`vehicleId`, `status`, Colombo `date` and `includeArchived`. Only administrators
may set `includeArchived=true`. Details accept only `includeArchived`. Unknown
filters, malformed IDs and invalid pagination fail validation. Sorting is slot
start then ID. Rows and counts are separate reads, so concurrent changes may alter
pagination totals. Customers see only bookings for their own vehicles even when
filtering by another vehicle ID. Another customer's detail/mutation returns 404;
missing authentication returns 401; forbidden roles return 403.

Responses contain ID, vehicle ID, UTC slot, duration, service description, status,
version and creation/update/archive dates. They omit reservation flags, account
IDs and database internals. Cancelled records are retained but excluded from
ordinary lists; admins inspect them with **Include cancelled / archived**.

## Lifecycle and deletion

- Customers edit only their own future `requested` bookings.
- Admins edit future `requested` or `confirmed` bookings and confirm a requested one.
- Customers/admins cancel their permitted future requested or confirmed booking.
- Cancellation sets status `cancelled`, `activeSlot: false` and `archivedAt`
  together, retaining the record and releasing its reservation.
- Past and converted bookings cannot be edited or cancelled through these APIs.
- Converted bookings retain `activeSlot: true`; conversion never frees a slot.

These policies also apply server-side if a screen remains open after a slot starts.
Booking/edit/cancel writes check the active actor within a MongoDB transaction and
call the shared `lockActiveVehicle` helper. This touches the customer and vehicle
before mutating the appointment, so dependent writes serialize against either
archival operation. Future bookings also block customer/vehicle archival through
the existing reference checks.

## Integration with repair jobs — issue #4

`convertConfirmedAppointment(Appointment, Vehicle, Customer, id,
{ session, version })` in `server/src/modules/appointments/references.js` is a
trusted internal integration helper, not a public HTTP route. Its caller must:

1. Authorize an active admin and start a MongoDB transaction.
2. Call the helper with the current appointment version and that transaction's
   session. It checks a confirmed, nonarchived, reserved booking, locks the active
   customer/vehicle and changes status to converted while incrementing version.
3. Create the job using the returned `vehicleId` and appointment ID in the same
   session; validate the mechanic and job payload in issue #4.
4. Enforce a unique partial ObjectId index on `jobs.appointmentId` as agreed in the
   data model. Any failure must roll back both job creation and conversion.

The helper allows conversion of a confirmed booking after its slot starts; job
creation policy remains #4's responsibility. Converted bookings cannot be converted
again. Its current transaction and reservation checks serialize conversion against
cancellation; no lifecycle action can partially succeed. Walk-in jobs with no
appointment still require the shared vehicle reference lock. Actual job creation
screens/routes and real-time delivery are outside this branch.

## Verification

No new dependencies are required. Run from the repository root:

```sh
npm run check
npm --prefix server run test:appointments:unit
npm run test:apps
npm run build
docker compose up --build -d --wait
npm run test:db
```

Unit tests use a controlled Monday clock to cover Colombo date boundaries,
opening hours, Sundays, exact horizon limits, invalid calendar dates, ownership,
reference errors, lifecycle/version rules and slot rollback. HTTP tests use real
auth middleware/router/service with test repositories. Replica-set tests use a
unique `garage_appointments_test_` database, dropping only that database. They
exercise concurrent booking and editing, slot moves, cancellation/rebooking,
archival races and transactional conversion/job rollback with isolated job
fixtures. Those fixtures exercise the handoff; they do not claim #4 is implemented.

Manual checks after rebuilding the Docker images:

1. Customer: select your active vehicle, choose a future Monday–Saturday slot,
   enter the service and request the booking. Reload and verify persistence.
2. A second customer requesting the same slot gets a conflict; the slot disappears
   from availability. Sundays show no available starts.
3. Edit your requested booking; confirm the slot/description changes persist.
4. Admin: confirm it. Customer editing becomes unavailable, while cancellation
   remains available before its start. Cancel and confirm the released slot can
   be booked again.
5. Admin: inspect cancelled records using the archived checkbox; customer lists
   remain scoped. A mechanic cannot open appointment management.
6. Two open tabs editing the same version must produce a conflict for the stale
   tab. Use **Reload latest details** before another attempt. Check narrow-screen,
   keyboard, loading, empty, field-error and retry states.

Agent-shell unit/build checks do not replace successful HTTP, database and manual
browser runs. See [setup](../setup.md) for Docker and [authentication](auth.md) for
explicit local staff seeding; no built-in admin password is provided.
