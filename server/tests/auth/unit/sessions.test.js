import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAuthService } from '../../../src/modules/auth/service.js';
import {
  token,
  tokenHash,
  sessionRecord,
  readCookie,
  equalToken,
  IDLE_MS,
  ABSOLUTE_MS,
  cookieOptions,
} from '../../../src/modules/auth/tokens.js';
import {
  fakePasswords,
  memoryStore,
  responseDouble,
  testConfig,
} from '../helpers.js';

function setup() {
  let now = 100000000;
  const store = memoryStore();
  const auth = createAuthService({
    store,
    config: testConfig,
    clock: () => now,
    passwords: fakePasswords,
  });
  return {
    store,
    auth,
    now: () => now,
    advance: (ms) => {
      now += ms;
    },
  };
}

test('tokens are random, sessions store only a hash, and duplicate cookies are rejected', () => {
  const raw = token();
  assert.notEqual(raw, token());
  assert.match(raw, /^[a-f0-9]{64}$/);
  assert.equal(sessionRecord(raw, 0)._id, tokenHash(raw));
  assert.notEqual(sessionRecord(raw, 0)._id, raw);
  assert.equal(readCookie(`other=x; garage.sid=${raw}`, 'garage.sid'), raw);
  assert.equal(
    readCookie(`garage.sid=${raw}; garage.sid=${token()}`, 'garage.sid'),
    null,
  );
  assert.equal(readCookie('garage.sid=attacker-chosen-id', 'garage.sid'), null);
  assert.equal(equalToken(raw, raw), true);
  assert.equal(equalToken(raw, token()), false);
  assert.equal(equalToken(raw, []), false);
  assert.deepEqual(cookieOptions(true), {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
  });
});

test('production issues a host-only Secure cookie without a JSON bearer token', async () => {
  const store = memoryStore();
  const auth = createAuthService({
    store,
    config: { nodeEnv: 'production', appOrigins: ['https://garage.example'] },
  });
  const res = responseDouble();
  const data = await auth.csrf(
    { ip: 'test', get: () => 'https://garage.example' },
    res,
  );
  const cookie = res.cookies.at(-1);
  assert.equal(cookie.name, '__Host-garage.sid');
  assert.equal(cookie.options.secure, true);
  assert.equal(cookie.options.httpOnly, true);
  assert.equal(cookie.options.path, '/');
  assert.equal(cookie.options.domain, undefined);
  assert.ok(!JSON.stringify(data).includes(cookie.value));
});

test('idle expiry is enforced even while MongoDB TTL cleanup has not run', async () => {
  const { store, auth, advance, now } = setup();
  const raw = token();
  await store.createSession(sessionRecord(raw, now()));
  advance(IDLE_MS);
  let revoked;
  auth.events.once('sessionRevoked', (id) => {
    revoked = id;
  });
  assert.equal(await auth.resolveSession(raw), null);
  assert.equal(store.sessions.size, 0);
  assert.equal(revoked, tokenHash(raw));
});

test('ordinary and stale session responses cannot overwrite a rotated cookie', async () => {
  const { auth, store, now } = setup();
  const raw = token();
  const record = sessionRecord(raw, now());
  await store.createSession(record);
  for (const live of [true, false]) {
    if (!live) await store.removeSession(record._id);
    const req = { headers: { cookie: `garage.sid=${raw}` } };
    const res = responseDouble();
    await new Promise((resolve, reject) =>
      auth.sessionMiddleware(req, res, (error) =>
        error ? reject(error) : resolve(),
      ),
    );
    assert.equal(Boolean(req.auth), live);
    assert.deepEqual(res.cookies, []);
  }
});

test('session activity extends idle expiry but never the eight-hour absolute limit', async () => {
  const { store, auth, advance, now } = setup();
  const raw = token();
  const started = now();
  await store.createSession(sessionRecord(raw, now()));
  for (let i = 0; i < 31; i++) {
    advance(15 * 60 * 1000);
    const result = await auth.resolveSession(raw);
    assert.ok(result);
    assert.ok(
      new Date(result.session.expiresAt).getTime() <= started + ABSOLUTE_MS,
    );
  }
  advance(15 * 60 * 1000);
  assert.equal(await auth.resolveSession(raw), null);
});

test('account deactivation or profile archival immediately invalidates a session', async () => {
  for (const field of ['active', 'archived']) {
    const { store, auth, now } = setup();
    const user = await store.addUser();
    const raw = token();
    await store.createSession(sessionRecord(raw, now(), user._id));
    assert.ok(await auth.resolveSession(raw));
    user[field] = field === 'active' ? false : true;
    assert.equal(await auth.resolveSession(raw), null);
    assert.equal(store.sessions.size, 0);
  }
});

test('unsafe requests require both the exact Origin and a session-bound CSRF token', async () => {
  const { auth } = setup();
  const csrfToken = token();
  for (const headers of [
    {},
    { origin: 'https://evil.example', 'x-csrf-token': csrfToken },
    { origin: testConfig.appOrigins[0], 'x-csrf-token': token() },
  ]) {
    let error;
    auth.protectMutation(
      {
        method: 'POST',
        auth: { session: { csrfToken } },
        get: (name) => headers[name],
      },
      {},
      (value) => {
        error = value;
      },
    );
    assert.equal(error.code, 'CSRF_INVALID');
  }
  let error;
  auth.protectMutation(
    {
      method: 'POST',
      auth: { session: { csrfToken } },
      get: (name) => (name === 'origin' ? testConfig.appOrigins[0] : csrfToken),
      is: () => true,
    },
    {},
    (value) => {
      error = value;
    },
  );
  assert.equal(error, undefined);
  for (const length of [undefined, '2']) {
    const headers = {
      origin: testConfig.appOrigins[0],
      'x-csrf-token': csrfToken,
      'content-length': length,
    };
    auth.protectMutation(
      {
        method: 'DELETE',
        auth: { session: { csrfToken } },
        get: (name) => headers[name],
        is: () => false,
      },
      {},
      (value) => {
        error = value;
      },
    );
    assert.equal(error?.status, length ? 415 : undefined);
  }
});

test('login rejects unknown, wrong-password and inactive accounts with the same response', async () => {
  const { auth, store } = setup();
  await store.addUser({ active: false });
  const res = responseDouble();
  for (const [email, password] of [
    ['missing@example.test', 'wrong'],
    ['customer@example.test', 'wrong'],
    ['customer@example.test', 'a-long-test-password'],
  ]) {
    await assert.rejects(
      auth.login({ ip: 'test-ip', body: { email, password } }, res),
      {
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Email or password is incorrect.',
      },
    );
  }
});

test('rate limits survive service recreation because counters live in the repository', async () => {
  const { auth, store, now } = setup();
  const req = {
    ip: 'same-ip',
    body: { email: 'missing@example.test', password: 'wrong' },
  };
  const res = responseDouble();
  for (let i = 0; i < 10; i++)
    await assert.rejects(auth.login(req, res), { status: 401 });
  const restarted = createAuthService({
    store,
    config: testConfig,
    clock: now,
    passwords: fakePasswords,
  });
  await assert.rejects(restarted.login(req, res), {
    status: 429,
    code: 'RATE_LIMITED',
  });
  assert.ok(Number(res.headers['Retry-After']) > 0);
});

test('service sign-in rotates identity/CSRF and logout revokes the new session', async () => {
  const { auth, store, now } = setup();
  const raw = token();
  const previous = sessionRecord(raw, now());
  await store.createSession(previous);
  const res = responseDouble();
  const result = await auth.register(
    {
      ip: 'local',
      auth: { session: previous },
      body: {
        fullName: 'Test Customer',
        email: 'new@example.test',
        phone: '+94712345678',
        password: 'test-only-valid-password',
      },
    },
    res,
  );
  assert.equal(result.user.role, 'customer');
  assert.notEqual(result.csrfToken, previous.csrfToken);
  assert.equal(await auth.resolveSession(raw), null);
  const authenticated = await auth.resolveSession(res.cookies.at(-1).value);
  assert.deepEqual(authenticated.user, result.user);
  await auth.logout({ auth: authenticated, user: result.user, body: {} }, res);
  assert.equal(await store.getSession(authenticated.session._id), null);
  assert.equal(res.cookies.at(-1).value, '');
});
