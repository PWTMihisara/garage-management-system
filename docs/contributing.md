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
Member 5 is @Bhashi0426 and owns #5/#11. Their allocation is already in `dev`;
feature PRs use that target branch's policy.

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

`Code quality` runs on PRs and pushes to `main` and `dev`. Its `Code quality` job
installs the committed root, client and server lockfiles with `npm ci`, runs the
repository checks and both application test suites, then builds the client. The
client and server packages and their lockfiles are required. Test scripts must
terminate in CI (no watch mode).

The separate `MongoDB integration` job starts MongoDB 7 as a single-node replica
set, waits for a writable primary, and runs `npm run test:db` against
`127.0.0.1:27017` with an explicit replica-set connection string. Transactions
in the application integration tests require this replica set; a standalone
MongoDB service is insufficient. Both jobs use read-only checkout credentials
and do not receive repository write permissions or application secrets. A job
failure remains visible but is not a merge block until branch protection requires
it. This setup provides CI; deployment is a later project task.

Local verification on 2026-12-29: `npm run check` passed repository hygiene,
ESLint, Prettier, and all 20 contribution-policy tests; the workflow YAML parsed
successfully. The new MongoDB CI job still needs a GitHub Actions run on its PR
before it can be reported as passing.

`Target branch contribution policy` checks GitHub PR authors and current GitHub
issue assignees, not forgeable commit-author text. Its check is named
`Issue ownership and scope (target branch)`.

For a feature PR into `dev`, it reads `.github/issue-scopes.json` from that PR's
`dev` base commit. For a release PR into `main`, it reads the `main` base commit.
The evaluator is also checked out from the trusted target commit; the PR's own
policy/evaluator changes cannot authorize that same PR. The workflow uses a
read-only token and does not install dependencies or execute application code.

This is a `pull_request` workflow so development changes can run without promoting
application work to `main`. As with other PR workflows, the proposed workflow file
itself can be modified by a contributor: leader review of workflow changes remains
necessary. Do not describe this as an unbypassable security boundary while branch
protection is not enforced.

If issue ownership/state changes after a PR check, edit the PR description (for
example, add a meaningful clarification) to refresh this check, or rerun its
workflow. There is no new issue-event/default-branch handler in this workflow.

### One-time migration from the legacy workflow

The legacy `Contribution policy` workflow uses `pull_request_target` and still
exists on the default branch until a future release. Merging its replacement into
`dev` alone does not stop that legacy handler. Keep `main` code untouched:

1. Commit/push this checker change and open its feature PR into `dev`.
2. Verify the new `Issue ownership and scope (target branch)` job passes and obtain
   review. Existing code-quality checks must still pass.
3. In GitHub **Actions**, select the old **Contribution policy** workflow, open its
   menu and choose **Disable workflow**. Disable only that legacy workflow; keep
   **Target branch contribution policy** and **Code quality** enabled.
4. Merge the reviewed checker PR into `dev`, then verify a Bhashi PR into `dev`
   using the already allocated #5/#11 policy.

The legacy workflow is removed from this feature branch, and disabling its old
workflow entry is a repository Actions setting, not a push to `main`. Historical
legacy check results remain. If protection is enabled later, require the new check
name and remove any requirement for the old status names. A normal tested release
can eventually carry the new workflow into `main`.

## Enable merge protection (repository owner)

The connector cannot change repository administration settings. In GitHub Settings,
configure a ruleset or branch protection for both `main` and `dev` where your plan supports it:

- Require a pull request before merging, at least one approval, and code-owner review.
- Dismiss stale approvals and require review of the latest changes.
- Require `Code quality`, `MongoDB integration`, and
  `Issue ownership and scope (target branch)` checks to pass, and require the
  branch to be current with its target branch.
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
