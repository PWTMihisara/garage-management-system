import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyJobStatusEvent,
  bindJobRealtime,
  createRealtimeClient,
} from '../../src/realtime/client.js';

const job = {
  id: 'a'.repeat(24),
  status: 'waiting',
  version: 2,
  updatedAt: '2027-01-01T00:00:00.000Z',
};

test('realtime client sends the session CSRF token over WebSocket-only transport', async () => {
  let received;
  const socket = { connected: false };
  const result = await createRealtimeClient({
    request: async (path) => {
      assert.equal(path, '/auth/csrf');
      return { data: { csrfToken: 'session-bound-token' } };
    },
    ioFactory: (...args) => {
      received = args;
      return socket;
    },
  });
  assert.equal(result, socket);
  assert.equal(received[0], '/');
  assert.deepEqual(received[1], {
    path: '/api/socket.io',
    transports: ['websocket'],
    withCredentials: true,
    auth: { csrfToken: 'session-bound-token' },
  });
});

test('status events apply once in sequence and trigger authoritative refresh on gaps', () => {
  const next = {
    jobId: job.id,
    status: 'in_progress',
    version: 3,
    updatedAt: '2027-01-02T00:00:00.000Z',
  };
  assert.deepEqual(applyJobStatusEvent(job, next), {
    kind: 'updated',
    job: { ...job, status: next.status, version: 3, updatedAt: next.updatedAt },
  });
  assert.equal(
    applyJobStatusEvent({ ...job, version: 3 }, next).kind,
    'ignore',
  );
  assert.equal(
    applyJobStatusEvent(job, { ...next, version: 5 }).kind,
    'refresh',
  );
});

test('every connect restores subscriptions and asks the screen for authoritative state', () => {
  const listeners = new Map();
  const emitted = [];
  const socket = {
    on: (name, handler) => listeners.set(name, handler),
    off: (name) => listeners.delete(name),
    emit: (...args) => emitted.push(args),
  };
  let reloads = 0;
  const cleanup = bindJobRealtime(socket, {
    getVisibleJobs: () => [job],
    onReconnect: () => reloads++,
    onStatus: () => {},
    onRevoked: () => {},
  });
  listeners.get('connect')();
  listeners.get('connect')();
  assert.equal(reloads, 2);
  assert.deepEqual(emitted, [
    ['job:subscribe', { jobId: job.id }],
    ['job:subscribe', { jobId: job.id }],
  ]);
  cleanup();
  assert.equal(listeners.size, 0);
});
