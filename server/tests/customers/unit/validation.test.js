import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  validateCustomerBody,
  validateCustomerId,
  validateCustomerQuery,
  validateArchiveBody,
} from '../../../src/modules/customers/validation.js';
import { contact } from '../helpers.js';

test('contact data is normalized and partial updates preserve unspecified fields', () => {
  assert.deepEqual(validateCustomerBody(contact), {
    fullName: 'New Customer',
    email: 'contact@example.test',
    phone: '+94712345678',
    address: 'Fictional address',
  });
  assert.deepEqual(validateCustomerBody({ address: '' }, { partial: true }), {
    address: '',
  });
  assert.deepEqual(
    validateCustomerBody({ phone: '071 234 5678' }, { partial: true }),
    { phone: '0712345678' },
  );
});

test('mass assignment, empty patches and non-object bodies are rejected', () => {
  for (const key of [
    'userId',
    'role',
    'archivedAt',
    'referenceVersion',
    'createdAt',
    '_id',
    'passwordHash',
    'active',
  ])
    assert.throws(
      () => validateCustomerBody({ ...contact, [key]: 'untrusted' }),
      { status: 400 },
    );
  for (const value of [null, [], 'contact', 1])
    assert.throws(() => validateCustomerBody(value), { status: 400 });
  assert.throws(() => validateCustomerBody({}, { partial: true }), {
    code: 'VALIDATION_ERROR',
  });
});

test('invalid names, email types, phone and address limits return field errors', () => {
  assert.throws(
    () =>
      validateCustomerBody({
        fullName: ' ',
        email: { $ne: null },
        phone: 'abc',
        address: 'x'.repeat(501),
      }),
    (error) => {
      assert.deepEqual(Object.keys(error.fields).sort(), [
        'address',
        'email',
        'fullName',
        'phone',
      ]);
      return true;
    },
  );
  assert.throws(
    () => validateCustomerBody({ ...contact, fullName: 'x'.repeat(121) }),
    { status: 400 },
  );
});

test('pagination is bounded and queries reject client-chosen ownership filters', () => {
  assert.deepEqual(validateCustomerQuery({}), {
    page: 1,
    limit: 20,
    search: '',
    includeArchived: false,
  });
  assert.equal(validateCustomerQuery({ limit: '1000' }).limit, 100);
  for (const query of [
    { page: '0' },
    { page: '100001' },
    { page: ['1', '2'] },
    { limit: '-2' },
    { userId: 'other' },
    { customerId: 'other' },
    { includeArchived: 'yes' },
    { search: { $regex: '.*' } },
    { search: 'x'.repeat(121) },
  ])
    assert.throws(() => validateCustomerQuery(query), { status: 400 });
  assert.deepEqual(
    validateCustomerQuery({ includeArchived: 'true' }, { detail: true }),
    { includeArchived: true },
  );
  assert.throws(() => validateCustomerQuery({ page: '1' }, { detail: true }), {
    status: 400,
  });
});

test('IDs and archive requests do not accept malformed paths or force-delete flags', () => {
  assert.equal(
    validateCustomerId('ABCDEF012345ABCDEF012345'),
    'abcdef012345abcdef012345',
  );
  for (const value of ['1', '../users', {}, 'z'.repeat(24)])
    assert.throws(() => validateCustomerId(value), { status: 400 });
  assert.doesNotThrow(() => validateArchiveBody(undefined));
  assert.doesNotThrow(() => validateArchiveBody({}));
  for (const body of [{ force: true }, { archivedAt: null }, null, []])
    assert.throws(() => validateArchiveBody(body), { status: 400 });
});
