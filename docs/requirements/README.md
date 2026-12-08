# Requirements baseline

Status: **Proposed for team review under Issue #6; not an implementation report.**
No customer interviews or usability studies have been conducted. The problems and
benefits below are design assumptions to validate with the team and tutor.

## Purpose and users

Build a garage service/repair management application that connects customer and
vehicle records, appointments, repair jobs and spare parts. The intended benefit
is a shared record of scheduled work, repair progress and parts usage instead of
separate paper records or messages. This benefit has not yet been measured.

| Role     | Main needs                                                                               |
| -------- | ---------------------------------------------------------------------------------------- |
| Customer | Maintain their profile/vehicles, book or cancel appointments, view their repair progress |
| Mechanic | View assigned jobs and related vehicle details, record notes, update repair progress     |
| Admin    | Maintain records, confirm appointments, assign mechanics, manage inventory               |

Receptionist duties use the `admin` role for the initial version. This is a scope
decision, not a claim that receptionists should have all privileges in a deployed
business. Review a separate receptionist role if the team expands the system.

## Initial workflow

1. A customer registers; the system creates their account and linked profile.
2. The customer adds a vehicle and requests an available service appointment.
3. An admin confirms the appointment and creates a job assigned to a mechanic.
4. The mechanic records progress and notes. Authorized screens receive live updates.
5. An admin records parts used on the job; stock decreases consistently.
6. The customer views the completed job and their vehicle's service history.

An admin may also create a walk-in customer, vehicle and job without an appointment.
A walk-in profile has no login account unless a future verified linking process is
implemented; do not link an account merely because its email matches a profile.

## Priorities and boundaries

| Priority | Included functionality                                                                            | Issues                    |
| -------- | ------------------------------------------------------------------------------------------------- | ------------------------- |
| Must     | Runnable React client, Node.js/Express API, MongoDB persistence                                   | #7                        |
| Must     | Registration, login/logout, server-side role and ownership checks                                 | #8                        |
| Must     | Customer, vehicle, appointment, job and spare-part CRUD                                           | #1–#5                     |
| Must     | Authenticated WebSocket repair-status updates between clients                                     | #9                        |
| Must     | Validation, conflict handling, automated and manual test evidence                                 | All module owners, #11    |
| Must     | Repository workflow, CI, report and narrated group demonstration                                  | #10, #12, #13             |
| Should   | List pagination/filtering, reconnect recovery and vehicle service history                         | Relevant module owners    |
| Deferred | Online payments, invoices, SMS/email delivery, AI diagnosis, multiple garages, advanced analytics | Outside the initial scope |

CRUD includes create, list/detail, update and safe deletion. Referenced records
are archived instead of erasing service history. Do not count authentication or
five similar tables as substitutes for five members' distinct CRUD contributions.

## Proposed operating assumptions

- One garage, one concurrent appointment per slot, 60-minute slots.
- Opening hours: Monday–Saturday, 09:00–17:00 in `Asia/Colombo`; last slot at 16:00.
- Store timestamps in UTC; display local dates/times with an explicit timezone.
- Allow future bookings up to 30 days ahead; reject past or out-of-hours slots.
- Both requested and confirmed appointments reserve a slot. Cancellation frees it.
- Converting an appointment to a job retains its slot reservation.
- A mechanic updates assigned jobs; inventory writes remain an admin responsibility.
- Prices use integer LKR minor units; no payment processing is included.
- Use fictional test data. Usability participants are other students, following
  university ethics requirements; do not recruit real garage customers.

These are proposed rules for a demonstrable system, not facts supplied by a garage.
Record agreed changes in the PR before implementation diverges from the baseline.

## Quality and evidence requirements

- All private reads and writes enforce permissions in the API, not only the UI.
- Reject malformed input, duplicate registration numbers/SKUs, slot conflicts and
  insufficient stock with documented errors.
- Show loading, empty, validation and server-error states in the UI.
- Support separate client/API/database processes and access from multiple clients.
- Provide repeatable install/run instructions and placeholder environment examples.
- Each module owner supplies unit/integration tests and explains their implementation.
- Record integrated system tests, student usability results and resulting changes.
- Demonstrate two browser clients receiving authorized live updates without refresh.
- Preserve genuine CI results, diagrams and representative code for the report/video.

No response-time benchmark, test pass rate or usability result is claimed yet.

## Readiness checklist

- [ ] All available members review the workflow, roles and operating assumptions.
- [ ] Module owners agree the [data model](../architecture/data-model.md) and
      [API contract](../architecture/api-contract.md).
- [x] The fifth member is confirmed as @Bhashi0426 and assigned #5/#11.
- [x] Publish Bhashi's trusted ownership allocation to `dev` through PR #16.
- [ ] Complete the target-branch checker migration in the contribution guide.
- [ ] The tutor confirms the required GitHub Classroom submission arrangement.
- [ ] Foundation and CI owners agree MongoDB replica-set setup for transactions.

Classroom confirmation and activation of the target-branch checker are still pending;
do not mark them complete because this document exists. This is working planning material,
not the final 2,000-word report. Declare AI assistance in the eventual submission.

See [acceptance criteria](acceptance-criteria.md), [architecture](../architecture/README.md)
and [team ownership](../team.md).
