import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createApp } from '../../src/app.js';
import { createAuthModule } from '../../src/modules/auth/index.js';
import { createCustomerModule } from '../../src/modules/customers/index.js';
import { fakePasswords, memoryStore, testConfig } from '../auth/helpers.js';
import { memoryCustomerStore, contact } from './helpers.js';

async function setup(t) {
  const accounts = memoryStore();
  const store = memoryCustomerStore(accounts);
  const authentication = createAuthModule({
    store: accounts,
    config: testConfig,
    passwords: fakePasswords,
  });
  const customers = createCustomerModule({ store });
  const users = {};
  for (const role of ['admin', 'customer', 'mechanic']) {
    users[role] = await accounts.addUser({
      role,
      email: `${role}@example.test`,
    });
    if (role === 'customer')
      store.add({ _id: users[role].customerId, userId: users[role]._id });
  }
  const server = createServer(
    createApp({
      middleware: authentication.middleware,
      routes: [
        { path: '/auth', router: authentication.router },
        { path: '/customers', router: customers.router },
      ],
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
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function browser(role) {
    let cookie = '',
      csrf = '';
    async function request(
      path,
      {
        method = 'GET',
        body,
        origin = testConfig.appOrigins[0],
        token = csrf,
      } = {},
    ) {
      const response = await fetch(base + path, {
        method,
        headers: {
          Cookie: cookie,
          Origin: origin,
          'X-CSRF-Token': token,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const setCookie = response.headers
        .getSetCookie()
        .find((value) => value.startsWith('garage.sid='));
      if (setCookie) cookie = setCookie.split(';')[0];
      const data = response.status === 204 ? null : await response.json();
      if (data?.data?.csrfToken) csrf = data.data.csrfToken;
      return { status: response.status, ...data };
    }
    await request('/auth/csrf');
    if (role)
      assert.equal(
        (
          await request('/auth/login', {
            method: 'POST',
            body: {
              email: users[role].email,
              password: 'a-long-test-password',
            },
          })
        ).status,
        200,
      );
    return request;
  }
  return { browser, store, users };
}

test('customer HTTP CRUD preserves envelopes, pagination, validation and archival visibility', async (t) => {
  const { browser } = await setup(t);
  const admin = await browser('admin');
  const created = await admin('/customers', { method: 'POST', body: contact });
  assert.equal(created.status, 201);
  assert.equal(created.data.hasAccount, false);
  const path = `/customers/${created.data.id}`;
  assert.equal((await admin(path)).data.email, 'contact@example.test');
  const list = await admin('/customers?search=New&limit=1');
  assert.equal(list.meta.total, 1);
  assert.equal(list.data.length, 1);
  assert.equal(
    (
      await admin(path, {
        method: 'PATCH',
        body: { address: 'Updated address' },
      })
    ).data.address,
    'Updated address',
  );
  for (const body of [{ role: 'admin' }, { phone: 'bad' }, {}])
    assert.equal((await admin(path, { method: 'PATCH', body })).status, 400);
  assert.equal(
    (
      await admin(path, {
        method: 'PATCH',
        body: { fullName: 'Blocked' },
        token: '',
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await admin(path, {
        method: 'DELETE',
        origin: 'https://untrusted.example',
      })
    ).status,
    403,
  );
  assert.equal((await admin(path, { method: 'DELETE' })).status, 204);
  assert.equal((await admin(path)).status, 404);
  assert.ok((await admin(`${path}?includeArchived=true`)).data.archivedAt);
  assert.equal((await admin(path, { method: 'DELETE' })).status, 204);
});

test('customer HTTP permissions isolate owners and self-archival revokes access', async (t) => {
  const { browser, store, users } = await setup(t);
  assert.equal((await (await browser())('/customers')).status, 401);
  assert.equal((await (await browser('mechanic'))('/customers')).status, 403);
  const customer = await browser('customer');
  const ownPath = `/customers/${users.customer.customerId}`;
  const foreign = store.add();
  assert.equal((await customer('/customers')).meta.total, 1);
  assert.equal(
    (await customer('/customers', { method: 'POST', body: contact })).status,
    403,
  );
  for (const method of ['GET', 'PATCH', 'DELETE'])
    assert.equal(
      (
        await customer(`/customers/${foreign._id}`, {
          method,
          ...(method === 'PATCH' ? { body: { fullName: 'Forbidden' } } : {}),
        })
      ).status,
      404,
    );
  assert.equal((await customer('/customers?includeArchived=true')).status, 403);
  assert.equal(
    (
      await customer(ownPath, {
        method: 'PATCH',
        body: { fullName: 'Updated Owner' },
      })
    ).status,
    200,
  );
  assert.equal((await customer('/auth/me')).data.displayName, 'Updated Owner');
  store.blocked.add(users.customer.customerId);
  assert.equal((await customer(ownPath, { method: 'DELETE' })).status, 409);
  assert.equal((await customer('/auth/me')).status, 200);
  store.blocked.clear();
  assert.equal((await customer(ownPath, { method: 'DELETE' })).status, 204);
  assert.equal((await customer('/auth/me')).status, 401);
  assert.equal((await customer('/customers')).status, 401);
  assert.ok(store.records.get(users.customer.customerId).archivedAt);
});
