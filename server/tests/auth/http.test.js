import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createApp } from '../../src/app.js';
import { createAuthModule } from '../../src/modules/auth/index.js';
import { fakePasswords, memoryStore, testConfig } from './helpers.js';

async function setup(t) {
  const store = memoryStore();
  const authentication = createAuthModule({
    store,
    config: testConfig,
    passwords: fakePasswords,
  });
  const server = createServer(
    createApp({
      middleware: authentication.middleware,
      routes: [{ path: '/auth', router: authentication.router }],
    }),
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  const url = `http://127.0.0.1:${server.address().port}/api/v1`;
  function browser() {
    return {
      cookie: '',
      csrfToken: '',
      async request(
        path,
        {
          method = 'GET',
          body,
          origin = testConfig.appOrigins[0],
          csrfToken = this.csrfToken,
          cookie = this.cookie,
        } = {},
      ) {
        const headers = {
          ...(origin ? { Origin: origin } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
          ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        };
        const response = await fetch(`${url}${path}`, {
          method,
          headers,
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        });
        for (const value of response.headers.getSetCookie())
          if (value.startsWith('garage.sid='))
            this.cookie = value.split(';')[0];
        const data = response.status === 204 ? null : await response.json();
        if (data?.data?.csrfToken) this.csrfToken = data.data.csrfToken;
        return { status: response.status, data, headers: response.headers };
      },
    };
  }
  return { store, auth: authentication.auth, browser };
}

const registration = {
  fullName: 'Fictional Customer',
  email: 'CUSTOMER@example.test',
  phone: '+94 71 234 5678',
  password: 'fictional customer password',
};

test('CSRF bootstrap issues only a protected cookie and identity reads require login', async (t) => {
  const { browser } = await setup(t);
  const client = browser();
  assert.equal((await client.request('/auth/me')).status, 401);
  const csrf = await client.request('/auth/csrf');
  assert.equal(csrf.status, 200);
  assert.deepEqual(Object.keys(csrf.data.data), ['csrfToken']);
  const cookie = csrf.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Path=\//);
  assert.doesNotMatch(cookie, /; Secure/);
  assert.equal(csrf.headers.get('cache-control'), 'no-store');
});

test('registration creates customer identity, rotates cookie/token and invalidates the anonymous session', async (t) => {
  const { browser, store } = await setup(t);
  const client = browser();
  await client.request('/auth/csrf');
  const previous = client.cookie;
  const oldCsrf = client.csrfToken;
  const result = await client.request('/auth/register', {
    method: 'POST',
    body: registration,
  });
  assert.equal(result.status, 201);
  assert.equal(result.data.data.user.role, 'customer');
  assert.ok(result.data.data.user.customerId);
  assert.notEqual(client.cookie, previous);
  assert.notEqual(client.csrfToken, oldCsrf);
  assert.equal(store.users.size, 1);
  assert.equal((await client.request('/auth/me')).status, 200);
  const invalidated = await browser().request('/auth/me', { cookie: previous });
  assert.equal(invalidated.status, 401);
  assert.doesNotMatch(
    JSON.stringify(result.data),
    /password|sessionId|test-only/,
  );
});

test('role injection and invalid registration fail without creating an account', async (t) => {
  const { browser, store } = await setup(t);
  const client = browser();
  await client.request('/auth/csrf');
  const result = await client.request('/auth/register', {
    method: 'POST',
    body: { ...registration, role: 'admin' },
  });
  assert.equal(result.status, 400);
  assert.equal(result.data.error.code, 'VALIDATION_ERROR');
  assert.equal(store.users.size, 0);
});

test('logout requires Origin and the latest CSRF token, then revokes the server session', async (t) => {
  const { browser, auth } = await setup(t);
  const client = browser();
  await client.request('/auth/csrf');
  const oldCsrf = client.csrfToken;
  await client.request('/auth/register', {
    method: 'POST',
    body: registration,
  });
  const signedInCookie = client.cookie;
  for (const options of [
    { origin: '' },
    { origin: 'https://evil.example' },
    { csrfToken: '' },
    { csrfToken: oldCsrf },
  ]) {
    const response = await client.request('/auth/logout', {
      method: 'POST',
      body: {},
      ...options,
    });
    assert.equal(response.status, 403);
    assert.equal(response.data.error.code, 'CSRF_INVALID');
  }
  let revoked;
  auth.events.once('sessionRevoked', (id) => {
    revoked = id;
  });
  const logout = await client.request('/auth/logout', {
    method: 'POST',
    body: {},
  });
  assert.equal(logout.status, 204);
  assert.ok(revoked);
  assert.match(logout.headers.get('set-cookie'), /garage.sid=;/);
  assert.equal(
    (await browser().request('/auth/me', { cookie: signedInCookie })).status,
    401,
  );
});

test('customer/mechanic cannot list mechanics; admin gets only minimal active options', async (t) => {
  const { browser, store } = await setup(t);
  await store.addUser({ email: 'admin@example.test', role: 'admin' });
  const mechanic = await store.addUser({
    email: 'mechanic@example.test',
    role: 'mechanic',
  });
  await store.addUser({
    email: 'inactive@example.test',
    role: 'mechanic',
    active: false,
  });
  await store.addUser();
  for (const [email, expected] of [
    ['customer@example.test', 403],
    ['mechanic@example.test', 403],
    ['admin@example.test', 200],
  ]) {
    const client = browser();
    await client.request('/auth/csrf');
    assert.equal(
      (
        await client.request('/auth/login', {
          method: 'POST',
          body: { email, password: 'a-long-test-password' },
        })
      ).status,
      200,
    );
    const result = await client.request('/auth/mechanics');
    assert.equal(result.status, expected);
    if (expected === 200)
      assert.deepEqual(result.data.data, [
        { id: mechanic._id, displayName: mechanic.displayName },
      ]);
  }
});

test('account deactivation invalidates the next authenticated HTTP request', async (t) => {
  const { store, browser } = await setup(t);
  const user = await store.addUser();
  const client = browser();
  await client.request('/auth/csrf');
  await client.request('/auth/login', {
    method: 'POST',
    body: { email: user.email, password: 'a-long-test-password' },
  });
  user.active = false;
  assert.equal((await client.request('/auth/me')).status, 401);
});
