import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createApp } from '../../src/app.js';
import { createAuthModule } from '../../src/modules/auth/index.js';
import { createAppointmentModule } from '../../src/modules/appointments/index.js';
import { fakePasswords, memoryStore, testConfig } from '../auth/helpers.js';
import {
  memoryAppointmentStore,
  details,
  NOW,
  SLOT,
  NEXT_SLOT,
  VEHICLE,
  OTHER_VEHICLE,
} from './helpers.js';
async function setup(t) {
  const accounts = memoryStore(),
    store = memoryAppointmentStore();
  const authentication = createAuthModule({
    store: accounts,
    config: testConfig,
    passwords: fakePasswords,
  });
  const appointments = createAppointmentModule({ store, clock: () => NOW });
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
  }
  store.vehicles.set(VEHICLE, {
    customerId: users.owner.customerId,
    userId: users.owner._id,
  });
  store.vehicles.set(OTHER_VEHICLE, {
    customerId: users.other.customerId,
    userId: users.other._id,
  });
  const server = createServer(
    createApp({
      middleware: authentication.middleware,
      routes: [
        { path: '/auth', router: authentication.router },
        { path: '/appointments', router: appointments.router },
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
test('appointment HTTP booking, availability, confirmation, versioning and cancellation use the real middleware', async (t) => {
  const { browser } = await setup(t);
  const owner = await browser('owner'),
    other = await browser('other'),
    admin = await browser('admin');
  const free = await owner('/appointments/availability?date=2030-01-07');
  assert.equal(free.status, 200);
  assert.equal(free.data.slots.length, 8);
  const created = await owner('/appointments', {
    method: 'POST',
    body: details,
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.status, 'requested');
  const path = `/appointments/${created.data.id}`;
  assert.equal(
    (
      await other('/appointments', {
        method: 'POST',
        body: { ...details, vehicleId: OTHER_VEHICLE },
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await owner('/appointments/availability?date=2030-01-07')
    ).data.slots.includes(SLOT),
    false,
  );
  assert.equal(
    (
      await owner(path, {
        method: 'PATCH',
        body: { expectedVersion: 0, status: 'confirmed' },
      })
    ).status,
    403,
  );
  const confirmed = await admin(path, {
    method: 'PATCH',
    body: { expectedVersion: 0, status: 'confirmed' },
  });
  assert.equal(confirmed.data.version, 1);
  assert.equal(
    (
      await owner(path, {
        method: 'PATCH',
        body: { expectedVersion: 1, serviceDescription: 'No longer editable' },
      })
    ).status,
    403,
  );
  assert.equal(
    (await owner(path, { method: 'DELETE', body: { expectedVersion: 0 } }))
      .error.code,
    'VERSION_CONFLICT',
  );
  assert.equal(
    (
      await owner(path, {
        method: 'DELETE',
        body: { expectedVersion: 1 },
        token: '',
      })
    ).status,
    403,
  );
  assert.equal(
    (await owner(path, { method: 'DELETE', body: { expectedVersion: 1 } }))
      .status,
    204,
  );
  assert.equal((await owner(path)).status, 404);
  assert.equal(
    (await admin(`${path}?includeArchived=true`)).data.status,
    'cancelled',
  );
  assert.equal(
    (
      await owner('/appointments/availability?date=2030-01-07')
    ).data.slots.includes(SLOT),
    true,
  );
  assert.equal(
    (
      await other('/appointments', {
        method: 'POST',
        body: { ...details, vehicleId: OTHER_VEHICLE },
      })
    ).status,
    201,
  );
});

test('appointment HTTP boundaries reject invalid dates, inactive references, mass assignment and unrelated identities', async (t) => {
  const { browser, store } = await setup(t);
  assert.equal(
    (await (await browser())('/appointments/availability?date=2030-01-07'))
      .status,
    401,
  );
  assert.equal(
    (await (await browser('mechanic'))('/appointments')).status,
    403,
  );
  const owner = await browser('owner'),
    other = await browser('other');
  const created = await owner('/appointments', {
      method: 'POST',
      body: details,
    }),
    path = `/appointments/${created.data.id}`;
  assert.equal((await other('/appointments')).meta.total, 0);
  for (const [method, body] of [
    ['GET', undefined],
    ['PATCH', { expectedVersion: 0, serviceDescription: 'Forbidden' }],
    ['DELETE', { expectedVersion: 0 }],
  ])
    assert.equal((await other(path, { method, body })).status, 404);
  assert.equal((await owner('/appointments?includeArchived=true')).status, 403);
  for (const body of [
    { ...details, slotStart: '2030-01-13T03:30:00Z' },
    { ...details, slotStart: '2030-01-07T03:45:00Z' },
    { ...details, activeSlot: false },
    { ...details, status: 'confirmed' },
  ])
    assert.equal(
      (await owner('/appointments', { method: 'POST', body })).status,
      400,
    );
  assert.equal(
    (await owner('/appointments/availability?date=2030-02-30')).status,
    400,
  );
  assert.deepEqual(
    (await owner('/appointments/availability?date=2030-01-13')).data.slots,
    [],
  );
  assert.equal(
    (
      await other('/appointments', {
        method: 'POST',
        body: { ...details, slotStart: NEXT_SLOT },
      })
    ).status,
    404,
  );
  store.vehicles.get(VEHICLE).archivedAt = new Date();
  assert.equal(
    (
      await owner('/appointments', {
        method: 'POST',
        body: { ...details, slotStart: NEXT_SLOT },
      })
    ).status,
    404,
  );
});
