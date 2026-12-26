import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateCredentials } from '../../../src/modules/auth/validation.js';
import {
  assertCustomerScope,
  assertMechanicAssignment,
  requireAuth,
} from '../../../src/middleware/auth.js';

const valid = {
  fullName: '  Test Customer ',
  email: ' CUSTOMER@Example.test ',
  phone: '+94 (71) 234-5678',
  password: ' twelve chars or more ',
};

test('registration normalizes contact fields while preserving the exact password', () => {
  const result = validateCredentials(valid, true);
  assert.equal(result.email, 'customer@example.test');
  assert.equal(result.phone, '+94712345678');
  assert.equal(result.fullName, 'Test Customer');
  assert.equal(result.password, valid.password);
});

test('public registration rejects role, userId, archival fields and non-objects', () => {
  for (const field of [
    'role',
    'userId',
    'active',
    'passwordHash',
    'archivedAt',
    '__proto__',
  ]) {
    const body = JSON.parse(JSON.stringify(valid));
    Object.defineProperty(body, field, { value: 'admin', enumerable: true });
    assert.throws(() => validateCredentials(body, true), {
      code: 'VALIDATION_ERROR',
    });
  }
  for (const body of [null, [], 'input', 7])
    assert.throws(() => validateCredentials(body, true), { status: 400 });
});

test('registration validates password length, contact details and field types', () => {
  assert.throws(
    () =>
      validateCredentials(
        {
          ...valid,
          password: 'short',
          email: 'bad',
          phone: 'letters',
          fullName: '',
        },
        true,
      ),
    (error) => {
      assert.deepEqual(Object.keys(error.fields).sort(), [
        'email',
        'fullName',
        'password',
        'phone',
      ]);
      return true;
    },
  );
  assert.throws(
    () => validateCredentials({ ...valid, password: 'a'.repeat(129) }, true),
    { status: 400 },
  );
  assert.throws(
    () => validateCredentials({ ...valid, email: { $ne: null } }, true),
    { status: 400 },
  );
});

test('role middleware distinguishes authentication from role permission', () => {
  let error;
  requireAuth('admin')({}, {}, (value) => {
    error = value;
  });
  assert.equal(error.status, 401);
  requireAuth('admin')({ user: { role: 'customer' } }, {}, (value) => {
    error = value;
  });
  assert.equal(error.status, 403);
  requireAuth('admin')({ user: { role: 'admin' } }, {}, (value) => {
    error = value;
  });
  assert.equal(error, undefined);
});

test('ownership helpers accept only owners, assigned mechanics or admins', () => {
  assert.doesNotThrow(() =>
    assertCustomerScope({ role: 'customer', customerId: 'own' }, 'own'),
  );
  assert.doesNotThrow(() => assertCustomerScope({ role: 'admin' }, 'other'));
  assert.throws(
    () => assertCustomerScope({ role: 'customer', customerId: 'own' }, 'other'),
    { status: 404 },
  );
  assert.throws(
    () => assertCustomerScope({ role: 'mechanic', customerId: 'own' }, 'own'),
    { status: 404 },
  );
  assert.throws(() => assertCustomerScope(null, 'own'), { status: 401 });
  assert.doesNotThrow(() =>
    assertMechanicAssignment({ role: 'mechanic', id: 'self' }, 'self'),
  );
  assert.doesNotThrow(() =>
    assertMechanicAssignment({ role: 'admin' }, 'other'),
  );
  assert.throws(
    () => assertMechanicAssignment({ role: 'mechanic', id: 'self' }, 'other'),
    { status: 404 },
  );
  assert.throws(
    () => assertMechanicAssignment({ role: 'customer', id: 'self' }, 'self'),
    { status: 404 },
  );
});
