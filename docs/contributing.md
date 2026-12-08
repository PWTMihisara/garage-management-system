# Contribution guide

## Working on a task

1. Open an issue assigned to your GitHub account.
2. Pull the latest `dev` and create the branch named in your issue, such as
   `feature/dineth-vimukthi-vehicle-management`. Omit the issue number from the branch name.
3. Work within the issue's paths in `.github/issue-scopes.json`.
4. Run `npm run check`, plus your module's actual application tests.
5. Commit and push from VS Code or a terminal.
6. Open a PR to `dev`. Write `Closes #2` in the PR body (use your issue number).
7. Attach actual test results/screenshots and request the leader's review.

Set the PR labels and milestone to match its issue. The PR base/target must be
`dev`. Read the [team handoffs and proposed contracts](team.md) before starting;
keep the issue number in `Closes #2` even though branch names omit it.

The leader must add a path scope and trusted owner before assigning a new task.
Changing GitHub issue assignees alone does not change the approved owner. A member changing
shared files needs an assigned, appropriately scoped task; listing another
member's issue does not grant access. Renaming/deleting files is checked too.
Member 5 is @Bhashi0426 and owns #5/#11. Their ownership check requires the
prepared policy allocation to be published on `main`.

The leader promotes tested work with a `dev` → `main` PR. Use `main` as the
release/submission branch and `dev` as the integration branch. Do not push feature
work directly to either shared branch.

## What is installed locally

Run `npm install` once in your clone. Its `prepare` script installs Husky hooks.
Pre-commit checks staged JavaScript/JSX with ESLint and checks formatting of common
source/document files. Run `npm run format` to fix formatting, review it, and stage
again. Pre-push runs `npm run check` over the whole repository. The hygiene check
rejects common generated folders, private-key filenames and non-example `.env`
files. It is not a comprehensive secret scanner.

If hooks are missing, run `npm run prepare` and check `git config core.hooksPath`;
it should point to `.husky/_`. If VS Code cannot find Node.js, launch it from a
terminal where Node.js is available. Do not commit credentials or real `.env`
values. Use placeholder values in `.env.example`.

Hooks can be bypassed locally. Server-side required checks are necessary for
merge enforcement. The current ESLint configuration supports JavaScript and JSX;
if the team chooses TypeScript, add the parser and a real type-check script first.

## GitHub checks and limitations

`Code quality` runs on PRs and pushes to `main` and `dev`. Node.js 22 and a MongoDB 7 service
are available. Integration tests should use `MONGODB_URI`. Application packages
need their own committed `package-lock.json` and `test` script, and the client
also needs `build`. Test scripts must terminate in CI (no watch mode). Application
checks explicitly report modules not implemented yet instead of claiming a pass
for nonexistent tests. This setup provides CI; deployment is a later project task.

`Contribution policy` checks GitHub PR authors and current GitHub issue assignees,
not forgeable commit author text. Its separate `Issue ownership and scope` status
is refreshed when PRs change or issues are assigned/unassigned/closed/reopened.
It reads trusted policy from `main` and never executes PR code with a write token.
Issue labels and descriptions are documentation, not permission boundaries.

## Enable merge protection (repository owner)

The connector cannot change repository administration settings. In GitHub Settings,
configure a ruleset or branch protection for both `main` and `dev` where your plan supports it:

- Require a pull request before merging, at least one approval, and code-owner review.
- Dismiss stale approvals and require review of the latest changes.
- Require `Code quality` and `Issue ownership and scope` checks to pass, and require
  the branch to be current with its target branch.
- Require conversation resolution; disallow force pushes and branch deletion.
- Configure appropriate push restrictions and bypass permissions for the leader.

`.github/CODEOWNERS` requests the leader's review for every file. GitHub does not
allow authors to approve their own PRs; agree another reviewer/appropriate rules
for the leader's own changes. Availability of private-repository protections
depends on the GitHub plan. Until protection is enabled, failing checks are visible
but do not by themselves prevent a writer from merging or pushing to `main`.

No configuration here prevents someone editing another module on their own
computer. The issue policy controls which changes are eligible for merging when
combined with required checks and protected trusted policy. Repository admins
and explicitly allowed bypass actors remain trusted.

## Planning metadata

The leader-only `Repository planning setup` workflow creates five milestones and
area/priority labels, and attaches them to the existing issues without changing
assignees. Run it again through Actions if the initial run fails. Dates are not
invented; the team should agree its own milestone due dates.

## Evidence and integrity

Members must understand and explain their assessed work. Keep real test results,
UI screenshots and architecture notes. Declare AI assistance. Do not describe
these contribution-policy tests as application functionality tests.
