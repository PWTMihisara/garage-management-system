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

test('admin pickers paginate vehicles and appointments filtered to the selected vehicle', async () => {
  const calls = [];
  const api = createJobApi(async (path, options) => {
    calls.push({ path, options });
    if (path.startsWith('/vehicles')) return { data: [{ id }] };
    if (path === '/auth/mechanics')
      return { data: [{ id, displayName: 'Mechanic' }] };
    return {
      data: [{ id, vehicleId: id, status: 'confirmed' }],
      meta: { total: 11 },
    };
  });
  const controller = new AbortController();
  const vehicles = await api.vehicles(
    { page: 12, search: 'ABC' },
    controller.signal,
  );
  const mechanics = await api.mechanics(controller.signal);
  const appointments = await api.appointments(id, 2, controller.signal);
  assert.deepEqual(
    calls.map((call) => call.path),
    [
      '/vehicles?page=12&limit=10&search=ABC',
      '/auth/mechanics',
      `/appointments?page=2&limit=10&status=confirmed&vehicleId=${id}`,
    ],
  );
  assert.equal(
    calls.every((call) => call.options.signal === controller.signal),
    true,
  );
  assert.equal(vehicles.data[0].id, id);
  assert.equal(mechanics[0].displayName, 'Mechanic');
  assert.equal(appointments.data[0].status, 'confirmed');
  assert.equal(appointments.meta.total, 11);
});
