import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createCustomerService,
  customerResponse,
} from '../../../src/modules/customers/service.js';
import {
  memoryCustomerStore,
  admin,
  owner,
  other,
  contact,
} from '../helpers.js';

function setup() {
  const store = memoryCustomerStore();
  store.add({
    _id: owner.customerId,
    userId: owner.id,
    fullName: 'Owner Profile',
  });
  store.add({
    _id: other.customerId,
    userId: other.id,
    fullName: 'Other Profile',
  });
  return { store, service: createCustomerService({ store }) };
}

test('admin creates/reads/updates walk-in records without linking login accounts', async () => {
  const { service } = setup();
  const created = await service.create(admin, contact);
  assert.equal(created.hasAccount, false);
  assert.equal(created.fullName, 'New Customer');
  assert.equal((await service.get(admin, created.id)).id, created.id);
  const updated = await service.update(admin, created.id, { address: '' });
  assert.equal(updated.email, created.email);
  assert.equal(updated.address, '');
  assert.equal((await service.list(admin, {})).meta.total, 3);
});

test('customers list/read/edit only their own profile; mechanics are forbidden', async () => {
  const { service } = setup();
  const own = await service.list(owner, {});
  assert.equal(own.meta.total, 1);
  assert.equal(own.data[0].id, owner.customerId);
  assert.equal(
    (await service.get(owner, owner.customerId)).id,
    owner.customerId,
  );
  assert.equal(
    (
      await service.update(owner, owner.customerId, {
        fullName: 'Updated Name',
      })
    ).fullName,
    'Updated Name',
  );
  for (const method of ['get', 'update', 'archive'])
    await assert.rejects(
      service[method](
        owner,
        other.customerId,
        method === 'update' ? { fullName: 'Blocked' } : undefined,
      ),
      { status: 404 },
    );
  await assert.rejects(service.create(owner, contact), { status: 403 });
  await assert.rejects(service.list({ ...admin, role: 'mechanic' }, {}), {
    status: 403,
  });
  await assert.rejects(service.list(null, {}), { status: 401 });
});

test('archived records are retained, excluded by default and visible only to admins', async () => {
  const { service, store } = setup();
  const customer = await service.create(admin, contact);
  await service.archive(admin, customer.id);
  assert.ok(store.records.has(customer.id));
  await assert.rejects(service.get(admin, customer.id), { status: 404 });
  assert.ok(
    (await service.get(admin, customer.id, { includeArchived: 'true' }))
      .archivedAt,
  );
  assert.equal((await service.list(admin, {})).meta.total, 2);
  assert.equal(
    (await service.list(admin, { includeArchived: 'true' })).meta.total,
    3,
  );
  await assert.rejects(service.list(owner, { includeArchived: 'true' }), {
    status: 403,
  });
  await assert.rejects(
    service.update(admin, customer.id, { fullName: 'Cannot edit' }),
    { status: 404 },
  );
  await service.archive(admin, customer.id);
});

test('active work blocks archival and failed operations do not emit revocation events', async () => {
  const { store } = setup();
  store.blocked.add(owner.customerId);
  let calls = 0;
  const service = createCustomerService({
    store,
    onSessionsRevoked: () => {
      calls++;
    },
  });
  await assert.rejects(service.archive(owner, owner.customerId), {
    status: 409,
    code: 'RECORD_IN_USE',
  });
  assert.equal(store.records.get(owner.customerId).archivedAt, null);
  assert.equal(calls, 0);
});

test('customer API responses expose contact fields without auth or serialization internals', () => {
  const data = customerResponse({
    _id: owner.customerId,
    ...contact,
    userId: owner.id,
    referenceVersion: 10,
    passwordHash: 'private',
    role: 'admin',
    createdAt: new Date(0),
    updatedAt: new Date(0),
  });
  assert.equal(data.hasAccount, true);
  for (const key of [
    'userId',
    'referenceVersion',
    'passwordHash',
    'role',
    '__v',
  ])
    assert.equal(Object.hasOwn(data, key), false);
  assert.equal(data.createdAt, '1970-01-01T00:00:00.000Z');
});
