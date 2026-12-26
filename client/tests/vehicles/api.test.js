import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createVehicleApi,
  vehiclePayload,
  changedVehicleFields,
} from '../../src/features/vehicles/api.js';
import { createApiClient } from '../../src/lib/api.js';
const id = '123456789012345678901234';
test('vehicle directory query safely encodes registration/make filters and preserves metadata', async () => {
  const api = createVehicleApi(
    createApiClient(async (path, options) => {
      const url = new URL(path, 'http://localhost');
      assert.equal(url.searchParams.get('search'), 'A+B සිංහල #');
      assert.equal(url.searchParams.get('customerId'), id);
      assert.equal(url.searchParams.get('includeArchived'), 'true');
      assert.equal(options.credentials, 'include');
      return new Response(
        JSON.stringify({ data: [], meta: { page: 2, limit: 10, total: 12 } }),
        { headers: { 'content-type': 'application/json' } },
      );
    }),
  );
  assert.equal(
    (
      await api.list({
        page: 2,
        search: 'A+B සිංහල #',
        customerId: id,
        includeArchived: true,
      })
    ).meta.total,
    12,
  );
});
test('vehicle create/edit/archive/history call the protected API and validate IDs', async () => {
  const calls = [];
  const api = createVehicleApi(async (path, options) => {
    calls.push({ path, ...options });
    return { data: { id }, meta: { total: 0 } };
  });
  await api.create({ make: 'Toyota' });
  await api.update(id, { year: null });
  await api.archive(id);
  await api.history(id, { page: 2, includeArchived: true });
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[1].method, 'PATCH');
  assert.equal(calls[2].method, 'DELETE');
  assert.equal(calls[2].body, undefined);
  assert.match(calls[3].path, /\/jobs\?page=2&limit=10&includeArchived=true$/);
  await assert.rejects(api.get('../other'), TypeError);
});
test('vehicle forms normalize registrations, clear optional years and submit only changed fields', () => {
  const input = {
    registrationNumber: ' caa - 1234 ',
    make: ' Toyota ',
    model: ' Corolla ',
    year: '',
  };
  assert.deepEqual(vehiclePayload(input), {
    registrationNumber: 'CAA1234',
    make: 'Toyota',
    model: 'Corolla',
    year: null,
  });
  assert.deepEqual(
    changedVehicleFields(
      { ...input, model: 'Aqua' },
      { ...vehiclePayload(input), year: null },
    ),
    { model: 'Aqua' },
  );
  assert.deepEqual(
    changedVehicleFields(input, { ...vehiclePayload(input), year: 2020 }),
    { year: null },
  );
});
