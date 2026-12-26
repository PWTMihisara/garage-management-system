import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAuthClient } from '../src/features/auth/client.js';

test('bootstrap creates an anonymous CSRF session and treats 401 identity as signed out', async () => {
  const calls = [];
  const client = createAuthClient(async (path) => {
    calls.push(path);
    if (path === '/auth/csrf')
      return { data: { csrfToken: 'anonymous-token' } };
    throw Object.assign(new Error('Please sign in.'), { status: 401 });
  });
  assert.equal(await client.bootstrap(), null);
  assert.deepEqual(calls, ['/auth/csrf', '/auth/me']);
});

test('sign-in replaces the CSRF token used on subsequent writes and logout', async () => {
  const user = { id: 'one', displayName: 'Test', role: 'customer' };
  const client = createAuthClient(async (path, options) => {
    if (path === '/auth/csrf') return { data: { csrfToken: 'anonymous' } };
    if (path === '/auth/login') {
      assert.equal(options.csrfToken, 'anonymous');
      return { data: { user, csrfToken: 'authenticated' } };
    }
    assert.equal(options.csrfToken, 'authenticated');
    if (path === '/auth/logout') assert.deepEqual(options.body, {});
    return path === '/auth/logout' ? undefined : { data: {} };
  });
  assert.deepEqual(
    await client.login({ email: 'test@example.test', password: 'fictional' }),
    user,
  );
  await client.request('/vehicles', { method: 'POST', body: {} });
  await client.logout();
});

test('protected request expiry notifies the UI without retrying a write', async () => {
  let ended = 0;
  let writes = 0;
  const client = createAuthClient(
    async (path) => {
      if (path === '/auth/csrf') return { data: { csrfToken: 'token' } };
      writes++;
      throw Object.assign(new Error('Expired'), { status: 401 });
    },
    () => {
      ended++;
    },
  );
  await assert.rejects(
    client.request('/vehicles', { method: 'POST', body: {} }),
    { status: 401 },
  );
  assert.equal(ended, 1);
  assert.equal(writes, 1);
});

test('bootstrap network errors remain errors rather than appearing as signed-out success', async () => {
  const client = createAuthClient(async () => {
    throw new Error('Network unavailable');
  });
  await assert.rejects(client.bootstrap(), /Network unavailable/);
});

test('concurrent bootstrap calls share one session initialization', async () => {
  let csrfCalls = 0;
  const user = { id: 'one', role: 'admin', displayName: 'Test Admin' };
  const client = createAuthClient(async (path) => {
    if (path === '/auth/csrf') {
      csrfCalls++;
      return { data: { csrfToken: 'token' } };
    }
    return { data: user };
  });
  assert.deepEqual(
    await Promise.all([client.bootstrap(), client.bootstrap()]),
    [user, user],
  );
  assert.equal(csrfCalls, 1);
});

test('failed logout retains the authenticated session so the UI can retry', async () => {
  const client = createAuthClient(async (path) => {
    if (path === '/auth/csrf') return { data: { csrfToken: 'token' } };
    throw Object.assign(new Error('Network unavailable'), {
      code: 'NETWORK_ERROR',
    });
  });
  await assert.rejects(client.logout(), { code: 'NETWORK_ERROR' });
});

test('logout refreshes a stale CSRF token once and handles an already expired account', async () => {
  let attempts = 0;
  let tokens = 0;
  const client = createAuthClient(async (path) => {
    if (path === '/auth/csrf')
      return { data: { csrfToken: `token-${++tokens}` } };
    attempts++;
    throw attempts === 1
      ? Object.assign(new Error('Stale token'), {
          status: 403,
          code: 'CSRF_INVALID',
        })
      : Object.assign(new Error('Expired session'), { status: 401 });
  });
  await client.logout();
  assert.equal(attempts, 2);
  assert.equal(tokens, 2);
});

test('self-archival forgets the old CSRF token before the next sign-in', async () => {
  let bootstraps = 0;
  const used = [];
  const client = createAuthClient(async (path, options) => {
    if (path === '/auth/csrf')
      return { data: { csrfToken: `anonymous-${++bootstraps}` } };
    used.push(options.csrfToken);
    return { data: { user: { id: 'fictional' }, csrfToken: 'signed-in' } };
  });
  await client.login({});
  client.forgetSession();
  await client.login({});
  assert.equal(bootstraps, 2);
  assert.deepEqual(used, ['anonymous-1', 'anonymous-2']);
});
