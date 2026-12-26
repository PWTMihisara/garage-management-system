import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { loadConfig } from '../../src/config/env.js';
import { authModels } from '../../src/modules/auth/model.js';
import { createMongoAuthStore } from '../../src/modules/auth/store.js';
import { createAuthService } from '../../src/modules/auth/service.js';
import { sessionRecord, token } from '../../src/modules/auth/tokens.js';
import { customerModel } from '../../src/modules/customers/model.js';
import { createMongoCustomerStore } from '../../src/modules/customers/store.js';
import { createCustomerService } from '../../src/modules/customers/service.js';
import { lockActiveCustomer } from '../../src/modules/customers/references.js';

const details = {
  fullName: 'Fictional Customer',
  email: 'contact@example.test',
  phone: '+94710000000',
  address: 'Fictional address',
};

test('real customer CRUD, archive transactions and dependent-write concurrency', async (t) => {
  const config = loadConfig();
  const dbName = `garage_customers_test_${randomUUID().replaceAll('-', '')}`;
  const connection = mongoose.createConnection(config.mongoUri, {
    dbName,
    serverSelectionTimeoutMS: config.mongoTimeoutMs,
  });
  t.after(async () => {
    try {
      if (connection.readyState === 1) {
        assert.equal(connection.name, dbName);
        assert.ok(connection.name.startsWith('garage_customers_test_'));
        await connection.dropDatabase();
      }
    } finally {
      await connection.close();
    }
  });
  await connection.asPromise();
  const authStore = createMongoAuthStore(connection);
  await authStore.initialize();
  const store = createMongoCustomerStore(connection);
  await store.initialize();
  const { User, AuthSession } = authModels(connection);
  const Customer = customerModel(connection);
  for (const name of ['vehicles', 'appointments', 'jobs'])
    await connection.db.createCollection(name);
  const vehicles = connection.db.collection('vehicles');
  const appointments = connection.db.collection('appointments');
  const jobs = connection.db.collection('jobs');
  const account = await User.create({
    email: 'admin@example.test',
    displayName: 'Fictional Admin',
    role: 'admin',
    active: true,
    passwordHash: 'test-only-no-login',
  });
  const admin = { id: account.id, role: 'admin' };
  const revoked = [];
  const service = createCustomerService({
    store,
    onSessionsRevoked: (ids) => revoked.push(...ids),
  });
  async function linked(role = 'customer') {
    const user = await User.create({
      email: `${randomUUID()}@example.test`,
      displayName: details.fullName,
      role,
      active: true,
      passwordHash: 'test-only-no-login',
    });
    const profile = await Customer.create({ ...details, userId: user._id });
    return {
      user,
      profile,
      actor: { id: user.id, role: 'customer', customerId: profile.id },
    };
  }
  async function vehicle(customerId) {
    const document = {
      customerId: new mongoose.Types.ObjectId(customerId),
      archivedAt: new Date(),
    };
    return (await vehicles.insertOne(document)).insertedId;
  }

  await t.test(
    'walk-in CRUD searches literal regex characters and never creates a login',
    async () => {
      const created = await service.create(admin, {
        ...details,
        fullName: 'A+B [Fictional]',
      });
      assert.equal(created.hasAccount, false);
      assert.equal(
        (await service.list(admin, { search: 'A+B [', limit: '1' })).meta.total,
        1,
      );
      const updated = await service.update(admin, created.id, { address: '' });
      assert.equal(updated.address, '');
      assert.equal(updated.email, details.email);
      assert.equal(await User.countDocuments(), 1);
      await service.archive(admin, created.id);
      await assert.rejects(service.get(admin, created.id, {}), { status: 404 });
      assert.ok(
        (await service.get(admin, created.id, { includeArchived: 'true' }))
          .archivedAt,
      );
      assert.ok(await Customer.findById(created.id));
    },
  );

  await t.test(
    'linked profile edits sync the display name without changing login email or ownership',
    async () => {
      const own = await linked();
      const foreign = await linked();
      const result = await service.update(own.actor, own.profile.id, {
        fullName: 'Updated Name',
        email: 'different-contact@example.test',
      });
      assert.equal(result.email, 'different-contact@example.test');
      const saved = await User.findById(own.user.id);
      assert.equal(saved.email, own.user.email);
      assert.equal(saved.displayName, 'Updated Name');
      assert.equal(
        (await authStore.identity(own.user.id)).displayName,
        'Updated Name',
      );
      await assert.rejects(
        service.update(own.actor, foreign.profile.id, {
          fullName: 'Forbidden',
        }),
        { status: 404 },
      );
      const list = await service.list(own.actor, {});
      assert.deepEqual(
        list.data.map((item) => item.id),
        [own.profile.id],
      );
    },
  );

  await t.test(
    'archival disables the account and removes every session while retaining history',
    async () => {
      const own = await linked();
      const raw = token();
      const session = {
        ...sessionRecord(raw, Date.now()),
        userId: own.user._id,
      };
      await AuthSession.create(session);
      const auth = createAuthService({ store: authStore, config });
      assert.ok(await auth.resolveSession(raw));
      const vehicleId = await vehicle(own.profile.id);
      await jobs.insertOne({ vehicleId, status: 'completed' });
      await appointments.insertOne({
        vehicleId,
        slotStart: new Date(Date.now() + 86400000),
        status: 'cancelled',
      });
      await service.archive(own.actor, own.profile.id);
      assert.ok((await Customer.findById(own.profile.id)).archivedAt);
      assert.equal((await User.findById(own.user.id)).active, false);
      assert.equal(
        await AuthSession.countDocuments({ userId: own.user._id }),
        0,
      );
      assert.equal(await auth.resolveSession(raw), null);
      assert.ok(revoked.includes(session._id));
      assert.ok(await vehicles.findOne({ _id: vehicleId }));
      assert.equal(await jobs.countDocuments({ vehicleId }), 1);
      assert.equal(await appointments.countDocuments({ vehicleId }), 1);
    },
  );

  await t.test(
    'future uncancelled bookings and active jobs block archive, including archived vehicles',
    async () => {
      const profile = await service.create(admin, details);
      const vehicleId = await vehicle(profile.id);
      const booking = await appointments.insertOne({
        vehicleId,
        slotStart: new Date(Date.now() + 86400000),
        status: 'booked',
      });
      await assert.rejects(service.archive(admin, profile.id), {
        status: 409,
        code: 'RECORD_IN_USE',
      });
      assert.equal((await Customer.findById(profile.id)).archivedAt, null);
      await appointments.updateOne(
        { _id: booking.insertedId },
        { $set: { status: 'cancelled' } },
      );
      const job = await jobs.insertOne({ vehicleId, status: 'waiting' });
      await assert.rejects(service.archive(admin, profile.id), { status: 409 });
      await jobs.updateOne(
        { _id: job.insertedId },
        { $set: { status: 'completed' } },
      );
      await service.archive(admin, profile.id);
      assert.ok((await Customer.findById(profile.id)).archivedAt);
    },
  );

  await t.test(
    'invalid account linkage rolls back profile archival and emits no revocation',
    async () => {
      const invalid = await linked('mechanic');
      const before = revoked.length;
      await assert.rejects(service.archive(admin, invalid.profile.id), {
        status: 409,
        code: 'ACCOUNT_LINK_INVALID',
      });
      assert.equal(
        (await Customer.findById(invalid.profile.id)).archivedAt,
        null,
      );
      assert.equal((await User.findById(invalid.user.id)).active, true);
      assert.equal(revoked.length, before);
    },
  );

  await t.test(
    'archive racing with a cooperating booking writer cannot commit both outcomes',
    async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const profile = await service.create(admin, details);
        const vehicleId = await vehicle(profile.id);
        const results = await Promise.allSettled([
          service.archive(admin, profile.id),
          connection.transaction(async (session) => {
            await lockActiveCustomer(Customer, profile.id, { session });
            await appointments.insertOne(
              {
                vehicleId,
                slotStart: new Date(Date.now() + 86400000),
                status: 'booked',
              },
              { session },
            );
          }),
        ]);
        assert.equal(
          results.filter((item) => item.status === 'fulfilled').length,
          1,
        );
        const error = results.find((item) => item.status === 'rejected').reason;
        assert.ok([404, 409].includes(error.status));
        const archived = (await Customer.findById(profile.id)).archivedAt;
        const bookings = await appointments.countDocuments({ vehicleId });
        assert.equal(Boolean(archived) && bookings > 0, false);
        assert.equal(Boolean(archived) || bookings === 1, true);
      }
    },
  );
});
