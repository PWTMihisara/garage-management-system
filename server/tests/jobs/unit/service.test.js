import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createJobService } from '../../../src/modules/jobs/service.js';
import {
  planJobChange,
  assertCanArchive,
} from '../../../src/modules/jobs/rules.js';
import {
  validateCreate,
  validateQuery,
  validateUpdate,
} from '../../../src/modules/jobs/validation.js';

const id = (digit) => digit.repeat(24);
const admin = { id: id('1'), role: 'admin' };
const mechanic = { id: id('2'), role: 'mechanic' };
const owner = { id: id('3'), customerId: id('4'), role: 'customer' };

function record(overrides = {}) {
  return {
    _id: id('5'),
    vehicleId: id('6'),
    appointmentId: null,
    mechanicId: mechanic.id,
    summary: 'Brake inspection',
    customerNote: 'We will contact you with an update.',
    internalNotes: 'Inspect front pads.',
    status: 'waiting',
    version: 2,
    archivedAt: null,
    createdAt: new Date('2030-01-01T00:00:00Z'),
    updatedAt: new Date('2030-01-02T00:00:00Z'),
    ...overrides,
  };
}

function setup(initial = record()) {
  let current = initial;
  const store = {
    async list() {
      return { items: [current], total: 1 };
    },
    async findById() {
      return current;
    },
    async create(_actor, values) {
      current = record({ ...values, _id: id('7'), version: 0 });
      return current;
    },
    async change(_actor, _id, expectedVersion, fields) {
      if (expectedVersion !== current.version)
        throw Object.assign(new Error('conflict'), {
          status: 409,
          code: 'VERSION_CONFLICT',
        });
      current = { ...current, ...fields, version: current.version + 1 };
      return current;
    },
    async archive(_actor, _id, expectedVersion) {
      if (expectedVersion !== current.version)
        throw Object.assign(new Error('conflict'), {
          status: 409,
          code: 'VERSION_CONFLICT',
        });
      current = {
        ...current,
        archivedAt: new Date(),
        version: current.version + 1,
      };
      return current;
    },
  };
  return { service: createJobService({ store }), store };
}

test('job roles receive scoped, customer-safe responses', async () => {
  const { service } = setup();
  const customerView = await service.get(owner, id('5'), {});
  assert.equal(customerView.summary, 'Brake inspection');
  assert.equal(
    customerView.customerNote,
    'We will contact you with an update.',
  );
  assert.equal(Object.hasOwn(customerView, 'internalNotes'), false);
  assert.equal(Object.hasOwn(customerView, 'mechanicId'), false);
  const mechanicView = await service.get(mechanic, id('5'), {});
  assert.equal(mechanicView.internalNotes, 'Inspect front pads.');
  assert.equal(mechanicView.mechanicId, mechanic.id);
  await assert.rejects(service.create(mechanic, {}), { status: 403 });
  await assert.rejects(
    service.update(owner, id('5'), {
      expectedVersion: 2,
      status: 'in_progress',
    }),
    { status: 403 },
  );
  await assert.rejects(service.list(null, {}), { status: 401 });
});

test('assigned mechanics can advance progress and update notes, but cannot reassign or cancel', async () => {
  const { service } = setup();
  const updated = await service.update(mechanic, id('5'), {
    expectedVersion: 2,
    status: 'in_progress',
    internalNotes: 'Pads measured; replacement started.',
  });
  assert.equal(updated.status, 'in_progress');
  assert.equal(updated.version, 3);
  await assert.rejects(
    service.update(mechanic, id('5'), {
      expectedVersion: 3,
      status: 'cancelled',
    }),
    { status: 409, code: 'INVALID_TRANSITION' },
  );
  await assert.rejects(
    service.update(mechanic, id('5'), {
      expectedVersion: 3,
      mechanicId: id('8'),
    }),
    { status: 403 },
  );
});

test('administrators can create, assign, cancel waiting jobs and archive terminal jobs', async () => {
  const { service: createService } = setup();
  const created = await createService.create(admin, {
    vehicleId: id('6'),
    mechanicId: mechanic.id,
    summary: '  Brake inspection  ',
  });
  assert.equal(created.status, 'waiting');
  assert.equal(created.summary, 'Brake inspection');
  const { service } = setup();
  const cancelled = await service.update(admin, id('5'), {
    expectedVersion: 2,
    status: 'cancelled',
  });
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(
    assertCanArchive(record({ status: 'completed' }), admin),
    undefined,
  );
  const archived = await service.archive(admin, id('5'), {
    expectedVersion: 3,
  });
  assert.ok(archived.archivedAt);
});

test('job transitions, versions, payloads and privileged filters are validated', async () => {
  assert.deepEqual(
    planJobChange(record({ status: 'in_progress' }), admin, {
      expectedVersion: 2,
      status: 'completed',
    }),
    { status: 'completed' },
  );
  assert.throws(
    () =>
      planJobChange(record({ status: 'completed' }), admin, {
        expectedVersion: 2,
        status: 'waiting',
      }),
    { code: 'INVALID_TRANSITION' },
  );
  assert.deepEqual(
    validateCreate({
      vehicleId: id('6'),
      mechanicId: id('2'),
      summary: ' Service ',
    }),
    {
      vehicleId: id('6'),
      appointmentId: null,
      mechanicId: id('2'),
      summary: 'Service',
      customerNote: '',
      internalNotes: '',
    },
  );
  assert.deepEqual(
    validateUpdate({ expectedVersion: 3, status: 'completed' }),
    { expectedVersion: 3, status: 'completed' },
  );
  assert.equal(validateQuery({ limit: '500' }).limit, 100);
  assert.throws(() => validateQuery({ internalNotes: 'leak' }), {
    code: 'VALIDATION_ERROR',
  });
});
