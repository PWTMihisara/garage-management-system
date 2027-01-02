import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createJobApi } from '../../src/features/jobs/api.js';

const id = '1'.repeat(24);

test('job API scopes list options and uses versioned writes', async () => {
  const calls = [];
  const api = createJobApi(async (path, options = {}) => {
    calls.push({ path, ...options });
    return { data: { id }, meta: { total: 1 } };
  });
  const controller = new AbortController();
  await api.list(
    { page: 2, status: 'waiting', includeArchived: false },
    controller.signal,
  );
  await api.get(id, { includeArchived: true });
  await api.create({ vehicleId: id, mechanicId: id, summary: 'Inspection' });
  await api.update(id, { expectedVersion: 4, status: 'in_progress' });
  await api.archive(id, 5);
  await api.vehicle(id, controller.signal);
  assert.equal(calls[0].path, '/jobs?page=2&status=waiting');
  assert.equal(calls[0].signal, controller.signal);
  assert.equal(calls[1].path, `/jobs/${id}?includeArchived=true`);
  assert.equal(calls[2].method, 'POST');
  assert.deepEqual(calls[3].body, {
    expectedVersion: 4,
    status: 'in_progress',
  });
  assert.deepEqual(calls[4].body, { expectedVersion: 5 });
  assert.equal(calls[5].path, `/vehicles/${id}`);
  assert.equal(calls[5].signal, controller.signal);
  await assert.rejects(api.get('../foreign'), TypeError);
});

test('admin form options load vehicles, active mechanics and confirmed appointments', async () => {
  const calls = [];
  const api = createJobApi(async (path, options) => {
    calls.push({ path, options });
    if (path.startsWith('/vehicles')) return { data: [{ id }] };
    if (path === '/auth/mechanics')
      return { data: [{ id, displayName: 'Mechanic' }] };
    return { data: [{ id, status: 'confirmed' }] };
  });
  const result = await api.options();
  assert.deepEqual(
    calls.map((call) => call.path),
    [
      '/vehicles?limit=100',
      '/auth/mechanics',
      '/appointments?limit=100&status=confirmed',
    ],
  );
  assert.equal(result.vehicles[0].id, id);
  assert.equal(result.mechanics[0].displayName, 'Mechanic');
  assert.equal(result.appointments[0].status, 'confirmed');
});
