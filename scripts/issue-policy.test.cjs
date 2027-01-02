const { test } = require('node:test');
const assert = require('node:assert/strict');
const { evaluate, linkedIssues } = require('./issue-policy.cjs');
const policy = {
  leader: 'leader',
  owners: { 2: 'member', 7: 'member' },
  issues: {
    2: ['client/src/features/vehicles/', 'docs/vehicles.md'],
    7: ['client/src/App.jsx'],
  },
};
const issue = { number: 2, state: 'open', assignees: [{ login: 'member' }] };
const input = (overrides = {}) => ({
  author: 'member',
  body: 'Closes #2',
  files: [{ filename: 'client/src/features/vehicles/Form.jsx' }],
  issues: [issue],
  policy,
  ...overrides,
});

test('extracts unique local closing references and ignores examples/comments', () => {
  assert.deepEqual(
    linkedIssues(
      'Closes #2; fixes #7; resolves #2. ```Closes #8``` <!-- Closes #9 -->',
    ),
    [2, 7],
  );
});
test('accepts the assigned member and their module', () =>
  assert.deepEqual(evaluate(input()), []));
test('repair job owner may integrate only the approved shared entry points', () => {
  const jobInput = input({
    author: 'ItsTharu',
    body: 'Closes #4',
    issues: [{ number: 4, state: 'open', assignees: [{ login: 'ItsTharu' }] }],
    policy: require('../.github/issue-scopes.json'),
    files: [
      { filename: 'client/package.json' },
      { filename: 'client/src/App.jsx' },
      { filename: 'server/package.json' },
      { filename: 'server/src/index.js' },
      { filename: 'server/tests/jobs/integration/jobs.test.js' },
    ],
  });
  assert.deepEqual(evaluate(jobInput), []);
  assert.match(
    evaluate({
      ...jobInput,
      files: [{ filename: 'client/src/main.jsx' }],
    }).join(' '),
    /Outside assigned scope/,
  );
});
test('realtime owner may integrate only the approved shared entry points', () => {
  const realtimeInput = input({
    author: 'ItsTharu',
    body: 'Closes #9',
    issues: [{ number: 9, state: 'open', assignees: [{ login: 'ItsTharu' }] }],
    policy: require('../.github/issue-scopes.json'),
    files: [
      { filename: 'client/package.json' },
      { filename: 'client/package-lock.json' },
      { filename: 'server/package.json' },
      { filename: 'server/package-lock.json' },
      { filename: 'server/src/index.js' },
      { filename: 'server/src/realtime/index.js' },
    ],
  });
  assert.deepEqual(evaluate(realtimeInput), []);
  assert.match(
    evaluate({
      ...realtimeInput,
      files: [{ filename: 'client/src/App.jsx' }],
    }).join(' '),
    /Outside assigned scope/,
  );
});
test('compares usernames case-insensitively', () =>
  assert.deepEqual(evaluate(input({ author: 'MEMBER' })), []));
test('rejects a missing issue link', () =>
  assert.ok(evaluate(input({ body: 'Finished work' })).length));
test('rejects another members issue', () =>
  assert.match(evaluate(input({ author: 'other' })).join(' '), /not assigned/));
test('rejects unassigned and closed issues', () => {
  assert.ok(evaluate(input({ issues: [{ ...issue, assignees: [] }] })).length);
  assert.ok(
    evaluate(input({ issues: [{ ...issue, state: 'closed' }] })).length,
  );
});
test('rejects pull request numbers used as task issues', () =>
  assert.ok(
    evaluate(input({ issues: [{ ...issue, pull_request: {} }] })).length,
  ));
test('rejects changes to another module or policy files', () => {
  assert.match(
    evaluate(
      input({ files: [{ filename: 'server/src/modules/jobs/job.js' }] }),
    ).join(' '),
    /Outside assigned scope/,
  );
  assert.match(
    evaluate(
      input({ files: [{ filename: '.github/issue-scopes.json' }] }),
    ).join(' '),
    /Outside assigned scope/,
  );
});
test('rejects renamed files taken from another module', () =>
  assert.ok(
    evaluate(
      input({
        files: [
          {
            filename: 'client/src/features/vehicles/moved.js',
            previous_filename: 'client/src/features/jobs/job.js',
          },
        ],
      }),
    ).length,
  ));
test('checks deleted files and exact file boundaries', () => {
  assert.ok(
    evaluate(
      input({
        files: [
          { filename: 'client/src/features/jobs/job.js', status: 'removed' },
        ],
      }),
    ).length,
  );
  assert.ok(
    evaluate(input({ files: [{ filename: 'docs/vehicles.md.backup' }] }))
      .length,
  );
});
test('leader can change shared files but still needs an assigned issue', () => {
  const leaderIssue = { ...issue, assignees: [{ login: 'leader' }] };
  assert.deepEqual(
    evaluate(
      input({
        author: 'leader',
        policy: { ...policy, owners: { 2: 'leader' } },
        issues: [leaderIssue],
        files: [{ filename: '.github/workflows/ci.yml' }],
      }),
    ),
    [],
  );
  assert.ok(evaluate(input({ author: 'leader' })).length);
});
test('every linked issue must belong to the author', () =>
  assert.ok(
    evaluate(
      input({
        body: 'Closes #2; closes #7',
        issues: [
          issue,
          { ...issue, number: 7, assignees: [{ login: 'other' }] },
        ],
      }),
    ).length,
  ));
test('new issues fail until an approved scope exists', () =>
  assert.match(
    evaluate(input({ policy: { ...policy, issues: {} } })).join(' '),
    /leader-approved/,
  ));

test('rejects self-assignment to another members allocated issue', () => {
  assert.match(
    evaluate(
      input({
        author: 'other',
        issues: [{ ...issue, assignees: [{ login: 'other' }] }],
      }),
    ).join(' '),
    /leader-approved ownership/,
  );
});
