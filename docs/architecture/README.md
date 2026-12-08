# System architecture and design decisions

Status: proposed implementation baseline for review under Issue #6.

## Component architecture

Use a **modular monolith**: one Node.js/Express application with separate business
modules, one MongoDB database and a React browser client. HTTP and Socket.IO share
the Node.js server. Each member owns a vertical feature slice rather than a
separate backend service, reducing integration and deployment overhead.

```mermaid
flowchart LR
  Customer[Customer browser - React]
  Staff[Staff browser - React]
  HTTP[Node.js - Express API]
  Auth[Authentication and authorization]
  Modules[Customers - Vehicles - Appointments - Jobs - Parts]
  Events[Socket.IO - authorized job channels]
  DB[(MongoDB replica set)]
  Customer -->|HTTP JSON| HTTP
  Staff -->|HTTP JSON| HTTP
  HTTP --> Auth
  Auth --> Modules
  Modules --> DB
  Modules -->|After database commit| Events
  Events <-->|WebSocket events| Customer
  Events <-->|WebSocket events| Staff
  Auth -.->|Session checks| Events
```

The frontend communicates only through the API/events; it never accesses MongoDB
directly. Multiple browser clients share backend state. Use separate client/API/DB
processes for development. A Vite proxy forwards `/api` and the Socket.IO path to
Node.js. For the initial release the Node.js server may also serve the built React
assets, keeping browser/API requests on one origin without another server type.

## Proposed folder structure

```text
client/
  src/
    main.jsx
    App.jsx
    components/                  # Shared UI, owned by foundation/leader agreement
    lib/                         # Shared HTTP client and agreed helpers
    features/
      auth/
      customers/
      vehicles/
      appointments/
      jobs/
      parts/
    realtime/                    # Socket connection and event handling
  tests/<feature>/
server/
  src/
    app.js                       # App composition, exported for API tests
    index.js                     # Connect database and listen
    config/
    middleware/auth.js
    modules/<feature>/
      routes.js
      controller.js
      service.js
      model.js
      validation.js
    realtime/
  tests/<feature>/
docs/
  requirements/
  architecture/
  modules/
  testing/
  team.md
```

Foundation owns composition files; module owners supply route registration and
service exports through an agreed integration PR. File scope is governed by the
existing `.github/issue-scopes.json`; this diagram does not silently grant write
scope. Request a leader-approved change for additional shared files.

## Request and event flow

```mermaid
sequenceDiagram
  participant M as Mechanic browser
  participant A as Node.js API
  participant D as MongoDB
  participant S as Socket.IO
  participant C as Customer browser
  M->>A: PATCH job status with session and expected version
  A->>A: Validate input, assignment and state transition
  A->>D: Persist status and increment version
  D-->>A: Committed authorized update
  A->>S: Publish job.status.updated
  S-->>C: Customer-safe event to authorized room
  A-->>M: Updated job response
  C->>A: Refetch authorized job when needed
```

Only publish after commit. Events are notifications, not the only source of truth;
reconnect performs an HTTP reload. Do not send internal notes or full database
documents in a customer event.

## Decisions and rationale

| Decision                    | Proposed application                                                        | Tradeoff / evidence to collect                                                            |
| --------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| React + JavaScript/JSX      | Shared frontend and existing ESLint support                                 | TypeScript is deferred unless the team adds parser/type-check support first               |
| Node.js + Express           | One API and event server, satisfying the required Node.js backend           | Avoid five independently deployed services for this project scope                         |
| MongoDB + Mongoose          | Schemas, references, indexes and transaction boundaries                     | MongoDB does not supply application-level foreign-key permissions; services validate them |
| Controllers/services/models | HTTP parsing, business rules and persistence separated                      | Keep a small module structure; avoid abstractions without a real use                      |
| DRY                         | Shared auth, error format, pagination and HTTP client                       | Modules retain domain-specific validation rather than a giant generic CRUD service        |
| Single responsibility       | A booking service handles slot rules; a job service handles job transitions | Review actual implementation examples before claiming SOLID compliance                    |
| Session cookies             | MongoDB-backed server sessions, shared by HTTP and sockets                  | Requires CSRF protection and consistent same-origin proxy configuration                   |
| Transactions                | Appointment-to-job conversion and stock-plus-usage writes                   | Local and CI MongoDB must support transactions                                            |
| Authenticated Socket.IO     | Restricted notifications between real clients                               | Verify actual WebSocket transport and authorization, not only polling                     |

These are planned examples; they must not be described as implemented design
practice in the assessment until the code demonstrates them.

## Foundation and CI handoff

- #7 selects compatible dependency versions, commits lockfiles and documents setup.
- Use Node.js 22 to match the existing `.nvmrc` and CI configuration.
- #7 sets up MongoDB 7 as a replica set for transaction tests. A single-node
  development replica set is acceptable; it provides no high-availability claim.
- The current CI MongoDB service is standalone. The leader must update #10's CI
  setup to initialize a replica set before transaction-dependent integration tests
  are enabled. Do not treat the existing service as transaction-ready.
- Maintain the existing lint/format/policy checks. Add real application tests and
  a client build as the packages are introduced; document deployment separately.

MongoDB multi-document transactions require a replica set or sharded deployment;
see [MongoDB transaction guidance](https://www.mongodb.com/docs/manual/data-modeling/enforce-consistency/transactions/).

See [data structures](data-model.md), [API and event contracts](api-contract.md)
and [team workflow](../team.md).
