import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  hashPassword,
  verifyPassword,
} from '../../../src/modules/auth/passwords.js';

test('salted scrypt hashes verify only the exact password', async () => {
  const password = 'a fictional test password';
  const first = await hashPassword(password);
  const second = await hashPassword(password);
  assert.notEqual(first, second);
  assert.ok(!first.includes(password));
  assert.equal(await verifyPassword(password, first), true);
  assert.equal(await verifyPassword('incorrect password', first), false);
  assert.equal(await verifyPassword(`${password} `, first), false);
});

test('malformed hashes and oversized inputs fail without unbounded work', async () => {
  for (const hash of [null, 'plaintext', 'scrypt$999999999$8$1$salt$key'])
    assert.equal(await verifyPassword('test', hash), false);
  assert.equal(await verifyPassword('a'.repeat(129), 'invalid'), false);
});
