import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAppointmentService } from '../../../src/modules/appointments/service.js';
import {
  validateAppointmentBody,
  validateCancellation,
  validateQuery,
} from '../../../src/modules/appointments/validation.js';
import {
  admin,
  owner,
  other,
  NOW,
  SLOT,
  NEXT_SLOT,
  VEHICLE,
  OTHER_VEHICLE,
  details,
  memoryAppointmentStore,
} from '../helpers.js';
function setup() {
  const store = memoryAppointmentStore();
  return {
    store,
    service: createAppointmentService({ store, clock: () => NOW }),
  };
}
test('create, availability, edit and cancellation reserve then release slots', async () => {
  const { service } = setup();
  const record = await service.create(owner, details);
  assert.equal(record.status, 'requested');
  assert.equal(record.version, 0);
  assert.equal(record.serviceDescription, 'Fictional oil service');
  assert.equal(
    (await service.availability(other, { date: '2030-01-07' })).slots.includes(
      SLOT,
    ),
    false,
  );
  await assert.rejects(
    service.create(other, { ...details, vehicleId: OTHER_VEHICLE }),
    { status: 409, code: 'SLOT_CONFLICT' },
  );
  const moved = await service.update(owner, record.id, {
    expectedVersion: 0,
    slotStart: NEXT_SLOT,
  });
  assert.equal(moved.version, 1);
  assert.equal(
    (await service.availability(owner, { date: '2030-01-07' })).slots.includes(
      SLOT,
    ),
    true,
  );
  await service.cancel(owner, record.id, { expectedVersion: 1 });
  assert.equal((await service.list(owner, {})).meta.total, 0);
  assert.equal(
    (await service.availability(owner, { date: '2030-01-07' })).slots.includes(
      NEXT_SLOT,
    ),
    true,
  );
  const archived = await service.get(admin, record.id, {
    includeArchived: 'true',
  });
  assert.equal(archived.version, 2);
  assert.ok(archived.archivedAt);
});
test('ownership, active references, privileged inputs and roles are enforced', async () => {
  const { service, store } = setup();
  const record = await service.create(owner, details);
  for (const run of [
    () => service.get(other, record.id, {}),
    () =>
      service.update(other, record.id, {
        expectedVersion: 0,
        serviceDescription: 'Forbidden',
      }),
    () => service.cancel(other, record.id, { expectedVersion: 0 }),
    () => service.create(other, details),
  ])
    await assert.rejects(run(), { status: 404 });
  assert.equal(
    (await service.list(other, { vehicleId: VEHICLE })).meta.total,
    0,
  );
  await assert.rejects(
    service.availability({ role: 'mechanic' }, { date: '2030-01-07' }),
    { status: 403 },
  );
  await assert.rejects(service.list(null, {}), { status: 401 });
  await assert.rejects(service.list(owner, { includeArchived: 'true' }), {
    status: 403,
  });
  store.vehicles.get(OTHER_VEHICLE).customerArchived = true;
  await assert.rejects(
    service.create(admin, {
      ...details,
      vehicleId: OTHER_VEHICLE,
      slotStart: NEXT_SLOT,
    }),
    { status: 404 },
  );
});
test('only admins confirm and confirmed bookings restrict customer edits while allowing cancellation', async () => {
  const { service } = setup();
  const record = await service.create(owner, details);
  await assert.rejects(
    service.update(owner, record.id, {
      expectedVersion: 0,
      status: 'confirmed',
    }),
    { status: 403 },
  );
  const confirmed = await service.update(admin, record.id, {
    expectedVersion: 0,
    status: 'confirmed',
  });
  assert.equal(confirmed.version, 1);
  await assert.rejects(
    service.update(owner, record.id, {
      expectedVersion: 1,
      serviceDescription: 'Change',
    }),
    { status: 403 },
  );
  const moved = await service.update(admin, record.id, {
    expectedVersion: 1,
    slotStart: NEXT_SLOT,
  });
  assert.equal(moved.version, 2);
  await service.cancel(owner, record.id, { expectedVersion: 2 });
});
test('stale versions, converted and past records cannot be overwritten or cancelled', async () => {
  const { service, store } = setup();
  const record = await service.create(owner, details);
  await service.update(owner, record.id, {
    expectedVersion: 0,
    serviceDescription: 'Latest',
  });
  await assert.rejects(
    service.cancel(owner, record.id, { expectedVersion: 0 }),
    { code: 'VERSION_CONFLICT' },
  );
  store.records.get(record.id).status = 'converted';
  await assert.rejects(
    service.cancel(admin, record.id, { expectedVersion: 1 }),
    { code: 'APPOINTMENT_LOCKED' },
  );
  store.records.get(record.id).status = 'requested';
  store.records.get(record.id).slotStart = new Date(NOW - 1);
  await assert.rejects(
    service.update(admin, record.id, {
      expectedVersion: 1,
      serviceDescription: 'Past',
    }),
    { code: 'APPOINTMENT_LOCKED' },
  );
});
test('duplicate moves roll back without releasing the original reservation', async () => {
  const { service } = setup();
  const first = await service.create(owner, details);
  await service.create(other, {
    ...details,
    vehicleId: OTHER_VEHICLE,
    slotStart: NEXT_SLOT,
  });
  await assert.rejects(
    service.update(owner, first.id, {
      expectedVersion: 0,
      slotStart: NEXT_SLOT,
    }),
    { code: 'SLOT_CONFLICT' },
  );
  assert.equal((await service.get(owner, first.id, {})).slotStart, SLOT);
  assert.equal((await service.get(owner, first.id, {})).version, 0);
});
test('request validation rejects mass assignment, missing versions, invalid filters and cancellation edits', () => {
  for (const body of [
    null,
    [],
    { ...details, status: 'confirmed' },
    { ...details, activeSlot: false },
    { ...details, customerId: owner.customerId },
    { ...details, serviceDescription: ' ' },
  ])
    assert.throws(() => validateAppointmentBody(body, { now: NOW }), {
      status: 400,
    });
  for (const body of [
    { serviceDescription: 'Missing version' },
    { expectedVersion: '0', status: 'confirmed' },
    { expectedVersion: 0, vehicleId: VEHICLE },
    { expectedVersion: 0, status: 'converted' },
    { expectedVersion: 0, status: 'cancelled', slotStart: SLOT },
  ])
    assert.throws(
      () => validateAppointmentBody(body, { partial: true, now: NOW }),
      { status: 400 },
    );
  assert.throws(() => validateCancellation({}), { status: 400 });
  assert.throws(
    () => validateCancellation({ expectedVersion: 0, force: true }),
    { status: 400 },
  );
  for (const query of [
    { page: '0' },
    { page: '100001' },
    { status: 'any' },
    { date: '2030-02-30' },
    { userId: owner.id },
    { includeArchived: true },
  ])
    assert.throws(() => validateQuery(query), { status: 400 });
  assert.equal(validateQuery({ limit: '999' }).limit, 100);
});
