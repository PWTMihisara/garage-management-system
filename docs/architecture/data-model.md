# Data model and lifecycle rules

Status: proposed schemas and invariants; field names are the integration contract.
All persistent business records include `_id`, `createdAt` and `updatedAt`. API
responses expose `_id` as the string `id`. References are MongoDB ObjectIds.
Use allowlisted request fields; clients cannot set roles, ownership, audit fields
or stock balances through unrelated update endpoints.

```mermaid
erDiagram
  USER o|--o| CUSTOMER : linked_profile
  CUSTOMER ||--o{ VEHICLE : owns
  VEHICLE ||--o{ APPOINTMENT : books
  VEHICLE ||--o{ JOB : receives
  APPOINTMENT o|--o| JOB : converts_to
  USER ||--o{ JOB : assigned_mechanic
  JOB ||--o{ PART_USAGE : consumes
  PART ||--o{ PART_USAGE : records
```

`User` and `Session` support authentication. The five assessed CRUD entities are
Customer, Vehicle, Appointment, Job and Part; PartUsage supports inventory history.

## Collections

| Collection / owner   | Fields and constraints                                                                                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| User — #8            | `email` (trimmed/lowercase, unique), `displayName`, `passwordHash`, `role` (`customer`, `mechanic`, `admin`), `active`; never return hashes                                              |
| Session — #8         | Server-side session identifier/store metadata, `userId`, expiry and CSRF state; never expose session IDs through JSON                                                                    |
| Customer — #1        | `userId` (optional unique account reference), `fullName`, `email`, `phone`, optional `address`, `archivedAt`; a user has at most one linked profile                                      |
| Vehicle — #2         | `customerId`, `registrationNumber` (normalized unique), `make`, `model`, optional `year`, `archivedAt`; customer reference must exist and be active                                      |
| Appointment — #3     | `vehicleId`, `slotStart` (UTC), `durationMinutes` (60), `serviceDescription`, `status`, `activeSlot`, `version`, `archivedAt`                                                            |
| Job — #4             | `vehicleId`, optional `appointmentId`, `mechanicId`, `summary`, `customerNote`, `internalNotes`, `status`, `version`, `archivedAt`; mechanic must be an active User with role `mechanic` |
| Part — #5            | `sku` (normalized unique), `name`, `unitPriceMinor` (nonnegative integer), `quantityInStock` (nonnegative integer), `archivedAt`                                                         |
| PartUsage — #5       | `jobId`, `partId`, positive integer `quantity`, price/name/SKU snapshots, `requestKey`, `createdBy`, `createdAt`; append-only in the initial version                                     |
| StockAdjustment — #5 | `partId`, nonzero integer `delta`, required `reason`, `requestKey`, `createdBy`, `createdAt`; append-only admin stock corrections                                                        |

Names are required trimmed strings, limited to 120 characters. Descriptions/notes
are limited to 2,000 characters. Vehicle year, if supplied, is an integer between
1900 and the current year plus one. Phone fields accept an optional leading `+`
and 7–15 digits after separators are removed. Agree exact messages with the UI.

## Indexes

- User: unique normalized `email`; Session: expiry index provided by the store.
- Customer: unique `userId` only when its value is an ObjectId; multiple walk-in
  records must be allowed to omit it.
- Vehicle: unique normalized `registrationNumber`; index `customerId`.
- Appointment: unique `slotStart` where `activeSlot: true`; index `vehicleId`.
- Job: unique `appointmentId` only when an ObjectId is present; index
  `(mechanicId, status)` and `vehicleId`.
- Part: unique normalized `sku`; PartUsage: unique `(createdBy, requestKey)` and
  indexes for `jobId` and `partId`.
- StockAdjustment: unique `(createdBy, requestKey)` and an index for `partId`.

The booking unique index is the database backstop for concurrent slot requests.
Validate opening hours and booking horizon before writing. `activeSlot` is
server-managed and stays true for requested, confirmed and converted bookings;
only cancellation releases a reserved slot.

## Appointment and job lifecycles

```mermaid
stateDiagram-v2
  [*] --> requested
  requested --> confirmed: Admin confirms
  requested --> cancelled: Customer or admin cancels
  confirmed --> cancelled: Customer or admin cancels before conversion
  confirmed --> converted: Admin creates linked job
  converted --> [*]
  cancelled --> [*]
```

Customers may edit the slot/description of their own future `requested` booking.
Admins may edit future requested/confirmed bookings before conversion. Converted
appointments cannot be cancelled or edited. A confirmed booking converts to at
most one job, with job creation and appointment conversion in one transaction.

Jobs start as `waiting`, then allow `waiting → in_progress → completed` and
`waiting → cancelled`. No backward or terminal-state transitions are included.
Only admins cancel a waiting job or reassign its mechanic. An assigned mechanic
or admin can advance progress. Updates require `expectedVersion`; match the stored
version atomically and increment it, otherwise return `409 VERSION_CONFLICT`.

## Stock consistency and retry handling

Only an admin issues parts to a nonarchived job in `waiting` or `in_progress`.
For one part per request, use a MongoDB transaction to:

1. Validate the active job and part; touch/check the job version to serialize
   against concurrent job completion or cancellation.
2. Conditionally decrement stock only if `quantityInStock >= quantity`.
3. Insert an immutable PartUsage entry containing a price snapshot and idempotency
   key. Commit the stock and usage together, or roll both back.

Repeated keys for the same actor and identical payload return the original result;
a different payload for an existing key returns `409 IDEMPOTENCY_CONFLICT`.
Handle duplicate-key races and transaction retries. A failed stock request creates
no usage record. Once created, a part's stock is not editable with general PATCH;
use a dedicated admin stock-adjustment endpoint with a reason and a separate
StockAdjustment audit entry in the same transaction. It uses a signed integer
`delta` and must not make stock negative. Apply the same idempotency rules within
that endpoint. Do not overload positive consumption `quantity` with negative values.

## Deletion and history

`DELETE` means safe logical deletion: set `archivedAt` and exclude the record from
active lists. Admins may request `includeArchived=true`. Keep unique registrations
and SKUs across archived records; reactivate/edit a retained record rather than
creating a second identity.

- Customers/vehicles: reject archival if they have future uncancelled appointments
  or active jobs. Archiving a customer deactivates its linked account and sessions
  but retains vehicles and history; archived customers cannot receive new work.
- Appointments: delete/archive cancels an eligible booking and releases its slot.
  Converted bookings remain retained and cannot be archived through this endpoint.
- Jobs: archive only terminal jobs (`completed` or `cancelled`); retain usage/history.
- Parts: archived parts cannot be consumed; historical usage and price snapshots remain.

Use transactions or a documented serialized service path for cross-record checks;
test archival racing with new dependent records. Do not rely on a read-then-write
permission/reference check as sufficient concurrency protection.

## Review points

The team must confirm transaction support before building conversion and stock
flows. These rules define test targets; they do not claim business validation,
working code or production-ready inventory accounting.
