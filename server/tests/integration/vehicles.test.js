import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { loadConfig } from '../../src/config/env.js';
import { createMongoAuthStore } from '../../src/modules/auth/store.js';
import { authModels } from '../../src/modules/auth/model.js';
import { customerModel } from '../../src/modules/customers/model.js';
import { createCustomerService } from '../../src/modules/customers/service.js';
import { createMongoCustomerStore } from '../../src/modules/customers/store.js';
import { vehicleModel } from '../../src/modules/vehicles/model.js';
import { createMongoVehicleStore } from '../../src/modules/vehicles/store.js';
import { createVehicleService } from '../../src/modules/vehicles/service.js';
import { lockActiveVehicle } from '../../src/modules/vehicles/references.js';
const details = {
  registrationNumber: ' caa - 1234 ',
  make: 'Toyota',
  model: 'Corolla',
  year: 2020,
};
test('real vehicle ownership, unique registration, retained history and archive races', async (t) => {
  const config = loadConfig(),
    dbName = `garage_vehicles_test_${randomUUID().replaceAll('-', '')}`;
  const connection = mongoose.createConnection(config.mongoUri, {
    dbName,
    serverSelectionTimeoutMS: config.mongoTimeoutMs,
  });
  t.after(async () => {
    try {
      if (connection.readyState === 1) {
        assert.equal(connection.name, dbName);
        assert.ok(connection.name.startsWith('garage_vehicles_test_'));
        await connection.dropDatabase();
      }
    } finally {
      await connection.close();
    }
  });
  await connection.asPromise();
  await createMongoAuthStore(connection).initialize();
  const store = createMongoVehicleStore(connection);
  await store.initialize();
  const service = createVehicleService({ store });
  const customerStore = createMongoCustomerStore(connection);
  await customerStore.initialize();
  const customerService = createCustomerService({ store: customerStore });
  const { User } = authModels(connection),
    Customer = customerModel(connection),
    Vehicle = vehicleModel(connection);
  for (const name of ['appointments', 'jobs'])
    await connection.db.createCollection(name);
  const appointments = connection.db.collection('appointments'),
    jobs = connection.db.collection('jobs');
  const account = await User.create({
    email: 'admin@example.test',
    displayName: 'Fictional Admin',
    role: 'admin',
    active: true,
    passwordHash: 'test-only-no-login',
  });
  const admin = { id: account.id, role: 'admin' };
  async function customer() {
    const user = await User.create({
      email: `${randomUUID()}@example.test`,
      displayName: 'Fictional Owner',
      role: 'customer',
      active: true,
      passwordHash: 'test-only-no-login',
    });
    const profile = await Customer.create({
      userId: user._id,
      fullName: user.displayName,
      email: user.email,
      phone: '+94710000000',
    });
    return { id: user.id, role: 'customer', customerId: profile.id };
  }
  const owner = await customer(),
    other = await customer();
  let serial = 2000;
  const input = () => ({ ...details, registrationNumber: `TEST${++serial}` });
  let first;
  await t.test(
    'creation uses real customer references and rejects missing/archived profiles',
    async () => {
      first = await service.create(owner, details);
      assert.equal(first.customerId, owner.customerId);
      assert.equal(first.registrationNumber, 'CAA1234');
      const walkIn = await Customer.create({
        fullName: 'Walk-in',
        email: 'contact@example.test',
        phone: '0700000000',
      });
      const created = await service.create(admin, {
        ...input(),
        customerId: walkIn.id,
      });
      assert.equal(created.customerId, walkIn.id);
      await assert.rejects(
        service.create(admin, { ...input(), customerId: 'f'.repeat(24) }),
        { status: 404 },
      );
      await customerService.archive(admin, walkIn.id);
      await assert.rejects(
        service.create(admin, { ...input(), customerId: walkIn.id }),
        { status: 404 },
      );
      await assert.rejects(
        service.update(admin, created.id, { make: 'Blocked' }),
        { status: 404 },
      );
      await service.archive(admin, created.id);
      assert.ok((await Vehicle.findById(created.id)).archivedAt);
    },
  );
  await t.test(
    'ownership, search, contact updates and immutable customer links apply in MongoDB',
    async () => {
      assert.equal(
        (await service.list(owner, { search: 'caa-1234' })).meta.total,
        1,
      );
      assert.equal((await service.list(other, {})).meta.total, 0);
      for (const run of [
        () => service.get(other, first.id, {}),
        () => service.update(other, first.id, { make: 'Forbidden' }),
        () => service.archive(other, first.id),
        () => service.history(other, first.id, {}),
      ])
        await assert.rejects(run(), { status: 404 });
      await assert.rejects(
        service.update(admin, first.id, { customerId: other.customerId }),
        { status: 400 },
      );
      const updated = await service.update(owner, first.id, {
        model: 'Updated',
        year: null,
      });
      assert.equal(updated.year, null);
      assert.equal(updated.make, 'Toyota');
      const literal = await service.create(owner, {
        ...input(),
        make: 'A+B [Test]',
      });
      assert.equal(
        (await service.list(admin, { search: 'A+B [' })).data[0].id,
        literal.id,
      );
    },
  );
  await t.test(
    'unique index rejects concurrent normalized duplicates and conflicting updates',
    async () => {
      const plate = input();
      const results = await Promise.allSettled([
        service.create(owner, plate),
        service.create(other, {
          ...plate,
          registrationNumber: plate.registrationNumber.toLowerCase(),
        }),
      ]);
      assert.equal(
        results.filter((value) => value.status === 'fulfilled').length,
        1,
      );
      assert.equal(
        results.find((value) => value.status === 'rejected').reason.code,
        'REGISTRATION_CONFLICT',
      );
      await assert.rejects(
        service.update(owner, first.id, {
          registrationNumber: plate.registrationNumber,
        }),
        { status: 409 },
      );
      assert.equal(
        (await Vehicle.findById(first.id)).registrationNumber,
        'CAA1234',
      );
    },
  );
  await t.test(
    'history omits private fields for customers and restricts mechanics to their assignments',
    async () => {
      const mechanicUser = await User.create({
        email: 'mechanic@example.test',
        displayName: 'Fictional Mechanic',
        role: 'mechanic',
        passwordHash: 'test-only-no-login',
      });
      const mechanic = { id: mechanicUser.id, role: 'mechanic' };
      const vehicleId = new mongoose.Types.ObjectId(first.id);
      await jobs.insertMany([
        {
          vehicleId,
          mechanicId: mechanicUser._id,
          summary: 'Completed service',
          status: 'completed',
          customerNote: 'All done',
          internalNotes: 'Private',
          archivedAt: new Date(),
          createdAt: new Date(),
        },
        {
          vehicleId,
          mechanicId: account._id,
          summary: 'Other completed service',
          status: 'completed',
          internalNotes: 'Other private',
          createdAt: new Date(),
        },
      ]);
      const history = await service.history(owner, first.id, {});
      assert.equal(history.meta.total, 2);
      assert.doesNotMatch(
        JSON.stringify(history),
        /internalNotes|mechanicId|Private|private/,
      );
      assert.equal(
        (await service.history(mechanic, first.id, {})).meta.total,
        1,
      );
      assert.equal((await service.get(mechanic, first.id, {})).id, first.id);
      const unrelated = await service.create(other, input());
      await assert.rejects(service.get(mechanic, unrelated.id, {}), {
        status: 404,
      });
      await service.archive(owner, first.id);
      assert.equal(await jobs.countDocuments({ vehicleId }), 2);
      assert.equal(
        (await service.history(admin, first.id, { includeArchived: 'true' }))
          .meta.total,
        2,
      );
      await assert.rejects(service.create(other, details), {
        code: 'REGISTRATION_CONFLICT',
      });
      assert.equal((await User.findById(owner.id)).active, true);
    },
  );
  await t.test(
    'future bookings and nonterminal jobs block archival and roll back changes',
    async () => {
      const vehicle = await service.create(owner, input()),
        vehicleId = new mongoose.Types.ObjectId(vehicle.id);
      const booking = await appointments.insertOne({
        vehicleId,
        slotStart: new Date(Date.now() + 86400000),
        status: 'requested',
      });
      await assert.rejects(service.archive(owner, vehicle.id), {
        status: 409,
        code: 'RECORD_IN_USE',
      });
      assert.equal((await Vehicle.findById(vehicle.id)).archivedAt, null);
      await appointments.updateOne(
        { _id: booking.insertedId },
        { $set: { status: 'cancelled' } },
      );
      const job = await jobs.insertOne({ vehicleId, status: 'in_progress' });
      await assert.rejects(service.archive(owner, vehicle.id), { status: 409 });
      await jobs.updateOne(
        { _id: job.insertedId },
        { $set: { status: 'completed' } },
      );
      await service.archive(owner, vehicle.id);
      assert.ok((await Vehicle.findById(vehicle.id)).archivedAt);
    },
  );
  await t.test(
    'vehicle archive and cooperating booking creation cannot both commit',
    async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const vehicle = await service.create(owner, input()),
          vehicleId = new mongoose.Types.ObjectId(vehicle.id);
        const results = await Promise.allSettled([
          service.archive(admin, vehicle.id),
          connection.transaction(async (session) => {
            await lockActiveVehicle(Vehicle, Customer, vehicle.id, {
              session,
              customerId: owner.customerId,
              userId: owner.id,
            });
            await appointments.insertOne(
              {
                vehicleId,
                slotStart: new Date(Date.now() + 86400000),
                status: 'requested',
              },
              { session },
            );
          }),
        ]);
        assert.equal(
          results.filter((value) => value.status === 'fulfilled').length,
          1,
        );
        assert.ok(
          [404, 409].includes(
            results.find((value) => value.status === 'rejected').reason.status,
          ),
        );
        assert.equal(
          Boolean((await Vehicle.findById(vehicle.id)).archivedAt) &&
            (await appointments.countDocuments({ vehicleId })) > 0,
          false,
        );
      }
    },
  );
  await t.test(
    'customer archive serializes with new work and invalidates vehicle reference locks',
    async () => {
      const disposable = await customer(),
        vehicle = await service.create(disposable, input());
      await customerService.archive(admin, disposable.customerId);
      await assert.rejects(
        connection.transaction(async (session) => {
          await lockActiveVehicle(Vehicle, Customer, vehicle.id, { session });
        }),
        { status: 404 },
      );
      await assert.rejects(
        service.create(admin, {
          ...input(),
          customerId: disposable.customerId,
        }),
        { status: 404 },
      );
      assert.ok(await Vehicle.findById(vehicle.id));
    },
  );
});
