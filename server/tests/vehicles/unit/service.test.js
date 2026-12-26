import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createVehicleService } from '../../../src/modules/vehicles/service.js';
import {
  admin,
  owner,
  other,
  mechanic,
  vehicleInput,
  memoryVehicleStore,
} from '../helpers.js';
function setup() {
  const store = memoryVehicleStore();
  return { store, service: createVehicleService({ store }) };
}
test('customer creation derives ownership and admin creation requires an active customer', async () => {
  const { store, service } = setup();
  const created = await service.create(owner, vehicleInput);
  assert.equal(created.customerId, owner.customerId);
  assert.equal(created.registrationNumber, 'CAA1234');
  assert.equal(
    (await service.update(owner, created.id, { year: null })).year,
    null,
  );
  await assert.rejects(service.create(admin, vehicleInput), { status: 400 });
  await assert.rejects(
    service.create(admin, { ...vehicleInput, customerId: 'f'.repeat(24) }),
    { status: 404 },
  );
  store.customers.get(other.customerId).archivedAt = new Date();
  await assert.rejects(
    service.create(admin, { ...vehicleInput, customerId: other.customerId }),
    { status: 404 },
  );
});
test('duplicates remain reserved after archival and updates cannot transfer ownership', async () => {
  const { service } = setup();
  const vehicle = await service.create(owner, vehicleInput);
  await assert.rejects(
    service.create(other, { ...vehicleInput, registrationNumber: 'CAA1234' }),
    { status: 409, code: 'REGISTRATION_CONFLICT' },
  );
  await assert.rejects(
    service.update(admin, vehicle.id, { customerId: other.customerId }),
    { status: 400 },
  );
  await service.archive(owner, vehicle.id);
  await assert.rejects(service.create(owner, vehicleInput), { status: 409 });
  await assert.rejects(service.get(owner, vehicle.id, {}), { status: 404 });
  assert.ok(
    (await service.get(admin, vehicle.id, { includeArchived: 'true' }))
      .archivedAt,
  );
  await assert.rejects(service.list(owner, { includeArchived: 'true' }), {
    status: 403,
  });
});
test('owners cannot list, read, edit, archive or inspect history of another customer vehicle', async () => {
  const { service } = setup();
  const vehicle = await service.create(owner, vehicleInput);
  assert.equal((await service.list(other, {})).meta.total, 0);
  for (const operation of [
    () => service.get(other, vehicle.id, {}),
    () => service.update(other, vehicle.id, { make: 'Forbidden' }),
    () => service.archive(other, vehicle.id),
    () => service.history(other, vehicle.id, {}),
  ])
    await assert.rejects(operation(), { status: 404 });
  await assert.rejects(service.list(other, { customerId: owner.customerId }), {
    status: 403,
  });
  await assert.rejects(service.list(null, {}), { status: 401 });
  await assert.rejects(service.create(mechanic, vehicleInput), { status: 403 });
});
test('history preserves retained jobs while projecting out private fields for customers', async () => {
  const { store, service } = setup();
  const vehicle = await service.create(owner, vehicleInput);
  store.jobs.set('job1', {
    _id: 'job1',
    vehicleId: vehicle.id,
    mechanicId: mechanic.id,
    summary: 'Oil service',
    status: 'completed',
    customerNote: 'Done',
    internalNotes: 'Private',
    passwordHash: 'never expose',
    archivedAt: new Date(),
  });
  store.jobs.set('job2', {
    _id: 'job2',
    vehicleId: vehicle.id,
    mechanicId: other.id,
    summary: 'Other job',
    status: 'waiting',
  });
  const result = await service.history(owner, vehicle.id, {});
  assert.equal(result.meta.total, 2);
  assert.ok(result.data[0].archivedAt);
  assert.equal(result.data[0].internalNotes, undefined);
  assert.equal(result.data[0].mechanicId, undefined);
  assert.doesNotMatch(JSON.stringify(result), /passwordHash|Private/);
  assert.equal(
    (await service.history(admin, vehicle.id, {})).data[0].internalNotes,
    'Private',
  );
  assert.equal((await service.history(mechanic, vehicle.id, {})).meta.total, 1);
  await assert.rejects(service.list(mechanic, {}), { status: 403 });
});
test('active work blocks archival and archived vehicle mutations fail', async () => {
  const { store, service } = setup();
  const vehicle = await service.create(owner, vehicleInput);
  store.blocked.add(vehicle.id);
  await assert.rejects(service.archive(owner, vehicle.id), { status: 409 });
  assert.equal((await service.get(owner, vehicle.id, {})).archivedAt, null);
  store.blocked.clear();
  await service.archive(owner, vehicle.id);
  await assert.rejects(
    service.update(admin, vehicle.id, { model: 'Changed' }),
    { status: 404 },
  );
  await service.archive(admin, vehicle.id);
});
