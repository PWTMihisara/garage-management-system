import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import express from 'express';
import { createApp } from '../src/app.js';

async function serve(t, options) {
  const server = createServer(createApp(options));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  return `http://127.0.0.1:${server.address().port}`;
}

test('liveness follows the agreed contract without exposing configuration', async (t) => {
  const url = await serve(t);
  const response = await fetch(`${url}/api/v1/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { data: { status: 'ok' } });
  assert.equal(response.headers.get('x-powered-by'), null);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('readiness tracks database failure and recovery independently of liveness', async (t) => {
  let connected = false;
  const url = await serve(t, { checkDatabase: async () => connected });
  const unavailable = await fetch(`${url}/api/v1/ready`);
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).error.code, 'DATABASE_UNAVAILABLE');
  connected = true;
  const ready = await fetch(`${url}/api/v1/ready`);
  assert.equal(ready.status, 200);
  assert.deepEqual(await ready.json(), { data: { status: 'ready' } });
});

test('readiness hides database errors', async (t) => {
  const url = await serve(t, {
    checkDatabase: async () => {
      throw new Error('mongodb://private:secret@host');
    },
  });
  const response = await fetch(`${url}/api/v1/ready`);
  assert.equal(response.status, 503);
  assert.ok(!(await response.text()).includes('secret'));
});

test('unknown API routes return a JSON error', async (t) => {
  const url = await serve(t);
  const response = await fetch(`${url}/api/v1/missing`);
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, 'NOT_FOUND');
});

test('invalid and oversized JSON return documented errors', async (t) => {
  const url = await serve(t);
  const invalid = await fetch(`${url}/api/v1/missing`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{',
  });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error.code, 'VALIDATION_ERROR');
  const oversized = await fetch(`${url}/api/v1/missing`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: 'x'.repeat(33000) }),
  });
  assert.equal(oversized.status, 413);
  assert.equal((await oversized.json()).error.code, 'PAYLOAD_TOO_LARGE');
});

test('feature routers mount under v1 and unexpected errors remain private', async (t) => {
  const router = express.Router();
  router.get('/', (_req, res) => res.json({ data: ['example'] }));
  router.get('/fail', () => {
    throw new Error('private stack detail');
  });
  const url = await serve(t, { routes: [{ path: '/example', router }] });
  assert.deepEqual(await (await fetch(`${url}/api/v1/example`)).json(), {
    data: ['example'],
  });
  const failed = await fetch(`${url}/api/v1/example/fail`);
  assert.equal(failed.status, 500);
  assert.deepEqual(await failed.json(), {
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
  });
  assert.throws(
    () => createApp({ routes: [{ path: '/health', router }] }),
    /cannot replace/,
  );
});
