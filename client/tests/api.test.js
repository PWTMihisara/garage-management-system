import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, createApiClient } from '../src/lib/api.js';
import { checkServices } from '../src/lib/status.js';

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('API uses same-origin session credentials and retains list metadata', async () => {
  const payload = { data: [], meta: { page: 1, total: 0 } };
  const request = createApiClient(async (url, options) => {
    assert.equal(url, '/api/v1/customers?page=1');
    assert.equal(options.credentials, 'include');
    assert.equal(options.headers.get('Accept'), 'application/json');
    return json(payload);
  });
  assert.deepEqual(await request('/customers?page=1'), payload);
});

test('write requests encode JSON and send the supplied CSRF token', async () => {
  const request = createApiClient(async (_url, options) => {
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.get('X-CSRF-Token'), 'session-token');
    assert.equal(options.headers.get('Content-Type'), 'application/json');
    assert.deepEqual(JSON.parse(options.body), { name: 'Test' });
    return json({ data: { id: '1' } }, 201);
  });
  assert.equal(
    (
      await request('/customers', {
        method: 'POST',
        body: { name: 'Test' },
        csrfToken: 'session-token',
      })
    ).data.id,
    '1',
  );
});

test('204 responses do not attempt to parse JSON', async () => {
  const request = createApiClient(
    async () => new Response(null, { status: 204 }),
  );
  assert.equal(await request('/auth/logout', { method: 'POST' }), undefined);
});

test('API validation errors preserve status, code and field errors', async () => {
  const request = createApiClient(async () =>
    json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Check the form.',
          fields: { email: 'Required' },
        },
      },
      400,
    ),
  );
  await assert.rejects(request('/customers'), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 400);
    assert.equal(error.code, 'VALIDATION_ERROR');
    assert.equal(error.fields.email, 'Required');
    return true;
  });
});

test('HTML proxy failures, invalid JSON and invalid envelopes become safe errors', async () => {
  for (const response of [
    new Response('<html>bad gateway</html>', { status: 502 }),
    new Response('{', { headers: { 'Content-Type': 'application/json' } }),
    json({ unexpected: true }),
  ]) {
    const request = createApiClient(async () => response);
    await assert.rejects(request('/health'), { code: 'INVALID_RESPONSE' });
  }
});

test('network failure has a user-facing error and cancellation is preserved', async () => {
  const failed = createApiClient(async () => {
    throw new TypeError('private network detail');
  });
  await assert.rejects(failed('/health'), { code: 'NETWORK_ERROR' });
  const aborted = createApiClient(async () => {
    throw new DOMException('Cancelled', 'AbortError');
  });
  await assert.rejects(aborted('/health'), { name: 'AbortError' });
});

test('absolute URLs and path traversal cannot receive session credentials', async () => {
  const request = createApiClient(() => {
    assert.fail('Unsafe path reached fetch');
  });
  for (const path of [
    'https://example.com',
    '//example.com',
    '/../private',
    '/%2e%2e/private',
    '/health#fragment',
  ]) {
    await assert.rejects(request(path), TypeError);
  }
});

test('service status distinguishes liveness from readiness and supports recovery', async () => {
  let ready = false;
  const request = async (path) => {
    if (path === '/health') return { data: { status: 'ok' } };
    if (!ready) throw new Error('Database unavailable');
    return { data: { status: 'ready' } };
  };
  assert.deepEqual(await checkServices(request), {
    api: 'online',
    database: 'offline',
  });
  ready = true;
  assert.deepEqual(await checkServices(request), {
    api: 'online',
    database: 'online',
  });
});

test('service status does not report success for invalid payloads', async () => {
  assert.deepEqual(await checkServices(async () => ({})), {
    api: 'offline',
    database: 'offline',
  });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    checkServices(async () => ({}), controller.signal),
    { name: 'AbortError' },
  );
});
