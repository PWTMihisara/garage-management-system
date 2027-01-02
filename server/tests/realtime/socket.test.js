import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { io as createSocket } from 'socket.io-client';
import { createApp } from '../../src/app.js';
import { attachRealtime } from '../../src/realtime/index.js';
import { createAuthModule } from '../../src/modules/auth/index.js';
import { sessionRecord, token } from '../../src/modules/auth/tokens.js';
import { createJobModule } from '../../src/modules/jobs/index.js';
import { fakePasswords, memoryStore, testConfig } from '../auth/helpers.js';
import { jobIds, memoryJobStore } from '../jobs/helpers.js';

async function setup(t) {
  const accounts = memoryStore();
  const users = {};
  for (const [name, role] of [
    ['admin', 'admin'],
    ['owner', 'customer'],
    ['other', 'customer'],
    ['mechanic', 'mechanic'],
    ['otherMechanic', 'mechanic'],
  ])
    users[name] = await accounts.addUser({ role, email: `${name}@test.local` });
  users.mechanics = new Set([users.mechanic._id, users.otherMechanic._id]);

  const baseStore = memoryJobStore(users);
  const store = {
    ...baseStore,
    async realtimeAudience(jobId) {
      const job = baseStore.records.get(jobId);
      if (!job) return null;
      return {
        customerId: users.owner.customerId,
        mechanicId: job.mechanicId,
      };
    },
  };
  const authentication = createAuthModule({
    store: accounts,
    config: testConfig,
    passwords: fakePasswords,
  });
  const jobs = createJobModule({ store });
  const app = createApp({
    middleware: authentication.middleware,
    routes: [
      { path: '/auth', router: authentication.router },
      { path: '/jobs', router: jobs.router },
    ],
  });
  const server = createServer(app);
  const realtime = attachRealtime(server, {
    authentication: authentication.auth,
    jobs,
    config: testConfig,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => realtime.close());

  const session = async (name) => {
    const raw = token();
    const record = sessionRecord(raw, Date.now(), users[name]._id);
    await accounts.createSession(record);
    return {
      cookie: `garage.sid=${raw}`,
      csrfToken: record.csrfToken,
      sessionId: record._id,
    };
  };
  const client = async (name, overrides = {}) => {
    const credentials = await session(name);
    const socket = createSocket(`http://127.0.0.1:${server.address().port}`, {
      path: '/api/socket.io',
      transports: ['websocket'],
      reconnection: false,
      timeout: 1500,
      extraHeaders: {
        Origin: testConfig.appOrigins[0],
        Cookie: credentials.cookie,
        ...overrides.headers,
      },
      auth: { csrfToken: credentials.csrfToken, ...overrides.auth },
    });
    const connected = new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('socket connect timeout')),
        2000,
      );
      socket.once('connect', () => {
        clearTimeout(timer);
        resolve();
      });
      socket.once('connect_error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
    await connected;
    return { socket, credentials };
  };
  const admin = { id: users.admin._id, role: 'admin' };
  const job = await jobs.service.create(admin, {
    vehicleId: jobIds.ownerVehicle,
    mechanicId: users.mechanic._id,
    summary: 'Brake check',
  });
  return { accounts, authentication, client, jobs, job, users };
}

function subscribe(socket, jobId) {
  return new Promise((resolve, reject) => {
    socket.timeout(1000).emit('job:subscribe', { jobId }, (error, result) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
}

test('real WebSocket clients receive only authorized committed status events', async (t) => {
  const { client, jobs, job, users } = await setup(t);
  const owner = await client('owner');
  const mechanic = await client('mechanic');
  const unrelated = await client('other');
  assert.equal(owner.socket.io.engine.transport.name, 'websocket');
  assert.equal(mechanic.socket.io.engine.transport.name, 'websocket');
  t.after(() => {
    owner.socket.disconnect();
    mechanic.socket.disconnect();
    unrelated.socket.disconnect();
  });

  assert.deepEqual(await subscribe(owner.socket, job.id), {
    ok: true,
    jobId: job.id,
  });
  assert.deepEqual(await subscribe(mechanic.socket, job.id), {
    ok: true,
    jobId: job.id,
  });
  assert.deepEqual(await subscribe(unrelated.socket, job.id), {
    ok: false,
    code: 'NOT_AUTHORIZED',
  });
  const outsiderMechanic = await client('otherMechanic');
  t.after(() => outsiderMechanic.socket.disconnect());
  assert.equal((await subscribe(outsiderMechanic.socket, job.id)).ok, false);

  let outsiderDeliveries = 0;
  unrelated.socket.on('job.status.updated', () => outsiderDeliveries++);
  const delivered = Promise.all([
    once(owner.socket, 'job.status.updated'),
    once(mechanic.socket, 'job.status.updated'),
  ]);
  await jobs.service.update({ id: users.admin._id, role: 'admin' }, job.id, {
    expectedVersion: 0,
    status: 'in_progress',
  });
  const [[ownerEvent], [mechanicEvent]] = await delivered;
  assert.deepEqual(ownerEvent, mechanicEvent);
  assert.deepEqual(Object.keys(ownerEvent).sort(), [
    'jobId',
    'status',
    'updatedAt',
    'version',
  ]);
  assert.equal(ownerEvent.status, 'in_progress');
  assert.equal(ownerEvent.version, 1);
  assert.equal(jobs.store.records.get(job.id).status, ownerEvent.status);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(outsiderDeliveries, 0);
});

test('mechanic reassignment revokes the old subscription before future updates', async (t) => {
  const { client, jobs, job, users } = await setup(t);
  const oldMechanic = await client('mechanic');
  const newMechanic = await client('otherMechanic');
  t.after(() => {
    oldMechanic.socket.disconnect();
    newMechanic.socket.disconnect();
  });
  assert.equal((await subscribe(oldMechanic.socket, job.id)).ok, true);
  const accessRevoked = once(oldMechanic.socket, 'job:access.revoked');
  await jobs.service.update({ id: users.admin._id, role: 'admin' }, job.id, {
    expectedVersion: 0,
    mechanicId: users.otherMechanic._id,
  });
  assert.equal((await accessRevoked)[0].jobId, job.id);
  assert.equal((await subscribe(oldMechanic.socket, job.id)).ok, false);
  assert.equal((await subscribe(newMechanic.socket, job.id)).ok, true);
});

test('handshake rejects missing or invalid CSRF and untrusted Origin', async (t) => {
  const { client } = await setup(t);
  for (const overrides of [
    { auth: { csrfToken: '' } },
    { headers: { Origin: 'https://evil.example' } },
    { headers: { Cookie: '' } },
  ]) {
    await assert.rejects(client('owner', overrides));
  }
});

test('session revocation disconnects an authenticated socket', async (t) => {
  const { authentication, client } = await setup(t);
  const connected = await client('owner');
  const disconnected = once(connected.socket, 'disconnect');
  authentication.auth.events.emit(
    'sessionRevoked',
    connected.credentials.sessionId,
  );
  await disconnected;
});
