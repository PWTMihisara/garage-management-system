import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config/env.js';

const base = { MONGODB_URI: 'mongodb://127.0.0.1:27017/garage?replicaSet=rs0' };

test('configuration uses local defaults without mutating the environment', () => {
  const config = loadConfig(base);
  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.port, 3000);
  assert.equal(config.mongoTimeoutMs, 5000);
  assert.equal(config.nodeEnv, 'development');
  assert.ok(Object.isFrozen(config));
  assert.deepEqual(Object.keys(base), ['MONGODB_URI']);
});

test('explicit deployment configuration is accepted', () => {
  const config = loadConfig({
    ...base,
    HOST: '0.0.0.0',
    PORT: '8080',
    NODE_ENV: 'production',
    APP_ORIGINS: 'https://garage.example',
    MONGODB_TIMEOUT_MS: '10000',
  });
  assert.equal(config.host, '0.0.0.0');
  assert.equal(config.port, 8080);
  assert.equal(config.mongoTimeoutMs, 10000);
});

test('allowed origins are exact and production requires explicit HTTPS origins', () => {
  for (const origins of [
    '',
    '*',
    'http://localhost:5173/',
    'https://example.com/path',
    'null',
  ]) {
    assert.throws(
      () => loadConfig({ ...base, APP_ORIGINS: origins }),
      /APP_ORIGINS/,
    );
  }
  assert.throws(
    () => loadConfig({ ...base, NODE_ENV: 'production' }),
    /APP_ORIGINS/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...base,
        NODE_ENV: 'production',
        APP_ORIGINS: 'http://garage.example',
      }),
    /HTTPS/,
  );
  assert.deepEqual(loadConfig(base).appOrigins, [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ]);
});

test('missing/invalid MongoDB configuration fails without echoing credentials', () => {
  assert.throws(() => loadConfig({}), /Set MONGODB_URI/);
  assert.throws(
    () => loadConfig({ MONGODB_URI: 'https://user:secret@db' }),
    (error) => !error.message.includes('secret'),
  );
});

test('invalid ports are rejected instead of being silently truncated', () => {
  for (const port of ['0', '-1', '65536', '3000x', '3.1', '', ' 3000']) {
    assert.throws(() => loadConfig({ ...base, PORT: port }), /PORT/);
  }
});

test('invalid host, environment and timeout fail early', () => {
  assert.throws(() => loadConfig({ ...base, HOST: '' }), /HOST/);
  assert.throws(() => loadConfig({ ...base, HOST: 'bad host' }), /HOST/);
  assert.throws(() => loadConfig({ ...base, NODE_ENV: 'prod' }), /NODE_ENV/);
  assert.throws(
    () => loadConfig({ ...base, MONGODB_TIMEOUT_MS: '0' }),
    /MONGODB_TIMEOUT_MS/,
  );
});
