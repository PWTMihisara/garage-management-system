# Garage Management System

A full-stack garage management system for PUSL3120, built with React, Node.js,
Express, MongoDB and WebSockets. The foundation provides a React workspace,
Express health/readiness endpoints and a MongoDB replica-set setup. Authentication
adds customer registration, login/logout, server sessions and role/ownership
guards. Customer management adds an admin directory, walk-in records, customer
self-service profiles and safe archival. Vehicle management adds owner-scoped
registration, a searchable directory and retained service history. Appointment
management adds slot availability, booking, admin confirmation and versioned
cancellation. Other business
CRUD modules and WebSocket
delivery are not implemented yet.

See [setup and verification](docs/setup.md) for installation, separate client/API/database
processes, Docker Compose, tests and the current verification limits.
See [authentication](docs/modules/auth.md) for session/CSRF behavior, staff seeding
and authentication verification. See [customer management](docs/modules/customers.md)
for customer permissions, archival, integration requirements and verification.
See [vehicle management](docs/modules/vehicles.md) for registration, ownership,
service history and dependent-write integration. See [appointments](docs/modules/appointments.md)
for Colombo scheduling, booking conflicts, lifecycle rules and job conversion.

## Team responsibilities

| Member                             | GitHub account     | Assigned issues       |
| ---------------------------------- | ------------------ | --------------------- |
| Leader / Customers                 | @PWTMihisara       | #1, #6, #10, #12, #13 |
| Vehicles / Foundation              | @dineth-vimukthi   | #2, #7                |
| Appointments / Authentication      | @imanthaisira-beep | #3, #8                |
| Repair jobs / Real-time updates    | @ItsTharu          | #4, #9                |
| Spare parts / Testing coordination | @Bhashi0426        | #5, #11               |

Each member implements their module's frontend, backend, and tests. Everyone
contributes evidence to the report and narrates their own work in the video.

## Set up checks in VS Code

Use Node.js 22.14 or newer (Node.js 22 is selected by `.nvmrc`):

```sh
git clone https://github.com/PWTMihisara/garage-management-system.git
cd garage-management-system
git switch dev
npm install
npm run check
```

`npm install` runs `prepare` to install Husky hooks. Accept the recommended ESLint
and Prettier VS Code extensions when prompted. This setup is required separately
on every member's computer. See [the contribution guide](docs/contributing.md)
for branch protection, file ownership, and local hook troubleshooting.

## Branches

- `main`: stable release/submission branch.
- `dev`: integration branch; members open feature PRs here.
- `feature/<name>-<task-description>`: one task branch created from `dev`, without
  the issue number in its name.

The leader promotes tested work from `dev` to `main` using a PR. Both shared
branches need required checks and review protection.

## Planning baseline

Review the proposed [requirements](docs/requirements/README.md),
[acceptance criteria](docs/requirements/acceptance-criteria.md),
[architecture](docs/architecture/README.md),
[data model](docs/architecture/data-model.md),
[API contract](docs/architecture/api-contract.md) and
[team handoffs](docs/team.md) before implementing the foundation.
These are planning documents awaiting team review, not completed application features.

## Checks

- Pre-commit: tracked-file hygiene, ESLint and formatting for staged files.
- Pre-push: tracked-file hygiene, ESLint, formatting, and contribution-policy tests.
- GitHub Code quality: the same checks; application tests/build are required when
  `client/package.json` or `server/package.json` is introduced.
- GitHub Target branch contribution policy: PR author must own each linked open issue; changed
  files must stay inside that issue's approved paths. The leader can change shared
  files but must still link an issue assigned to them. Policy comes from the PR's
  target branch, so development allocation changes can stay on `dev`.
- Repository planning setup: creates milestones and area labels while preserving
  assignees. Only the leader can run this workflow.

Root tooling dependencies have exact direct versions. The foundation owner must
commit the generated root `package-lock.json`; CI uses `npm ci` whenever it exists
and uses `npm install` during the initial bootstrap only. Application packages
must include lockfiles and real test scripts from their first PR.

## Assessment evidence

The required submission consists of a PDF report of at most 2,000 words, source
and tests in the required GitHub Classroom repository, and one unlisted YouTube
video of at most 8 minutes. Confirm the repository arrangement with the lecturer.
Declare AI assistance and include the required signed declaration. These tooling
checks do not replace application unit, integration, system, or usability tests.

## License

This project is licensed under the [MIT License](LICENSE).
Copyright (c) 2026 Garage Management System contributors.
