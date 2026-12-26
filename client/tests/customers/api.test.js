import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createCustomerApi,
  contactPayload,
  changedContactFields,
} from '../../src/features/customers/api.js';
import { createApiClient } from '../../src/lib/api.js';

const id = 'abcdef012345abcdef012345';

test('directory queries encode names, Unicode and literal characters and retain pagination metadata', async () => {
  const search = 'A+B 100% සිංහල .. #';
  const request = createApiClient(async (url, options) => {
    const parsed = new URL(url, 'http://localhost');
    assert.equal(parsed.pathname, '/api/v1/customers');
    assert.equal(parsed.searchParams.get('search'), search);
    assert.equal(parsed.searchParams.get('includeArchived'), 'true');
    assert.equal(options.credentials, 'include');
    return Response.json({ data: [], meta: { page: 2, limit: 10, total: 15 } });
  });
  const api = createCustomerApi(request);
  const result = await api.list({
    page: 2,
    limit: 10,
    search,
    includeArchived: true,
  });
  assert.deepEqual(result.meta, { page: 2, limit: 10, total: 15 });
});

test('create/update/archive use the protected request interface and archive has no hard-delete payload', async () => {
  const calls = [];
  const api = createCustomerApi(async (path, options) => {
    calls.push({ path, options });
    return options?.method === 'DELETE' ? undefined : { data: { id } };
  });
  await api.create({ fullName: 'Test' });
  await api.update(id, { phone: '0712345678' });
  assert.equal(await api.archive(id), undefined);
  assert.deepEqual(
    calls.map((call) => call.options.method),
    ['POST', 'PATCH', 'DELETE'],
  );
  assert.equal(calls[1].path, `/customers/${id}`);
  assert.equal(calls[2].options.body, undefined);
});

test('detail requests pass cancellation and admin archived-view options', async () => {
  const controller = new AbortController();
  const api = createCustomerApi(async (path, options) => {
    assert.equal(path, `/customers/${id}?includeArchived=true`);
    assert.equal(options.signal, controller.signal);
    return { data: { id } };
  });
  assert.deepEqual(
    await api.get(id, { includeArchived: true, signal: controller.signal }),
    { id },
  );
  assert.throws(() => api.archive('../auth/logout'), TypeError);
});

test('forms normalize only contact fields and send only changed values when editing', () => {
  const before = {
    fullName: 'Test Name',
    email: 'test@example.test',
    phone: '+94712345678',
    address: '',
  };
  assert.deepEqual(
    contactPayload({ ...before, role: 'admin', userId: 'untrusted' }),
    before,
  );
  assert.deepEqual(
    changedContactFields({ ...before, phone: '+94 (71) 234-5678' }, before),
    {},
  );
  assert.deepEqual(
    changedContactFields({ ...before, address: ' New Address ' }, before),
    { address: 'New Address' },
  );
});
