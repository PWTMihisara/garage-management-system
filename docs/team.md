# Team ownership and delivery workflow

Status: proposed shared baseline; individual acceptance requires team review.

## Ownership

| Member   | GitHub account     | Primary CRUD    | Supporting responsibilities                                            |
| -------- | ------------------ | --------------- | ---------------------------------------------------------------------- |
| Leader   | @PWTMihisara       | Customers #1    | Requirements/design #6, checkers #10, report #12, video/submission #13 |
| Member 2 | @dineth-vimukthi   | Vehicles #2     | Runnable foundation #7                                                 |
| Member 3 | @imanthaisira-beep | Appointments #3 | Authentication #8                                                      |
| Member 4 | @ItsTharu          | Repair jobs #4  | WebSocket updates #9                                                   |
| Member 5 | @Bhashi0426        | Spare parts #5  | Integrated/usability testing coordination #11                          |

Each member owns their feature's frontend, backend and tests. The testing
coordinator does not write everyone else's tests. All members contribute report
evidence, review the architecture and narrate their own implemented work.

Issues #5 and #11 are assigned to @Bhashi0426, who has repository write access.
The trusted `owners` entries in `.github/issue-scopes.json` allocate these issues
to Bhashi on `dev`. The new target-branch checker uses that policy for feature PRs;
complete the legacy-workflow migration in [the contribution guide](contributing.md).
The team now has five confirmed GitHub accounts.

## Start order and handoffs

| Stage | Work                | Ready when                                                                                                         |
| ----- | ------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 1     | Review #6 baseline  | Roles, scope, model/API contracts and open decisions have an agreed record                                         |
| 2     | Build #7 foundation | Client/API/database run reproducibly, package scripts/lockfiles exist and module boundaries are usable             |
| 3     | Implement #8 auth   | Session/CSRF/role contract is usable by the feature owners                                                         |
| 4     | Implement #1–#5     | Each owner builds their vertical slice against the agreed contracts; these can overlap once dependencies are clear |
| 5     | Integrate #9        | Persistent job progress and auth are available for live notifications                                              |
| 6     | Execute #11         | Integrated flows are runnable; test planning and module tests begin earlier                                        |
| 7     | Finalize #12/#13    | Actual functionality, tests and pipeline evidence match the report/video                                           |

#10 verification runs throughout development. Collect documentation and evidence
continuously instead of waiting until the last stage. A numbered issue is an
identifier, not its execution order.

## Branches and PRs

- Pull the latest `dev` before starting each task.
- Use one branch per issue: `feature/<name>-<task-description>`; **omit the issue
  number from the branch name**. Example: `feature/thamindu-requirements-architecture`.
- Follow the exact branch name and commands in the assigned issue. Member 5 uses
  `feature/bhashi0426-spare-parts-management` and
  `feature/bhashi0426-system-usability-testing`.
- Commit/stash work before switching branches. On the feature branch, merge the
  latest `origin/dev`, resolve conflicts and run `npm run check` plus module tests.
- **Feature PRs must target `dev`, not `main`.** Include `Closes #<issue-number>`
  in the description; keep issue numbers in PR links even though branch names omit them.
- Set the PR labels and milestone to match its issue; they are not assumed to copy
  automatically. Include actual test results/screenshots and request leader review.
- The leader's PR needs another member's review. Do not self-approve or treat an
  automated check as evidence of human review.
- Only after integration testing does the leader coordinate a separate `dev → main`
  release PR. Create a dedicated release task before that PR if needed; do not
  falsely close an unrelated implementation issue.

The private repository currently shows branch protection as **Not enforced**.
CI and ownership checks run, but they do not block all writes/merges on their own.
No direct feature pushes to shared branches, force pushes or unreviewed merges
are permitted by team agreement. Do not claim these are enforced GitHub permissions.

## Shared-file integration

Respect `.github/issue-scopes.json`. #7 owns foundation composition; #8 owns auth
contracts; #9 owns event wiring; #10 owns workflow/checker changes. A module PR
supplies a documented route/service export and coordinates registration with the
foundation owner instead of silently editing shared files.

For a new shared task, the leader first agrees its owner, labels, milestone and
paths and updates trusted policy where necessary. Discuss contract changes with
affected owners and update these documents in the same reviewed change.

## Review and outstanding decisions

- [ ] Available members review and accept or amend this proposed baseline.
- [ ] Confirm opening hours, slot capacity, horizon and lifecycle rules.
- [ ] Confirm server sessions/CSRF and transaction-ready MongoDB setup.
- [x] Confirm the fifth member and assign #5/#11 to @Bhashi0426.
- [x] Publish Bhashi's trusted ownership allocation to `dev` through PR #16.
- [ ] Activate the target-branch checker and disable only the legacy workflow.
- [ ] Ask the tutor how this personal repository maps to the required Classroom repo.
- [ ] Agree a different member to review the leader's planning PR.

No reviews, tutor confirmations or team meetings are claimed to have happened.
Record actual decisions in PR reviews and update the open checklist accordingly.
Substantial assessed implementation remains the students' work; understand all
adopted decisions and declare AI assistance in the submission documentation.

Start with the [requirements](requirements/README.md),
[acceptance criteria](requirements/acceptance-criteria.md),
[architecture](architecture/README.md), [data model](architecture/data-model.md)
and [API contract](architecture/api-contract.md).
