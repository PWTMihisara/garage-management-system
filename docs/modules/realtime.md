# Realtime job status

Status: authenticated Socket.IO delivery is implemented for repair status
changes. The server accepts connections at `/api/socket.io`; the client selects
the WebSocket transport explicitly.

## Authentication and authorization

The browser first calls `GET /api/v1/auth/csrf`, then connects with the existing
HttpOnly session cookie and the returned CSRF token in the Socket.IO auth
payload. The server requires an exact configured `Origin`, resolves the live
session without exposing a session ID to the browser, and checks the session
again on messages and every 15 seconds. Revoked, expired, or deactivated
sessions are disconnected.

Customer and admin rooms are assigned from the authenticated identity. Mechanics
are assigned a server controlled room for their own identity. A client may send
`job:subscribe` with `{ "jobId": "..." }`; the server checks the existing job
service permissions before joining the job room and acknowledges `{ ok: true }`
or a generic authorization failure. Assignment changes recheck every existing
subscriber and remove mechanics who no longer have access.

After the job store's update operation returns successfully, the service emits
`job.status.updated` with only `{ jobId, status, version, updatedAt }`. The
realtime server routes it to admins, the vehicle's owning customer, and the
currently assigned mechanic. Notes and other job details stay on the authorized
HTTP detail endpoint. Status edits which fail validation, conflict, or fail to
persist do not publish an event.

The Jobs screen applies the next sequential version immediately. Duplicate or
older versions are ignored; a version gap triggers an authoritative list/detail
fetch. A fresh authoritative list and subscriptions are requested on each
connection, including reconnects. Selecting a job also uses the authorized
detail API, so the event never becomes a source of private job fields.

## Verification and two-client demonstration

Run the real transport and authorization tests from the repository root:

```sh
npm --prefix server run test:realtime
npm --prefix client run test:realtime
```

The server test starts an HTTP server and connects multiple Socket.IO clients
with `transports: ['websocket']`; it asserts the negotiated transport name,
authorized delivery to the owner and assigned mechanic, rejection of unrelated
customers and mechanics, trusted-Origin and CSRF checks, the minimal event
payload, and disconnect after session revocation. The client test covers
WebSocket-only setup and monotonic version handling.

For a visible demo, start the app and sign in from two browser sessions: a
mechanic assigned to a repair job and that vehicle's customer. Keep the repair
job screen open in both sessions. Change the status from the mechanic screen.
Both screens should update without refresh. The server tests provide the
transport evidence (`websocket`) and can be used when a browser recording is not
available.

```mermaid
sequenceDiagram
    participant UI as Customer / staff screen
    participant RT as Authenticated Socket.IO
    participant Jobs as Job service and database
    UI->>RT: Connect with session cookie and CSRF token
    UI->>RT: job:subscribe {jobId}
    RT->>Jobs: Authorize job access
    Jobs-->>RT: Authorized role-scoped job
    UI->>Jobs: PATCH status with expectedVersion
    Jobs->>Jobs: Persist transaction and commit
    Jobs-->>RT: statusUpdated event after persistence
    RT-->>UI: job.status.updated {status, version}
    UI->>Jobs: GET authorized state after reconnect or version gap
```
