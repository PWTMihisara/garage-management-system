const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const evaluator = require('./issue-policy.cjs');

const workflow = readFileSync(
  resolve(__dirname, '../.github/workflows/target-branch-policy.yml'),
  'utf8',
);
const script = workflow
  .split('          script: |\n')[1]
  .split('\n')
  .map((line) => line.replace(/^ {12}/, ''))
  .join('\n');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const execute = new AsyncFunction(
  'github',
  'context',
  'core',
  'require',
  'process',
  'Buffer',
  script,
);
const policy = {
  leader: 'leader',
  owners: { 5: 'Bhashi0426' },
  issues: { 5: ['server/src/modules/parts/'] },
};

async function run({
  base = 'dev',
  policyFile = policy,
  files,
  readError,
} = {}) {
  const targetSha = `${base}-trusted-commit`;
  const pr = {
    number: 20,
    user: { login: 'Bhashi0426' },
    body: 'Closes #5',
    base: { ref: base, sha: targetSha },
    head: { sha: 'untrusted-pr-head' },
    changed_files: files?.length || 1,
  };
  const reads = [];
  const failures = [];
  const github = {
    rest: {
      pulls: { get: async () => ({ data: pr }), listFiles: 'list-files' },
      issues: {
        get: async () => ({
          data: {
            number: 5,
            state: 'open',
            assignees: [{ login: 'Bhashi0426' }],
          },
        }),
      },
      repos: {
        getContent: async (request) => {
          reads.push(request);
          if (readError) throw new Error('Target policy unavailable');
          return {
            data: {
              type: 'file',
              encoding: 'base64',
              content: Buffer.from(JSON.stringify(policyFile)).toString(
                'base64',
              ),
            },
          };
        },
      },
    },
    paginate: async () =>
      files || [{ filename: 'server/src/modules/parts/service.js' }],
  };
  await execute(
    github,
    {
      repo: { owner: 'example', repo: 'garage' },
      payload: { pull_request: { number: pr.number } },
    },
    { info: () => {}, setFailed: (message) => failures.push(message) },
    (path) => {
      assert.equal(path, '/trusted-checkout/scripts/issue-policy.cjs');
      return evaluator;
    },
    { env: { GITHUB_WORKSPACE: '/trusted-checkout' } },
    Buffer,
  );
  return { reads, failures, targetSha };
}

test('dev PR uses its trusted dev policy, allowing the new member', async () => {
  const result = await run();
  assert.deepEqual(result.failures, []);
  assert.equal(result.reads.length, 1);
  assert.equal(result.reads[0].ref, result.targetSha);
  assert.equal(result.reads[0].path, '.github/issue-scopes.json');
});

test('main PR uses main policy, not the more permissive dev allocation', async () => {
  const result = await run({
    base: 'main',
    policyFile: { ...policy, owners: { 5: null } },
  });
  assert.equal(result.reads[0].ref, 'main-trusted-commit');
  assert.match(result.failures.join(' '), /leader-approved ownership/);
});

test('changing policy in the PR cannot grant permission to change shared files', async () => {
  const result = await run({
    files: [{ filename: '.github/issue-scopes.json' }],
  });
  assert.equal(result.reads[0].ref, 'dev-trusted-commit');
  assert.match(result.failures.join(' '), /Outside assigned scope/);
});

test('missing target policy fails closed without trying another branch', async () => {
  const result = await run({ readError: true });
  assert.equal(result.reads.length, 1);
  assert.equal(result.reads[0].ref, 'dev-trusted-commit');
  assert.match(result.failures.join(' '), /Target policy unavailable/);
});

test('unsupported target branches fail before reading any policy', async () => {
  const result = await run({ base: 'untrusted-target' });
  assert.equal(result.reads.length, 0);
  assert.match(result.failures.join(' '), /Unsupported target branch/);
});

test('workflow checks out only the base commit and has no write-token permissions', () => {
  assert.match(
    workflow,
    /ref: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/,
  );
  assert.doesNotMatch(
    workflow,
    /head\.sha|statuses: write|contents: write|pull_request_target:/,
  );
});
