# Repair jobs

Repair jobs use the `/api/v1/jobs` routes and the authenticated session
middleware. Administrators create and assign jobs, mechanics update only jobs
assigned to them, and customers can read jobs linked to their own vehicles.
Customer responses omit mechanic IDs and internal workshop notes.

## Job lifecycle

Jobs begin in `waiting`. A mechanic assigned to the job or an administrator can
advance it to `in_progress`, then to `completed`. Only administrators can cancel
a waiting job. Completed and cancelled jobs are terminal; administrators can
archive them with `DELETE`. Every update and archive uses `expectedVersion` so a
stale screen receives `409 VERSION_CONFLICT` and can reload the authoritative
record.

An administrator can create a walk-in job or convert a confirmed appointment.
Appointment conversion and job creation share one MongoDB transaction. A job
stores at most one appointment link, and the unique partial index prevents two
jobs from converting the same appointment. The service locks the active vehicle
and customer so archival cannot race with job creation or progress updates.

## Routes

| Method   | Route       | Access                                                                 |
| -------- | ----------- | ---------------------------------------------------------------------- |
| `POST`   | `/jobs`     | Admin; creates a waiting job and assigns an active mechanic            |
| `GET`    | `/jobs`     | Admin, assigned mechanic or owning customer; paginated and role scoped |
| `GET`    | `/jobs/:id` | Admin, assigned mechanic or owning customer                            |
| `PATCH`  | `/jobs/:id` | Admin or assigned mechanic; requires `expectedVersion`                 |
| `DELETE` | `/jobs/:id` | Admin; archives only completed or cancelled jobs                       |

Create accepts `{ vehicleId, appointmentId?, mechanicId, summary }`. When
`appointmentId` is supplied, it must reference a confirmed active appointment
for the same vehicle. PATCH accepts an allowlist of job fields; mechanics can
change status and notes, while assignment and summary changes are admin-only.
Customer data is always derived from the vehicle relationship rather than a
client-supplied customer ID.

## Client

The Repair jobs screen is available to all authenticated roles. It lists only
records the server authorizes for the current user. Administrators can create,
assign, reassign and archive eligible jobs; assigned mechanics can update
progress and notes. Customers see the status, summary and customer note without
internal workshop fields.

The administrator creation form searches and paginates vehicle records. After a
vehicle is selected, confirmed appointments are filtered to that vehicle and
paginated separately, including records beyond the first page.
