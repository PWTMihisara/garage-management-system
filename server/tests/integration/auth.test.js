import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { loadConfig } from '../../src/config/env.js';
import { createMongoAuthStore } from '../../src/modules/auth/store.js';
import { createAuthService } from '../../src/modules/auth/service.js';
import {
  token,
  sessionRecord,
  tokenHash,
} from '../../src/modules/auth/tokens.js';
import { authModels } from '../../src/modules/auth/model.js';
import { customerModel } from '../../src/modules/customers/model.js';
import { responseDouble } from '../auth/helpers.js';

test('real MongoDB auth transactions, session rotation, concurrency and indexes', async (t) => {
  const config = loadConfig();
  const dbName = `garage_auth_test_${randomUUID().replaceAll('-', '')}`;
  const connection = mongoose.createConnection(config.mongoUri, {
    dbName,
    serverSelectionTimeoutMS: config.mongoTimeoutMs,
  });
  t.after(async () => {
    try {
      if (connection.readyState === 1) {
        assert.equal(connection.name, dbName);
        assert.ok(connection.name.startsWith('garage_auth_test_'));
        await connection.dropDatabase();
      }
    } finally {
      await connection.close();
    }
  });
  await connection.asPromise();
  const store = createMongoAuthStore(connection);
  await store.initialize();
  const auth = createAuthService({ store, config });
  const { User, AuthSession } = authModels(connection);
  const Customer = customerModel(connection);
  const details = {
    fullName: 'Fictional Integration Customer',
    email: 'fictional@example.test',
    phone: '+94710000000',
    password: 'fictional integration password',
  };
  let signedIn;

  async function anonymous() {
    const raw = token();
    const record = sessionRecord(raw, Date.now());
    await store.createSession(record);
    return {
      raw,
      record,
      req: {
        ip: 'integration-test',
        auth: { session: record, user: null },
        user: null,
      },
    };
  }

  await t.test(
    'registration creates a new profile atomically without linking a walk-in by email',
    async () => {
      const walkIn = await Customer.create({
        fullName: 'Fictional Walk-in',
        email: details.email,
        phone: details.phone,
      });
      const initial = await anonymous();
      const res = responseDouble();
      signedIn = await auth.register({ ...initial.req, body: details }, res);
      assert.equal(signedIn.user.role, 'customer');
      assert.equal(await User.countDocuments({ email: details.email }), 1);
      assert.equal(await Customer.countDocuments({ email: details.email }), 2);
      assert.equal((await Customer.findById(walkIn._id)).userId, undefined);
      const linked = await Customer.findById(signedIn.user.customerId);
      assert.equal(String(linked.userId), signedIn.user.id);
      assert.notEqual(linked.id, walkIn.id);
      const user = await User.findById(signedIn.user.id).select(
        '+passwordHash',
      );
      assert.match(user.passwordHash, /^scrypt\$/);
      assert.ok(!user.passwordHash.includes(details.password));
      assert.equal(await store.getSession(initial.record._id), null);
      assert.notEqual(res.cookies.at(-1).value, initial.raw);
      assert.deepEqual(
        (await auth.resolveSession(res.cookies.at(-1).value)).user,
        signedIn.user,
      );
    },
  );

  await t.test(
    'a duplicate email rolls back writes and retains the previous anonymous session',
    async () => {
      const initial = await anonymous();
      await assert.rejects(
        auth.register({ ...initial.req, body: details }, responseDouble()),
        { status: 409, code: 'ACCOUNT_CONFLICT' },
      );
      assert.ok(await store.getSession(initial.record._id));
      assert.equal(await User.countDocuments({ email: details.email }), 1);
      assert.equal(await Customer.countDocuments({ email: details.email }), 2);
    },
  );

  await t.test(
    'profile validation failure rolls back the user and session replacement',
    async () => {
      const initial = await anonymous();
      const raw = token();
      await assert.rejects(
        store.signIn({
          previousId: initial.record._id,
          record: sessionRecord(raw, Date.now()),
          now: Date.now(),
          registration: {
            fullName: 'Rollback Test',
            email: 'rollback@example.test',
            passwordHash: 'test-only-never-used-for-login',
          },
        }),
      );
      assert.equal(
        await User.countDocuments({ email: 'rollback@example.test' }),
        0,
      );
      assert.equal(
        await AuthSession.countDocuments({ _id: tokenHash(raw) }),
        0,
      );
      assert.ok(await store.getSession(initial.record._id));
    },
  );

  await t.test(
    'real password login rotates the session and old tokens cannot authenticate',
    async () => {
      const initial = await anonymous();
      const res = responseDouble();
      const result = await auth.login(
        {
          ...initial.req,
          body: { email: details.email, password: details.password },
        },
        res,
      );
      assert.deepEqual(result.user, signedIn.user);
      assert.notEqual(result.csrfToken, initial.record.csrfToken);
      assert.equal(await auth.resolveSession(initial.raw), null);
      assert.deepEqual(
        (await auth.resolveSession(res.cookies.at(-1).value)).user,
        signedIn.user,
      );
    },
  );

  await t.test(
    'concurrent logins enforce five active sessions using transactional user serialization',
    async () => {
      const user = await User.findById(signedIn.user.id).select(
        '+passwordHash',
      );
      const initial = await Promise.all(Array.from({ length: 7 }, anonymous));
      await Promise.all(
        initial.map((item) =>
          store.signIn({
            previousId: item.record._id,
            record: sessionRecord(token(), Date.now()),
            now: Date.now(),
            userId: user._id,
            expectedPasswordHash: user.passwordHash,
          }),
        ),
      );
      assert.equal(
        await AuthSession.countDocuments({
          userId: user._id,
          expiresAt: { $gt: new Date() },
        }),
        5,
      );
    },
  );

  await t.test(
    'an anonymous session can be exchanged only once under concurrent sign-in',
    async () => {
      const user = await User.findById(signedIn.user.id).select(
        '+passwordHash',
      );
      const initial = await anonymous();
      const result = await Promise.allSettled(
        [0, 1].map(() =>
          store.signIn({
            previousId: initial.record._id,
            record: sessionRecord(token(), Date.now()),
            now: Date.now(),
            userId: user._id,
            expectedPasswordHash: user.passwordHash,
          }),
        ),
      );
      assert.equal(
        result.filter((value) => value.status === 'fulfilled').length,
        1,
      );
      assert.equal(
        result.find((value) => value.status === 'rejected').reason.status,
        401,
      );
    },
  );

  await t.test(
    'stored staff roles produce safe identities and only active mechanic options',
    async () => {
      const customer = await User.findById(signedIn.user.id).select(
        '+passwordHash',
      );
      const staff = await User.create([
        {
          email: 'admin@example.test',
          displayName: 'Fictional Admin',
          role: 'admin',
          active: true,
          passwordHash: customer.passwordHash,
        },
        {
          email: 'mechanic@example.test',
          displayName: 'Fictional Mechanic',
          role: 'mechanic',
          active: true,
          passwordHash: customer.passwordHash,
        },
        {
          email: 'disabled@example.test',
          displayName: 'Disabled Mechanic',
          role: 'mechanic',
          active: false,
          passwordHash: customer.passwordHash,
        },
      ]);
      for (const account of staff.slice(0, 2)) {
        const initial = await anonymous();
        const result = await auth.login(
          {
            ...initial.req,
            body: { email: account.email, password: details.password },
          },
          responseDouble(),
        );
        assert.equal(result.user.role, account.role);
        assert.equal(result.user.customerId, undefined);
        assert.deepEqual(Object.keys(result.user).sort(), [
          'displayName',
          'id',
          'role',
        ]);
      }
      assert.deepEqual(await store.mechanics(), [
        { id: String(staff[1]._id), displayName: staff[1].displayName },
      ]);
      assert.equal(await store.identity(staff[2]._id), null);
    },
  );

  await t.test(
    'rate-limit increments remain atomic under concurrent requests',
    async () => {
      const id = token();
      const counts = await Promise.all(
        Array.from({ length: 12 }, () =>
          store.consumeLimit(id, Date.now() + 60000),
        ),
      );
      assert.deepEqual(
        counts.sort((a, b) => a - b),
        Array.from({ length: 12 }, (_, i) => i + 1),
      );
    },
  );
});
