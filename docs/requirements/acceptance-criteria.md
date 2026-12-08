# Acceptance criteria and traceability

Status: proposed tests and expected behavior. None of the application tests below
has been executed yet. Every module includes its own frontend, backend and tests.

| ID     | Requirement / owner                           | Observable acceptance criteria                                                                                                                                                                                                                       |
| ------ | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-01  | Authentication — #8                           | A customer can register, sign in, fetch their identity and sign out. Duplicate email, invalid login and privileged signup attempts are rejected. After logout, the old session no longer accesses protected HTTP routes or live channels.            |
| FR-02  | Customers — #1                                | An admin can create/list/read/update/archive a customer. A customer can read/update/archive only their own profile under the deletion rules. Archived or referenced records cannot be erased through an unsafe delete.                               |
| FR-03  | Vehicles — #2                                 | Customers can create/list/read/update/archive their own vehicles; admins can manage all. Invalid customer references and duplicate normalized registrations fail. Customers cannot transfer ownership.                                               |
| FR-04  | Appointments — #3                             | A customer can request/list/read/update/cancel their own eligible appointments; an admin can confirm or cancel them. Concurrent requests for one active slot produce one reservation and one conflict. Invalid dates and unrelated vehicle IDs fail. |
| FR-05  | Repair jobs — #4                              | An admin can create/list/read/update/archive jobs and assign an active mechanic. Mechanics see and update only assigned jobs. Customers see only their own jobs and no internal notes. Invalid state changes fail.                                   |
| FR-06  | Parts — #5                                    | An admin can create/list/read/update/archive parts. Invalid SKU, price and stock inputs fail. Archived parts cannot be used, and historical usage remains readable.                                                                                  |
| FR-07  | Parts usage — #5 with #4                      | An admin can issue a positive quantity of a part to an active job. Stock and the usage entry commit together. Concurrent requests never make stock negative; retrying one request does not deduct twice.                                             |
| FR-08  | Real-time progress — #9                       | Updating an assigned job persists a new status, then delivers it to the owning customer and permitted staff clients without refreshing. Another customer cannot subscribe or receive that job. Reconnection reloads current authorized state.        |
| FR-09  | History and deletion — relevant module owners | Vehicle history includes retained completed jobs. Customer/vehicle archival is rejected while future appointments or active jobs exist. Archival does not destroy referenced history or expose it to another user.                                   |
| FR-10  | Validation and UI — all module owners         | Lists, details and forms handle loading/empty/error states. Server validation returns field errors; unauthorized or conflicting operations cannot be bypassed by sending a direct API request.                                                       |
| NFR-01 | Distributed operation — #7                    | A documented clean checkout starts the client/API/MongoDB services, and two clients can use the same API/database. Secrets and generated dependency folders are absent from source control.                                                          |
| NFR-02 | Testing — module owners and #11               | Unit/integration tests cover successful and failing operations. System/UAT records show actual inputs, expected/actual results, defects and retests; usability records include protocol, student participant count and changes.                      |
| NFR-03 | Development process — #10                     | Lint/format/policy checks run and retain actual results. A PR linked to another member's issue or outside its approved scope fails policy checks. Plan-limited branch protection is described honestly.                                              |
| DEL-01 | Deliverables — #12/#13                        | One report PDF is at most 2,000 words, includes working GitHub/YouTube links on page one, and provides actual evidence. One unlisted video is at most eight minutes, uses members' voices and includes tests/pipeline execution.                     |

## Representative test scenarios

1. **Ownership:** Customer A sends a read/update request for Customer B's vehicle;
   the API returns `404` and no private data.
2. **Booking race:** Two customers reserve the same eligible slot concurrently;
   one request succeeds and the other returns `409 SLOT_UNAVAILABLE`.
3. **Stock race:** A part has one unit; two distinct issue requests run concurrently.
   One succeeds, the other conflicts, and only one usage entry exists.
4. **Retry:** Repeating a successful parts-usage request with the same idempotency
   key returns the recorded result without another stock decrement. Reusing the key
   with a different payload returns a conflict.
5. **Status permissions:** An unrelated mechanic cannot update a job. Its assigned
   mechanic can make an allowed transition, which is visible to the owner live.
6. **Recovery:** Disconnect the customer's socket, update the job and reconnect;
   refetching the job shows the authoritative status even if the event was missed.
7. **Logout:** An existing socket and HTTP session lose access after logout or
   account deactivation; a fresh login is required.
8. **Archival:** Attempt to archive a vehicle with an active job; expect a conflict.
   After work is finished and future bookings are cleared, archival retains history.

Choose suitable tools during foundation setup. These are meaningful acceptance
targets, not instructions to claim all tests exist from the start.
