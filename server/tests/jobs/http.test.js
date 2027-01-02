import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createApp } from '../../src/app.js';
import { createAuthModule } from '../../src/modules/auth/index.js';
import { createJobModule } from '../../src/modules/jobs/index.js';
import { fakePasswords, memoryStore, testConfig } from '../auth/helpers.js';
import { jobIds, memoryJobStore } from './helpers.js';

const password = 'a-long-test-password';

async function setup(t) {
  const accounts = memoryStore();
  const users = {};
  for (const [name, role] of [
    ['admin', 'admin'],
    ['owner', 'customer'],
    ['other', 'customer'],
    ['mechanic', 'mechanic'],
    ['secondMechanic', 'mechanic'],
  ])
    users[name] = await accounts.addUser({
      role,
      email: `${name.toLowerCase()}@example.test`,
      password,
    });
  users.mechanics = new Set([users.mechanic._id, users.secondMechanic._id]);
  const authentication = createAuthModule({
    store: accounts,
    config: testConfig,
    passwords: fakePasswords,
  });
  const jobs = createJobModule({ store: memoryJobStore(users) });
  const server = createServer(
    createApp({
      middleware: authentication.middleware,
      routes: [
        { path: '/auth', router: authentication.router },
        { path: '/jobs', router: jobs.router },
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
    let cookie = '';
    let csrf = '';
    async function request(path, { method = 'GET', body, token = csrf } = {}) {
      const response = await fetch(base + path, {
        method,
        headers: {
          Cookie: cookie,
          Origin: testConfig.appOrigins[0],
          'X-CSRF-Token': token,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const header = response.headers
        .getSetCookie()
        .find((value) => value.startsWith('garage.sid='));
      if (header) cookie = header.split(';')[0];
      const payload = response.status === 204 ? null : await response.json();
      if (payload?.data?.csrfToken) csrf = payload.data.csrfToken;
      return { status: response.status, ...payload };
    }
    await request('/auth/csrf');
    if (name)
      assert.equal(
        (
          await request('/auth/login', {
            method: 'POST',
            body: { email: users[name].email, password },
          })
        ).status,
        200,
      );
    return request;
  }
  return { browser, users, store: jobs.store };
}

const createBody = (users, overrides = {}) => ({
  vehicleId: jobIds.ownerVehicle,
  mechanicId: users.mechanic._id,
  summary: 'Brake inspection',
  customerNote: 'The shop will provide an estimate.',
  internalNotes: 'Inspect front pads.',
  ...overrides,
});

test('job HTTP routes create walk-in and appointment jobs through authenticated sessions', async (t) => {
  const { browser, users, store } = await setup(t);
  assert.equal((await (await browser())('/jobs')).status, 401);
  const owner = await browser('owner');
  assert.equal(
    (await owner('/jobs', { method: 'POST', body: createBody(users) })).status,
    403,
  );
  const admin = await browser('admin');
  const walkIn = await admin('/jobs', {
    method: 'POST',
    body: createBody(users),
  });
  assert.equal(walkIn.status, 201);
  assert.equal(walkIn.data.status, 'waiting');
  assert.equal(walkIn.data.version, 0);
  const appointmentJob = await admin('/jobs', {
    method: 'POST',
    body: createBody(users, { appointmentId: jobIds.appointment }),
  });
  assert.equal(appointmentJob.status, 201);
  assert.equal(store.appointments.get(jobIds.appointment).status, 'converted');
  assert.equal(
    (
      await admin('/jobs', {
        method: 'POST',
        body: createBody(users, { appointmentId: jobIds.appointment }),
      })
    ).status,
    409,
  );
});

test('job HTTP routes enforce role scope, reassignment, transitions, versions and archive rules', async (t) => {
  const { browser, users } = await setup(t);
  const admin = await browser('admin');
  const created = await admin('/jobs', {
    method: 'POST',
    body: createBody(users),
  });
  const path = `/jobs/${created.data.id}`;
  const owner = await browser('owner');
  const unrelated = await browser('other');
  const mechanic = await browser('mechanic');
  const secondMechanic = await browser('secondMechanic');
  const customerView = await owner(path);
  assert.equal(customerView.status, 200);
  assert.equal(Object.hasOwn(customerView.data, 'internalNotes'), false);
  assert.equal(Object.hasOwn(customerView.data, 'mechanicId'), false);
  assert.equal((await unrelated(path)).status, 404);
  assert.equal((await mechanic(path)).status, 200);
  assert.equal((await secondMechanic(path)).status, 404);
  assert.equal(
    (
      await owner(path, {
        method: 'PATCH',
        body: { expectedVersion: 0, status: 'in_progress' },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await secondMechanic(path, {
        method: 'PATCH',
        body: { expectedVersion: 0, status: 'in_progress' },
      })
    ).status,
    404,
  );
  assert.equal(
    (await secondMechanic('/jobs', { method: 'POST', body: createBody(users) }))
      .status,
    403,
  );

  const reassigned = await admin(path, {
    method: 'PATCH',
    body: { expectedVersion: 0, mechanicId: users.secondMechanic._id },
  });
  assert.equal(reassigned.status, 200);
  assert.equal(reassigned.data.version, 1);
  assert.equal((await mechanic(path)).status, 404);
  assert.equal(
    (
      await admin(path, {
        method: 'PATCH',
        body: { expectedVersion: 1, status: 'completed' },
      })
    ).error.code,
    'INVALID_TRANSITION',
  );
  const started = await secondMechanic(path, {
    method: 'PATCH',
    body: { expectedVersion: 1, status: 'in_progress' },
  });
  assert.equal(started.data.version, 2);
  assert.equal(
    (
      await secondMechanic(path, {
        method: 'PATCH',
        body: { expectedVersion: 1, status: 'completed' },
      })
    ).error.code,
    'VERSION_CONFLICT',
  );
  const completions = await Promise.all([
    secondMechanic(path, {
      method: 'PATCH',
      body: { expectedVersion: 2, status: 'completed' },
    }),
    admin(path, {
      method: 'PATCH',
      body: { expectedVersion: 2, customerNote: 'Ready for collection.' },
    }),
  ]);
  assert.deepEqual(
    completions.map((result) => result.status).sort(),
    [200, 409],
  );
  const latest = (await admin(path)).data;
  if (latest.status !== 'completed') {
    const completed = await admin(path, {
      method: 'PATCH',
      body: { expectedVersion: latest.version, status: 'completed' },
    });
    assert.equal(completed.status, 200);
  }
  assert.equal(
    (
      await admin(path, {
        method: 'DELETE',
        body: { expectedVersion: (await admin(path)).data.version },
      })
    ).status,
    204,
  );
  assert.equal(
    (await admin(`${path}?includeArchived=true`)).data.status,
    'completed',
  );
});

test('waiting jobs can be cancelled by admins and only cancelled/completed jobs can be archived', async (t) => {
  const { browser, users } = await setup(t);
  const admin = await browser('admin');
  const created = await admin('/jobs', {
    method: 'POST',
    body: createBody(users),
  });
  const path = `/jobs/${created.data.id}`;
  assert.equal(
    (await admin(path, { method: 'DELETE', body: { expectedVersion: 0 } }))
      .error.code,
    'JOB_ACTIVE',
  );
  const cancelled = await admin(path, {
    method: 'PATCH',
    body: { expectedVersion: 0, status: 'cancelled' },
  });
  assert.equal(cancelled.data.status, 'cancelled');
  assert.equal(
    (await admin(path, { method: 'DELETE', body: { expectedVersion: 1 } }))
      .status,
    204,
  );
});
