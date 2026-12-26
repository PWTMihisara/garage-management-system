import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createApp } from '../../src/app.js';
import { createAuthModule } from '../../src/modules/auth/index.js';
import { createVehicleModule } from '../../src/modules/vehicles/index.js';
import { fakePasswords, memoryStore, testConfig } from '../auth/helpers.js';
import { memoryVehicleStore, vehicleInput } from './helpers.js';
async function setup(t) {
  const accounts = memoryStore(),
    store = memoryVehicleStore();
  const authentication = createAuthModule({
    store: accounts,
    config: testConfig,
    passwords: fakePasswords,
  });
  const vehicles = createVehicleModule({ store });
  const users = {};
  for (const [name, role] of [
    ['admin', 'admin'],
    ['owner', 'customer'],
    ['other', 'customer'],
    ['mechanic', 'mechanic'],
  ]) {
    const user = await accounts.addUser({
      role,
      email: `${name}@example.test`,
    });
    users[name] = user;
    if (user.customerId)
      store.customers.set(user.customerId, {
        _id: user.customerId,
        userId: user._id,
      });
  }
  const server = createServer(
    createApp({
      middleware: authentication.middleware,
      routes: [
        { path: '/auth', router: authentication.router },
        { path: '/vehicles', router: vehicles.router },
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
  async function browser(name) {
    let cookie = '',
      csrf = '';
    async function request(
      path,
      {
        method = 'GET',
        body,
        token = csrf,
        origin = testConfig.appOrigins[0],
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
      const header = response.headers
        .getSetCookie()
        .find((value) => value.startsWith('garage.sid='));
      if (header) cookie = header.split(';')[0];
      const data = response.status === 204 ? null : await response.json();
      if (data?.data?.csrfToken) csrf = data.data.csrfToken;
      return { status: response.status, ...data };
    }
    await request('/auth/csrf');
    if (name)
      assert.equal(
        (
          await request('/auth/login', {
            method: 'POST',
            body: {
              email: users[name].email,
              password: 'a-long-test-password',
            },
          })
        ).status,
        200,
      );
    return request;
  }
  return { browser, users, store };
}
test('vehicle HTTP CRUD validates references, duplicate registrations and CSRF, then preserves archived identity', async (t) => {
  const { browser, users, store } = await setup(t);
  const admin = await browser('admin');
  const body = { ...vehicleInput, customerId: users.owner.customerId };
  assert.equal(
    (
      await admin('/vehicles', {
        method: 'POST',
        body: { ...body, customerId: 'f'.repeat(24) },
      })
    ).status,
    404,
  );
  const created = await admin('/vehicles', { method: 'POST', body });
  assert.equal(created.status, 201);
  assert.equal(created.data.registrationNumber, 'CAA1234');
  const path = `/vehicles/${created.data.id}`;
  assert.equal(
    (await admin('/vehicles?search=caa-1234&limit=1')).meta.total,
    1,
  );
  assert.equal(
    (
      await admin(path, {
        method: 'PATCH',
        body: { make: 'Honda', year: null },
      })
    ).data.make,
    'Honda',
  );
  assert.equal(
    (
      await admin(path, {
        method: 'PATCH',
        body: { customerId: users.other.customerId },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await admin(path, {
        method: 'PATCH',
        body: { model: 'Unsafe' },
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
  store.blocked.add(created.data.id);
  assert.equal((await admin(path, { method: 'DELETE' })).status, 409);
  store.blocked.clear();
  assert.equal((await admin(path, { method: 'DELETE' })).status, 204);
  assert.equal((await admin(path)).status, 404);
  assert.ok((await admin(`${path}?includeArchived=true`)).data.archivedAt);
  assert.equal(
    (await admin('/vehicles', { method: 'POST', body })).status,
    409,
  );
});
test('vehicle HTTP scope prevents ownership injection and filters private history and mechanic assignments', async (t) => {
  const { browser, users, store } = await setup(t);
  assert.equal((await (await browser())('/vehicles')).status, 401);
  const owner = await browser('owner'),
    other = await browser('other'),
    mechanic = await browser('mechanic');
  const created = await owner('/vehicles', {
    method: 'POST',
    body: vehicleInput,
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.customerId, users.owner.customerId);
  assert.equal(
    (
      await owner('/vehicles', {
        method: 'POST',
        body: { ...vehicleInput, customerId: users.other.customerId },
      })
    ).status,
    400,
  );
  const path = `/vehicles/${created.data.id}`;
  assert.equal((await other('/vehicles')).meta.total, 0);
  for (const method of ['GET', 'PATCH', 'DELETE'])
    assert.equal(
      (
        await other(path, {
          method,
          ...(method === 'PATCH' ? { body: { make: 'Forbidden' } } : {}),
        })
      ).status,
      404,
    );
  assert.equal((await other(`${path}/jobs`)).status, 404);
  assert.equal((await mechanic(path)).status, 404);
  store.jobs.set('assigned', {
    _id: 'assigned',
    vehicleId: created.data.id,
    mechanicId: users.mechanic._id,
    summary: 'Service',
    status: 'completed',
    internalNotes: 'Private notes',
    customerNote: 'Complete',
    archivedAt: new Date(),
  });
  assert.equal((await mechanic(path)).status, 200);
  assert.equal((await mechanic('/vehicles')).status, 403);
  assert.equal(
    (await mechanic(path, { method: 'PATCH', body: { make: 'Forbidden' } }))
      .status,
    403,
  );
  const history = await owner(`${path}/jobs`);
  assert.equal(history.status, 200);
  assert.equal(history.data.length, 1);
  assert.equal(history.data[0].internalNotes, undefined);
  assert.equal(history.data[0].mechanicId, undefined);
  assert.equal((await owner('/vehicles?includeArchived=true')).status, 403);
  assert.equal((await owner(path, { method: 'DELETE' })).status, 204);
  assert.equal((await owner('/auth/me')).status, 200);
});
