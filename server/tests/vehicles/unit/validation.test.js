import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  validateVehicleBody,
  validateVehicleQuery,
  validateArchiveBody,
  validateId,
} from '../../../src/modules/vehicles/validation.js';
import { vehicleInput, owner } from '../helpers.js';
test('vehicle normalization, optional year and partial updates preserve field semantics', () => {
  assert.deepEqual(validateVehicleBody(vehicleInput), {
    registrationNumber: 'CAA1234',
    make: 'Toyota',
    model: 'Corolla',
    year: 2020,
  });
  assert.deepEqual(validateVehicleBody({ year: null }, { partial: true }), {
    year: null,
  });
  assert.deepEqual(
    validateVehicleBody({ make: ' Honda ' }, { partial: true }),
    { make: 'Honda' },
  );
  assert.equal(
    validateVehicleBody(
      { ...vehicleInput, customerId: owner.customerId },
      { admin: true },
    ).customerId,
    owner.customerId,
  );
});
test('ownership injection, audit fields, malformed objects and empty patches fail', () => {
  for (const body of [
    null,
    [],
    'text',
    { ...vehicleInput, customerId: owner.customerId },
    { ...vehicleInput, archivedAt: null },
    { ...vehicleInput, referenceVersion: 1 },
  ])
    assert.throws(() => validateVehicleBody(body), { status: 400 });
  assert.throws(() => validateVehicleBody({}, { partial: true }), {
    status: 400,
  });
  assert.throws(
    () =>
      validateVehicleBody(
        { customerId: owner.customerId },
        { partial: true, admin: true },
      ),
    { status: 400 },
  );
  assert.throws(() => validateVehicleBody(vehicleInput, { admin: true }), {
    status: 400,
  });
});
test('registration, make/model and year boundaries are validated without coercion', () => {
  for (const patch of [
    { registrationNumber: '..' },
    { registrationNumber: 'A'.repeat(21) },
    { registrationNumber: 'සිංහල' },
    { make: ' ' },
    { model: 'A'.repeat(121) },
    { year: 1899 },
    { year: 2028 },
    { year: '2020' },
    { year: 2020.5 },
  ])
    assert.throws(
      () => validateVehicleBody({ ...vehicleInput, ...patch }, { year: 2026 }),
      { status: 400 },
    );
  assert.equal(
    validateVehicleBody({ ...vehicleInput, year: 2027 }, { year: 2026 }).year,
    2027,
  );
});
test('vehicle filters, pagination, ID validation and archive payloads reject unsupported input', () => {
  assert.equal(validateVehicleQuery({ limit: '500' }).limit, 100);
  assert.equal(
    validateId('ABCDEF123456789012345678'),
    'abcdef123456789012345678',
  );
  for (const query of [
    { page: '0' },
    { page: '100001' },
    { limit: '2x' },
    { search: [] },
    { includeArchived: 'yes' },
    { userId: owner.id },
    { search: 'a'.repeat(121) },
  ])
    assert.throws(() => validateVehicleQuery(query), { status: 400 });
  assert.throws(
    () => validateVehicleQuery({ search: 'x' }, { history: true }),
    { status: 400 },
  );
  assert.throws(() => validateId('bad'), { status: 400 });
  assert.throws(() => validateArchiveBody({ force: true }), { status: 400 });
});
